// Package parser provides CSV parsing and processing utilities for orderbook data
package utils

import (
	"bufio"
	"container/heap"
	"context"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"orderbook-visualization/models"

	"github.com/actforgood/bigcsvreader"
)

const (
	DataDir      = "data"
	ChunkSize    = 1000
	MaxCacheSize = 100
)

func ProcessCSV(filePath string, orderBookData *models.OrderBookData, snapshotCache *models.SnapshotCache) error {
	return ProcessCSVWithOutputDir(filePath, DataDir, orderBookData, snapshotCache)
}

func ProcessCSVWithOutputDir(filePath, outputDir string, orderBookData *models.OrderBookData, snapshotCache *models.SnapshotCache) error {
	// Clear cache and reset data when processing a new file
	snapshotCache.Clear()
	orderBookData.SetTotalSnapshots(0)
	orderBookData.SetDataFilePath("")

	// read the header to get column indices
	file, err := os.Open(filePath)
	if err != nil {
		return fmt.Errorf("failed to open file: %w", err)
	}
	reader := csv.NewReader(file)
	reader.Comma = ','
	header, err := reader.Read()
	file.Close()
	if err != nil {
		return fmt.Errorf("failed to read header: %w", err)
	}

	// Find column indices
	colIndices := make(map[string]int)
	for i, col := range header {
		colIndices[col] = i
	}

	//header check to ensure skipping metadata
	headerMap := make(map[string]bool)
	for _, col := range header {
		headerMap[col] = true
	}
	isHeaderRow := func(row []string) bool {
		if len(row) != len(header) {
			return false
		}
		//check first col against header
		if len(row) > 0 && headerMap[row[0]] {
			return true
		}
		return false
	}

	//use bigcsvreader to read the csv file in parallel
	bigCSV := bigcsvreader.New()
	bigCSV.SetFilePath(filePath)
	bigCSV.ColumnsCount = len(header)
	bigCSV.MaxGoroutinesNo = 16

	ctx, cancelCtx := context.WithCancel(context.Background())
	defer cancelCtx()

	//create data directory
	if err := os.MkdirAll(outputDir, 0755); err != nil {
		return fmt.Errorf("failed to create data directory: %w", err)
	}

	//create final output file
	dataFilePath := filepath.Join(outputDir, "snapshots.jsonl")
	dataFile, err := os.Create(dataFilePath)
	if err != nil {
		return fmt.Errorf("failed to create data file: %w", err)
	}
	defer dataFile.Close()
	dataWriter := bufio.NewWriterSize(dataFile, 512*1024)
	defer dataWriter.Flush()
	dataEncoder := json.NewEncoder(dataWriter)

	//each worker will send sorted snapshots to its own channel
	//merge these sorted streams using a heap
	type sortedChunk struct {
		snapshots []models.OrderBookSnapshot
		index     int
		chunkIdx  int
	}

	rowsChans, errsChan := bigCSV.Read(ctx)

	//channel for sorted chunks from each worker
	sortedChunkChan := make(chan sortedChunk, len(rowsChans))

	var processWg sync.WaitGroup

	for i := range rowsChans {
		processWg.Add(1)
		go func(rowsChan bigcsvreader.RowsChan, workerIdx int) {
			defer processWg.Done()
			chunk := make([]models.OrderBookSnapshot, 0, 10000) // Pre-allocate for efficiency
			rowCount := 0

			for row := range rowsChan {
				if isHeaderRow(row) {
					continue
				}
				snapshot := ParseRow(row, colIndices)
				if snapshot != nil {
					chunk = append(chunk, *snapshot)
				}
				rowCount++

				//send chunk when it reaches a certain size
				if len(chunk) >= 50000 {
					sort.Slice(chunk, func(i, j int) bool {
						return chunk[i].Timestamp < chunk[j].Timestamp
					})
					sortedChunkChan <- sortedChunk{
						snapshots: chunk,
						index:     0,
						chunkIdx:  workerIdx,
					}
					chunk = make([]models.OrderBookSnapshot, 0, 10000)
				}

				if rowCount%100000 == 0 {
					log.Printf("Worker %d processed %d rows", workerIdx, rowCount)
				}
			}

			if len(chunk) > 0 {
				sort.Slice(chunk, func(i, j int) bool {
					return chunk[i].Timestamp < chunk[j].Timestamp
				})
				sortedChunkChan <- sortedChunk{
					snapshots: chunk,
					index:     0,
					chunkIdx:  workerIdx,
				}
			}
		}(rowsChans[i], i)
	}

	processWg.Add(1)
	go func() {
		defer processWg.Done()
		for err := range errsChan {
			log.Printf("CSV reading error: %v", err)
		}
	}()

	// Merger goroutine: uses heap to merge sorted chunks and write directly to final file
	var mergerWg sync.WaitGroup
	mergerWg.Add(1)
	snapshotCount := int64(0)

	go func() {
		defer mergerWg.Done()

		// Collect all sorted chunks as they arrive
		allChunks := make([][]models.OrderBookSnapshot, 0)
		chunkDone := make(chan bool)

		// Collect chunks in background
		go func() {
			for chunk := range sortedChunkChan {
				allChunks = append(allChunks, chunk.snapshots)
			}
			close(chunkDone)
		}()

		processWg.Wait()
		close(sortedChunkChan)
		<-chunkDone

		if len(allChunks) == 0 {
			return
		}

		log.Printf("Collected %d sorted chunks, now merging...", len(allChunks))

		// Use heap to merge sorted chunks
		h := &mergeHeap{}
		heap.Init(h)

		// Initialize heap with first snapshot from each chunk
		indices := make([]int, len(allChunks))
		for i, chunk := range allChunks {
			if len(chunk) > 0 {
				heap.Push(h, mergeHeapItem{
					snapshot: chunk[0],
					chunkIdx: i,
					itemIdx:  0,
				})
				indices[i] = 1
			}
		}

		// Merge and write sorted snapshots
		index := 0
		totalSnapshots := 0
		for _, chunk := range allChunks {
			totalSnapshots += len(chunk)
		}

		for h.Len() > 0 {
			item := heap.Pop(h).(mergeHeapItem)
			item.snapshot.TimeIndex = index

			if err := dataEncoder.Encode(item.snapshot); err != nil {
				log.Printf("Error encoding snapshot: %v", err)
				continue
			}
			snapshotCount++

			//cache last maxCacheSize snapshots
			if index >= totalSnapshots-MaxCacheSize {
				snapshotCache.Set(index, item.snapshot)
			}

			//get next snapshot from the same chunk
			if indices[item.chunkIdx] < len(allChunks[item.chunkIdx]) {
				nextSnapshot := allChunks[item.chunkIdx][indices[item.chunkIdx]]
				heap.Push(h, mergeHeapItem{
					snapshot: nextSnapshot,
					chunkIdx: item.chunkIdx,
					itemIdx:  indices[item.chunkIdx],
				})
				indices[item.chunkIdx]++
			}

			index++
			if index%100000 == 0 {
				log.Printf("Merged and wrote %d/%d snapshots...", index, totalSnapshots)
			}
		}
	}()

	mergerWg.Wait()

	orderBookData.SetTotalSnapshots(snapshotCount)
	orderBookData.SetDataFilePath(dataFilePath)

	log.Printf("Processed and saved %d snapshots to disk", snapshotCount)
	return nil
}

