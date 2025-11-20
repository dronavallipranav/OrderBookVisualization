# Interactive Limit Order Book Visualization

## Setup

### Prerequisites
- Go 1.23 or later
- Node.js 22.14.0
- npm

### Backend Setup

```bash
cd backend
go mod tidy
go run main.go
```

The backend server will start on `http://localhost:8080`

### Frontend Setup

```bash
cd frontend
npm install
npm run dev
```

The frontend will start on `http://localhost:3000`

## Usage

1. Start the backend server
2. Start the frontend development server
3. Open `http://localhost:3000` in your browser

## API Endpoints

- `POST /api/upload` - Upload and process CSV file
- `GET /api/snapshots` - Get all orderbook snapshots
- `GET /api/snapshot/{index}` - Get specific snapshot by index
- `GET /api/stats` - Get processing statistics

## Data Format

The CSV file should have the following columns:
- `ts_recv`, `ts_event`
- `bid_px_00` through `bid_px_09` - Bid prices for 10 levels
- `ask_px_00` through `ask_px_09` - Ask prices for 10 levels
- `bid_sz_00` through `bid_sz_09` - Bid sizes for 10 levels
- `ask_sz_00` through `ask_sz_09` - Ask sizes for 10 levels
- `bid_ct_00` through `bid_ct_09` - Bid counts for 10 levels
- `ask_ct_00` through `ask_ct_09` - Ask counts for 10 levels
- `symbol`

# Benchmarks

## Test Data Set - 1GB

=== Performance Comparison ===
Parallel: 20.791892554s
Linear:   42.995085155s
Speedup:  2.07x

✓ Files match! Integrity verified.