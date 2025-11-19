package utils

import (
	"bufio"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"sort"
	"time"

	"orderbook-visualization/models"
)

// linearly process csv, benchmark
func ProcessCSVLinear(filePath string, orderBookData *models.OrderBookData, snapshotCache *models.SnapshotCache) error {
	return ProcessCSVLinearWithOutputDir(filePath, DataDir, orderBookData, snapshotCache)
}

func ProcessCSVLinearWithOutputDir(filePath, outputDir string, orderBookData *models.OrderBookData, snapshotCache *models.SnapshotCache) error {
	startTime := time.Now()
	log.Println("Starting linear CSV processing...")

	file, err := os.Open(filePath)
	if err != nil {
		return fmt.Errorf("failed to open file: %w", err)
	}
	defer file.Close()

	reader := csv.NewReader(file)
	reader.Comma = ','
	reader.ReuseRecord = true

	header, err := reader.Read()
	if err != nil {
		return fmt.Errorf("failed to read header: %w", err)
	}

	colIndices := make(map[string]int)
	for i, col := range header {
		colIndices[col] = i
	}

	if err := os.MkdirAll(DataDir, 0755); err != nil {
		return fmt.Errorf("failed to create data directory: %w", err)
	}

	snapshots := make([]models.OrderBookSnapshot, 0)
	rowCount := 0

	log.Println("Reading and parsing CSV rows...")
	for {
		row, err := reader.Read()
		if err != nil {
			if err.Error() == "EOF" {
				break
			}
			log.Printf("Error reading row: %v", err)
			continue
		}

		snapshot := ParseRow(row, colIndices)
		if snapshot != nil {
			snapshots = append(snapshots, *snapshot)
		}

		rowCount++
		if rowCount%100000 == 0 {
			log.Printf("Processed %d rows, parsed %d snapshots", rowCount, len(snapshots))
		}
	}

	log.Printf("Parsed %d snapshots in %v, now sorting...", len(snapshots), time.Since(startTime))

	sortStart := time.Now()
	sort.Slice(snapshots, func(i, j int) bool {
		return snapshots[i].Timestamp < snapshots[j].Timestamp
	})
	log.Printf("Sorted %d snapshots in %v", len(snapshots), time.Since(sortStart))

	dataFilePath := filepath.Join(DataDir, "snapshots-linear.jsonl")
	dataFile, err := os.Create(dataFilePath)
	if err != nil {
		return fmt.Errorf("failed to create data file: %w", err)
	}
	defer dataFile.Close()

	dataWriter := bufio.NewWriterSize(dataFile, 512*1024)
	defer dataWriter.Flush()
	dataEncoder := json.NewEncoder(dataWriter)

	writeStart := time.Now()
	for i := range snapshots {
		snapshots[i].TimeIndex = i
		if err := dataEncoder.Encode(snapshots[i]); err != nil {
			log.Printf("Error encoding snapshot: %v", err)
			continue
		}

		if i >= len(snapshots)-MaxCacheSize {
			snapshotCache.Set(i, snapshots[i])
		}
	}
	log.Printf("Wrote %d snapshots to disk in %v", len(snapshots), time.Since(writeStart))

	orderBookData.SetTotalSnapshots(int64(len(snapshots)))
	orderBookData.SetDataFilePath(dataFilePath)

	totalTime := time.Since(startTime)
	log.Printf("Linear processing completed in %v", totalTime)
	log.Printf("  - Parsed: %d snapshots", len(snapshots))
	log.Printf("  - Total time: %v", totalTime)

	return nil
}
