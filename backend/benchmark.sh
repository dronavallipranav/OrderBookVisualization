#!/bin/bash

# Benchmarking Script for Orderbook Processing
# Usage: ./benchmark.sh <csv_file> [mode]
#   mode: parallel, linear, or both (default: both)

CSV_FILE="$1"
MODE="${2:-both}"

if [ -z "$CSV_FILE" ]; then
    echo "Usage: ./benchmark.sh <csv_file> [mode]"
    echo "  mode: parallel, linear, or both (default: both)"
    echo ""
    echo "Examples:"
    echo "  ./benchmark.sh data.csv both          # Run both and compare"
    echo "  ./benchmark.sh data.csv parallel      # Run parallel only"
    echo "  ./benchmark.sh data.csv linear        # Run linear only"
    echo "  ./benchmark.sh -verify                # Verify existing outputs only"
    exit 1
fi

if [ ! -f "$CSV_FILE" ]; then
    echo "Error: CSV file '$CSV_FILE' not found"
    exit 1
fi

echo "=========================================="
echo "Orderbook Processing Benchmark Tool"
echo "=========================================="
echo "CSV File: $CSV_FILE"
echo "Mode: $MODE"
echo ""

# Build the benchmarking tool
echo "Building benchmarking tool..."
go build -o benchmark-tool benchmark.go

if [ $? -ne 0 ]; then
    echo "Error: Failed to build benchmarking tool"
    exit 1
fi

# Run benchmark
echo ""
echo "Running benchmark..."
./benchmark-tool -file "$CSV_FILE" -mode "$MODE"

# Cleanup
rm -f benchmark-tool

echo ""
echo "Done!"