// min-heap for merging sorted chunks
type mergeHeap []mergeHeapItem

type mergeHeapItem struct {
	snapshot models.OrderBookSnapshot
	chunkIdx int
	itemIdx  int
}

func (h mergeHeap) Len() int           { return len(h) }
func (h mergeHeap) Less(i, j int) bool { return h[i].snapshot.Timestamp < h[j].snapshot.Timestamp }
func (h mergeHeap) Swap(i, j int)      { h[i], h[j] = h[j], h[i] }

func (h *mergeHeap) Push(x interface{}) {
	*h = append(*h, x.(mergeHeapItem))
}

func (h *mergeHeap) Pop() interface{} {
	old := *h
	n := len(old)
	x := old[n-1]
	*h = old[0 : n-1]
	return x
}

func ParseRow(row []string, colIndices map[string]int) *models.OrderBookSnapshot {
	// Use ts_event (event time) instead of ts_recv (receive time) for correct chronological ordering
	tsEventIdx, ok := colIndices["ts_event"]
	if !ok || tsEventIdx >= len(row) {
		return nil
	}
	tsEventStr := row[tsEventIdx]
	timestamp, err := ParseTimestamp(tsEventStr)
	if err != nil {
		return nil
	}

	//extract bid and ask levels (10 levels each: 00-09)
	bidLevels := make([]models.PriceLevel, 0, 10)
	askLevels := make([]models.PriceLevel, 0, 10)

	for i := 0; i < 10; i++ {
		levelStr := fmt.Sprintf("%02d", i)

		//bid levels
		bidPxCol := fmt.Sprintf("bid_px_%s", levelStr)
		bidSzCol := fmt.Sprintf("bid_sz_%s", levelStr)
		bidCtCol := fmt.Sprintf("bid_ct_%s", levelStr)

		if bidPxIdx, ok := colIndices[bidPxCol]; ok && bidPxIdx < len(row) && row[bidPxIdx] != "" {
			bidSzIdx, okSz := colIndices[bidSzCol]
			bidCtIdx, okCt := colIndices[bidCtCol]
			if !okSz || !okCt || bidSzIdx >= len(row) || bidCtIdx >= len(row) {
				continue
			}
			bidPx, err1 := strconv.ParseFloat(row[bidPxIdx], 64)
			bidSz, err2 := strconv.ParseFloat(row[bidSzIdx], 64)
			bidCt, err3 := strconv.Atoi(row[bidCtIdx])

			if err1 == nil && err2 == nil && err3 == nil && bidPx > 0 {
				bidLevels = append(bidLevels, models.PriceLevel{
					Price: bidPx,
					Size:  bidSz,
					Count: bidCt,
				})
			}
		}

		//ask levels
		askPxCol := fmt.Sprintf("ask_px_%s", levelStr)
		askSzCol := fmt.Sprintf("ask_sz_%s", levelStr)
		askCtCol := fmt.Sprintf("ask_ct_%s", levelStr)

		if askPxIdx, ok := colIndices[askPxCol]; ok && askPxIdx < len(row) && row[askPxIdx] != "" {
			askSzIdx, okSz := colIndices[askSzCol]
			askCtIdx, okCt := colIndices[askCtCol]
			if !okSz || !okCt || askSzIdx >= len(row) || askCtIdx >= len(row) {
				continue
			}
			askPx, err1 := strconv.ParseFloat(row[askPxIdx], 64)
			askSz, err2 := strconv.ParseFloat(row[askSzIdx], 64)
			askCt, err3 := strconv.Atoi(row[askCtIdx])

			if err1 == nil && err2 == nil && err3 == nil && askPx > 0 {
				askLevels = append(askLevels, models.PriceLevel{
					Price: askPx,
					Size:  askSz,
					Count: askCt,
				})
			}
		}
	}

	//sort levels: bids descending, asks ascending
	sort.Slice(bidLevels, func(i, j int) bool {
		return bidLevels[i].Price > bidLevels[j].Price
	})
	sort.Slice(askLevels, func(i, j int) bool {
		return askLevels[i].Price < askLevels[j].Price
	})

	return &models.OrderBookSnapshot{
		Timestamp: timestamp,
		BidLevels: bidLevels,
		AskLevels: askLevels,
	}
}

