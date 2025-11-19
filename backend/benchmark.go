//go:build ignore
// +build ignore

package main

import (
	"bufio"
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"time"

	"orderbook-visualization/models"
	"orderbook-visualization/utils"
)

func main() {
	var (
		csvFile       = flag.String("file", "", "Path to CSV file to process")
		mode          = flag.String("mode", "both", "Processing mode: 'parallel', 'linear', or 'both' (default)")
		verifyOnly    = flag.Bool("verify", false, "Only verify existing output files (skip processing)")
		outputDirFlag = flag.String("output", "data", "Output directory for processed files")
	)
	flag.Parse()

	if *csvFile == "" && !*verifyOnly {
		fmt.Println("Usage: go run benchmark.go -file <csv_file> [-mode parallel|linear|both] [-verify]")
		flag.PrintDefaults()
		os.Exit(1)
	}

	// Use output directory (defaults to "data" if not specified)
	outputDir := *outputDirFlag
	if outputDir == "" {
		outputDir = "data"
	}

	if *verifyOnly {
		verifyIntegrity(outputDir)
		return
	}

	orderBookDataParallel := &models.OrderBookData{}
	snapshotCacheParallel := models.NewSnapshotCache()

	orderBookDataLinear := &models.OrderBookData{}
	snapshotCacheLinear := models.NewSnapshotCache()

	switch *mode {
	case "parallel":
		fmt.Println("\n=== Running PARALLEL processing ===")
		if err := utils.ProcessCSVWithOutputDir(*csvFile, outputDir, orderBookDataParallel, snapshotCacheParallel); err != nil {
			log.Fatalf("Parallel processing failed: %v", err)
		}
		fmt.Println("\n=== Parallel processing completed ===")

	case "linear":
		fmt.Println("=== Running LINEAR processing ===")
		if err := utils.ProcessCSVLinearWithOutputDir(*csvFile, outputDir, orderBookDataLinear, snapshotCacheLinear); err != nil {
			log.Fatalf("Linear processing failed: %v", err)
		}
		fmt.Println("\n=== Linear processing completed ===")

	case "both":
		fmt.Println("=== Running BOTH processing modes for comparison ===")
		fmt.Println("\n--- PARALLEL MODE ---")
		parallelStart := time.Now()
		if err := utils.ProcessCSVWithOutputDir(*csvFile, outputDir, orderBookDataParallel, snapshotCacheParallel); err != nil {
			log.Fatalf("Parallel processing failed: %v", err)
		}
		parallelTime := time.Since(parallelStart)

		fmt.Println("\n--- LINEAR MODE ---")
		linearStart := time.Now()
		if err := utils.ProcessCSVLinearWithOutputDir(*csvFile, outputDir, orderBookDataLinear, snapshotCacheLinear); err != nil {
			log.Fatalf("Linear processing failed: %v", err)
		}
		linearTime := time.Since(linearStart)

		fmt.Println("\n=== Performance Comparison ===")
		fmt.Printf("Parallel: %v\n", parallelTime)
		fmt.Printf("Linear:   %v\n", linearTime)
		fmt.Printf("Speedup:  %.2fx\n", float64(linearTime)/float64(parallelTime))

		fmt.Println("\n=== Verifying Integrity ===")
		verifyIntegrity(outputDir)
	}

	fmt.Println("\n=== Verification Complete ===")
}

func verifyIntegrity(dataDir string) {
	parallelFile := filepath.Join(dataDir, "snapshots.jsonl")
	linearFile := filepath.Join(dataDir, "snapshots-linear.jsonl")

	// Check if both files exist
	parallelExists := fileExists(parallelFile)
	linearExists := fileExists(linearFile)

	if !parallelExists && !linearExists {
		log.Fatal("No output files found. Run processing first.")
	}

	if parallelExists && linearExists {
		fmt.Println("Comparing parallel and linear outputs...")
		if err := compareFiles(parallelFile, linearFile); err != nil {
			log.Fatalf("Verification failed: %v", err)
		}
		fmt.Println("✓ Files match! Integrity verified.")
	} else if parallelExists {
		fmt.Println("Only parallel output found. Verifying internal consistency...")
		if err := verifyFileConsistency(parallelFile); err != nil {
			log.Fatalf("Verification failed: %v", err)
		}
		fmt.Println("✓ Parallel output is consistent.")
	} else if linearExists {
		fmt.Println("Only linear output found. Verifying internal consistency...")
		if err := verifyFileConsistency(linearFile); err != nil {
			log.Fatalf("Verification failed: %v", err)
		}
		fmt.Println("✓ Linear output is consistent.")
	}
}

