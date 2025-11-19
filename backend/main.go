package main

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"time"

	"orderbook-visualization/models"
	"orderbook-visualization/utils"

	"github.com/gorilla/handlers"
	"github.com/gorilla/mux"
)

var (
	orderBookData = &models.OrderBookData{}
	snapshotCache = models.NewSnapshotCache()
)

func uploadHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	file, header, err := r.FormFile("file")
	if err != nil {
		http.Error(w, fmt.Sprintf("Failed to get file: %v", err), http.StatusBadRequest)
		return
	}
	defer file.Close()

	if err := os.MkdirAll(utils.DataDir, 0755); err != nil {
		http.Error(w, fmt.Sprintf("Failed to create data directory: %v", err), http.StatusInternalServerError)
		return
	}

	//save uploaded file to data directory (persists during processing)
	csvFilePath := filepath.Join(utils.DataDir, fmt.Sprintf("uploaded-%d.csv", time.Now().UnixNano()))
	csvFile, err := os.Create(csvFilePath)
	if err != nil {
		http.Error(w, fmt.Sprintf("Failed to create file: %v", err), http.StatusInternalServerError)
		return
	}

	_, err = io.Copy(csvFile, file)
	csvFile.Close()
	if err != nil {
		os.Remove(csvFilePath)
		http.Error(w, fmt.Sprintf("Failed to save file: %v", err), http.StatusInternalServerError)
		return
	}

	log.Printf("Received file: %s, size: %d bytes", header.Filename, header.Size)

	// Clear state and delete old data file immediately when new upload starts
	snapshotCache.Clear()
	oldDataFilePath := orderBookData.GetDataFilePath()
	orderBookData.SetTotalSnapshots(0)
	orderBookData.SetDataFilePath("")

	// Delete old snapshots.jsonl file if it exists
	if oldDataFilePath != "" {
		if err := os.Remove(oldDataFilePath); err != nil && !os.IsNotExist(err) {
			log.Printf("Warning: Failed to remove old data file %s: %v", oldDataFilePath, err)
		} else if err == nil {
			log.Printf("Removed old data file: %s", oldDataFilePath)
		}
	}

	go func() {
		defer os.Remove(csvFilePath)
		log.Println("Starting CSV processing...")
		if err := utils.ProcessCSV(csvFilePath, orderBookData, snapshotCache); err != nil {
			log.Printf("Error processing CSV: %v", err)
		} else {
			log.Println("CSV processing completed successfully")
		}
	}()

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]string{
		"status":  "processing",
		"message": "File uploaded and processing started",
	})
}

func resetHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	// Clear state and delete old data file
	snapshotCache.Clear()
	oldDataFilePath := orderBookData.GetDataFilePath()
	orderBookData.SetTotalSnapshots(0)
	orderBookData.SetDataFilePath("")

	// Delete old snapshots.jsonl file if it exists
	if oldDataFilePath != "" {
		if err := os.Remove(oldDataFilePath); err != nil && !os.IsNotExist(err) {
			log.Printf("Warning: Failed to remove old data file %s: %v", oldDataFilePath, err)
		} else if err == nil {
			log.Printf("Removed old data file: %s", oldDataFilePath)
		}
	}

	log.Println("Data reset: cleared cache and removed old files")

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]string{
		"status":  "reset",
		"message": "Data cleared successfully",
	})
}