// standardize timestamp - preserves full nanosecond precision
// Handles RFC3339Nano format: 2025-06-10T23:52:40.065054761Z
func ParseTimestamp(tsStr string) (int64, error) {
	// Try RFC3339Nano first (handles full nanosecond precision with Z suffix)
	t, err := time.Parse(time.RFC3339Nano, tsStr)
	if err == nil {
		return t.UnixNano(), nil
	}

	// If no Z suffix, try adding it
	if !strings.HasSuffix(tsStr, "Z") {
		t, err = time.Parse(time.RFC3339Nano, tsStr+"Z")
		if err == nil {
			return t.UnixNano(), nil
		}
	}

	// Fallback to RFC3339 (without nanoseconds)
	t, err = time.Parse(time.RFC3339, tsStr)
	if err == nil {
		return t.UnixNano(), nil
	}

	// Last resort: try without Z suffix
	if !strings.HasSuffix(tsStr, "Z") {
		t, err = time.Parse(time.RFC3339, tsStr+"Z")
		if err == nil {
			return t.UnixNano(), nil
		}
	}

	return 0, fmt.Errorf("failed to parse timestamp: %s", tsStr)
}

func LoadSnapshot(index int, orderBookData *models.OrderBookData, snapshotCache *models.SnapshotCache) (*models.OrderBookSnapshot, error) {
	startTime := time.Now()

	//check cache
	if snapshot, ok := snapshotCache.Get(index); ok {
		log.Printf("[LoadSnapshot %d] Cache HIT (took %v)", index, time.Since(startTime))
		return snapshot, nil
	}

	log.Printf("[LoadSnapshot %d] Cache MISS - loading from disk", index)

	//load from disk if not in cache
	dataFilePath := orderBookData.GetDataFilePath()
	totalSnapshots := orderBookData.GetTotalSnapshots()

	if dataFilePath == "" {
		return nil, fmt.Errorf("no data file available")
	}

	if index < 0 || int64(index) >= totalSnapshots {
		return nil, fmt.Errorf("index out of range")
	}

	file, err := os.Open(dataFilePath)
	if err != nil {
		return nil, err
	}
	defer file.Close()

	// buffered reader
	scanner := bufio.NewScanner(file)
	buf := make([]byte, 0, 64*1024)
	scanner.Buffer(buf, 1024*1024)

	currentIndex := 0
	linesScanned := 0
	for scanner.Scan() {
		linesScanned++
		if currentIndex == index {
			var snapshot models.OrderBookSnapshot
			if err := json.Unmarshal(scanner.Bytes(), &snapshot); err != nil {
				return nil, err
			}
			snapshotCache.Set(index, snapshot)
			duration := time.Since(startTime)
			log.Printf("[LoadSnapshot %d] Loaded from disk in %v (scanned %d lines)", index, duration, linesScanned)
			return &snapshot, nil
		}
		currentIndex++
	}

	return nil, fmt.Errorf("snapshot not found")
}