func compareFiles(file1, file2 string) error {
	f1, err := os.Open(file1)
	if err != nil {
		return fmt.Errorf("failed to open %s: %w", file1, err)
	}
	defer f1.Close()

	f2, err := os.Open(file2)
	if err != nil {
		return fmt.Errorf("failed to open %s: %w", file2, err)
	}
	defer f2.Close()

	scanner1 := bufio.NewScanner(f1)
	scanner2 := bufio.NewScanner(f2)

	count := 0
	errors := 0
	maxErrors := 10

	for scanner1.Scan() && scanner2.Scan() {
		var snap1, snap2 models.OrderBookSnapshot
		if err := json.Unmarshal(scanner1.Bytes(), &snap1); err != nil {
			return fmt.Errorf("failed to parse snapshot %d in file1: %w", count, err)
		}
		if err := json.Unmarshal(scanner2.Bytes(), &snap2); err != nil {
			return fmt.Errorf("failed to parse snapshot %d in file2: %w", count, err)
		}

		// Compare timestamps
		if snap1.Timestamp != snap2.Timestamp {
			if errors < maxErrors {
				fmt.Printf("  ✗ Mismatch at index %d: timestamps differ (%d vs %d)\n", count, snap1.Timestamp, snap2.Timestamp)
			}
			errors++
		}

		// Compare bid/ask levels count
		if len(snap1.BidLevels) != len(snap2.BidLevels) || len(snap1.AskLevels) != len(snap2.AskLevels) {
			if errors < maxErrors {
				fmt.Printf("  ✗ Mismatch at index %d: level counts differ\n", count)
			}
			errors++
		}

		count++
		if count%100000 == 0 {
			fmt.Printf("  Compared %d snapshots...\n", count)
		}
	}

	if scanner1.Scan() || scanner2.Scan() {
		return fmt.Errorf("files have different lengths")
	}

	if errors > 0 {
		return fmt.Errorf("found %d mismatches out of %d snapshots", errors, count)
	}

	fmt.Printf("  ✓ Compared %d snapshots - all match!\n", count)
	return nil
}

func verifyFileConsistency(filePath string) error {
	file, err := os.Open(filePath)
	if err != nil {
		return fmt.Errorf("failed to open file: %w", err)
	}
	defer file.Close()

	scanner := bufio.NewScanner(file)
	var prevTimestamp int64 = 0
	count := 0
	errors := 0

	for scanner.Scan() {
		var snapshot models.OrderBookSnapshot
		if err := json.Unmarshal(scanner.Bytes(), &snapshot); err != nil {
			return fmt.Errorf("failed to parse snapshot %d: %w", count, err)
		}

		// Verify timestamps are in ascending order
		if count > 0 && snapshot.Timestamp < prevTimestamp {
			if errors < 10 {
				fmt.Printf("  ✗ Out of order at index %d: timestamp %d < previous %d\n", count, snapshot.Timestamp, prevTimestamp)
			}
			errors++
		}

		// Verify TimeIndex matches position
		if snapshot.TimeIndex != count {
			if errors < 10 {
				fmt.Printf("  ✗ TimeIndex mismatch at position %d: expected %d, got %d\n", count, count, snapshot.TimeIndex)
			}
			errors++
		}

		prevTimestamp = snapshot.Timestamp
		count++

		if count%100000 == 0 {
			fmt.Printf("  Verified %d snapshots...\n", count)
		}
	}

	if errors > 0 {
		return fmt.Errorf("found %d consistency errors out of %d snapshots", errors, count)
	}

	fmt.Printf("  ✓ Verified %d snapshots - all consistent!\n", count)
	return nil
}

func fileExists(filePath string) bool {
	_, err := os.Stat(filePath)
	return err == nil
}