func getSnapshotsHandler(w http.ResponseWriter, r *http.Request) {
	startTime := time.Now()
	totalSnapshots := orderBookData.GetTotalSnapshots()
	dataFilePath := orderBookData.GetDataFilePath()

	//parse pagination parameters
	startStr := r.URL.Query().Get("start")
	limitStr := r.URL.Query().Get("limit")

	start := 0
	limit := 1000

	if startStr != "" {
		if s, err := strconv.Atoi(startStr); err == nil {
			start = s
		}
	}
	if limitStr != "" {
		if l, err := strconv.Atoi(limitStr); err == nil && l > 0 && l <= 1000 {
			limit = l
		}
	}

	if start < 0 {
		start = 0
	}
	if int64(start) >= totalSnapshots {
		start = int(totalSnapshots) - 1
		if start < 0 {
			start = 0
		}
	}

	end := start + limit
	if int64(end) > totalSnapshots {
		end = int(totalSnapshots)
	}

	log.Printf("[GET /api/snapshots] Loading snapshots %d-%d (chunk %d, size %d)", start, end-1, start/1000, end-start)

	if dataFilePath == "" {
		http.Error(w, "No data file available", http.StatusServiceUnavailable)
		return
	}

	snapshots := make([]models.OrderBookSnapshot, 0, end-start)
	file, err := os.Open(dataFilePath)
	// to scale: request user's processed file from s3
	if err != nil {
		log.Printf("[GET /api/snapshots] ERROR: Failed to open data file: %v", err)
		http.Error(w, "Failed to open data file", http.StatusInternalServerError)
		return
	}
	defer file.Close()

	// Optimize: For large files, sample to estimate line size, then seek approximately
	// Note: This is still approximate because JSONL lines vary in length
	// For true O(1) access, we'd need an index file mapping snapshot->byte_offset
	fileInfo, err := file.Stat()
	var currentIndex int
	var scanner *bufio.Scanner

	if err == nil && fileInfo.Size() > 0 && totalSnapshots > 0 && start > 10000 {
		// Sample first 1000 lines to get actual average line size (more accurate than file size / total)
		sampleSize := 1000
		if int64(sampleSize) > totalSnapshots {
			sampleSize = int(totalSnapshots)
		}

		file.Seek(0, 0)
		sampleScanner := bufio.NewScanner(file)
		sampleScanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)

		totalSampleBytes := int64(0)
		sampleCount := 0
		for sampleScanner.Scan() && sampleCount < sampleSize {
			totalSampleBytes += int64(len(sampleScanner.Bytes()) + 1) // +1 for newline
			sampleCount++
		}

		if sampleCount > 0 {
			avgBytesPerSnapshot := float64(totalSampleBytes) / float64(sampleCount)
			// Estimate position - this will be approximate due to variable line lengths
			estimatedOffset := int64(float64(start) * avgBytesPerSnapshot)

			// Seek to estimated position (may be off by some lines due to variance)
			if estimatedOffset > 0 && estimatedOffset < fileInfo.Size() {
				file.Seek(estimatedOffset, 0)
				reader := bufio.NewReader(file)
				reader.ReadBytes('\n') // Skip partial line if in middle of one

				scanner = bufio.NewScanner(reader)
				scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)

				// Estimate current position and scan forward to actual start
				// We might be off by a few hundred lines due to variance, but that's much better than millions
				currentIndex = int(float64(estimatedOffset) / avgBytesPerSnapshot)

				// Scan forward to find actual start (usually within 100-500 lines)
				// If we overshot, we'd need to scan backward, but that's rare
				for scanner.Scan() && currentIndex < start {
					currentIndex++
				}
			} else {
				// Fallback: scan from beginning
				file.Seek(0, 0)
				scanner = bufio.NewScanner(file)
				scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)
				currentIndex = 0
			}
		} else {
			// Fallback: scan from beginning
			file.Seek(0, 0)
			scanner = bufio.NewScanner(file)
			scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)
			currentIndex = 0
		}
	} else {
		// For small offsets (< 10k), scan from beginning (fast enough)
		scanner = bufio.NewScanner(file)
		scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)
		currentIndex = 0
	}

	linesScanned := 0
	for scanner.Scan() {
		linesScanned++
		if currentIndex >= start && currentIndex < end {
			var snapshot models.OrderBookSnapshot
			if err := json.Unmarshal(scanner.Bytes(), &snapshot); err == nil {
				snapshots = append(snapshots, snapshot)
			}
		}
		if currentIndex >= end {
			break
		}
		currentIndex++
	}

	duration := time.Since(startTime)
	log.Printf("[GET /api/snapshots] Loaded %d snapshots in %v (scanned %d lines, chunk %d)",
		len(snapshots), duration, linesScanned, start/1000)

	response := map[string]interface{}{
		"snapshots":      snapshots,
		"totalSnapshots": totalSnapshots,
		"start":          start,
		"limit":          limit,
		"hasMore":        int64(end) < totalSnapshots,
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(response)
}

func getSnapshotHandler(w http.ResponseWriter, r *http.Request) {
	startTime := time.Now()
	vars := mux.Vars(r)
	indexStr := vars["index"]

	index, err := strconv.Atoi(indexStr)
	if err != nil {
		log.Printf("[GET /api/snapshot/%s] ERROR: Invalid index: %v", indexStr, err)
		http.Error(w, "Invalid index", http.StatusBadRequest)
		return
	}

	log.Printf("[GET /api/snapshot/%d] Loading snapshot %d", index, index)
	snapshot, err := utils.LoadSnapshot(index, orderBookData, snapshotCache)
	if err != nil {
		log.Printf("[GET /api/snapshot/%d] ERROR: %v", index, err)
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}

	duration := time.Since(startTime)
	log.Printf("[GET /api/snapshot/%d] Loaded snapshot in %v", index, duration)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(snapshot)
}

func getStatsHandler(w http.ResponseWriter, r *http.Request) {
	totalSnapshots := orderBookData.GetTotalSnapshots()
	dataFilePath := orderBookData.GetDataFilePath()

	stats := map[string]interface{}{
		"totalSnapshots": totalSnapshots,
		"status":         "ready",
	}

	if totalSnapshots > 0 && dataFilePath != "" {

		if first, err := utils.LoadSnapshot(0, orderBookData, snapshotCache); err == nil {
			stats["firstTimestamp"] = first.Timestamp
		}
		if last, err := utils.LoadSnapshot(int(totalSnapshots-1), orderBookData, snapshotCache); err == nil {
			stats["lastTimestamp"] = last.Timestamp
		}
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(stats)
}

func main() {
	r := mux.NewRouter()

	//routes
	r.HandleFunc("/api/upload", uploadHandler).Methods("POST")
	r.HandleFunc("/api/reset", resetHandler).Methods("POST")
	r.HandleFunc("/api/snapshots", getSnapshotsHandler).Methods("GET")
	r.HandleFunc("/api/snapshot/{index}", getSnapshotHandler).Methods("GET")
	r.HandleFunc("/api/stats", getStatsHandler).Methods("GET")

	//cors
	corsHandler := handlers.CORS(
		handlers.AllowedOrigins([]string{"http://localhost:3000"}),
		handlers.AllowedMethods([]string{"GET", "POST", "OPTIONS"}),
		handlers.AllowedHeaders([]string{"Content-Type"}),
	)(r)

	port := ":8080"
	log.Printf("Server starting on port %s", port)
	log.Fatal(http.ListenAndServe(port, corsHandler))
}
