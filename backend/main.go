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

func getSnapshotsHandler(w http.ResponseWriter, r *http.Request) {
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

	if dataFilePath == "" {
		http.Error(w, "No data file available", http.StatusServiceUnavailable)
		return
	}

	snapshots := make([]models.OrderBookSnapshot, 0, end-start)
	file, err := os.Open(dataFilePath)
	// to scale: request user's processed file from s3
	if err != nil {
		http.Error(w, "Failed to open data file", http.StatusInternalServerError)
		return
	}
	defer file.Close()

	scanner := bufio.NewScanner(file)
	currentIndex := 0
	for scanner.Scan() {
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
	vars := mux.Vars(r)
	indexStr := vars["index"]

	index, err := strconv.Atoi(indexStr)
	if err != nil {
		http.Error(w, "Invalid index", http.StatusBadRequest)
		return
	}

	snapshot, err := utils.LoadSnapshot(index, orderBookData, snapshotCache)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}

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
