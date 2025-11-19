package models

import "sync"

// one row of orderbook data
type OrderBookSnapshot struct {
	Timestamp int64        `json:"timestamp"`
	BidLevels []PriceLevel `json:"bidLevels"`
	AskLevels []PriceLevel `json:"askLevels"`
	TimeIndex int          `json:"timeIndex"`
}

type PriceLevel struct {
	Price float64 `json:"price"`
	Size  float64 `json:"size"`
	Count int     `json:"count"`
}

// orderbook data metadata
type OrderBookData struct {
	TotalSnapshots int64  `json:"totalSnapshots"`
	DataFilePath   string `json:"-"`
	mu             sync.RWMutex
}

// get the total number of snapshots
func (o *OrderBookData) GetTotalSnapshots() int64 {
	o.mu.RLock()
	defer o.mu.RUnlock()
	return o.TotalSnapshots
}

// set the total number of snapshots
func (o *OrderBookData) SetTotalSnapshots(count int64) {
	o.mu.Lock()
	defer o.mu.Unlock()
	o.TotalSnapshots = count
}

// get the data file path
func (o *OrderBookData) GetDataFilePath() string {
	o.mu.RLock()
	defer o.mu.RUnlock()
	return o.DataFilePath
}

// set the data file path
func (o *OrderBookData) SetDataFilePath(path string) {
	o.mu.Lock()
	defer o.mu.Unlock()
	o.DataFilePath = path
}

type SnapshotCache struct {
	sync.RWMutex
	snapshots map[int]OrderBookSnapshot
}

func NewSnapshotCache() *SnapshotCache {
	return &SnapshotCache{
		snapshots: make(map[int]OrderBookSnapshot),
	}
}

func (c *SnapshotCache) Get(index int) (*OrderBookSnapshot, bool) {
	c.RLock()
	defer c.RUnlock()
	snapshot, ok := c.snapshots[index]
	if !ok {
		return nil, false
	}
	return &snapshot, true
}

func (c *SnapshotCache) Set(index int, snapshot OrderBookSnapshot) {
	c.Lock()
	defer c.Unlock()
	c.snapshots[index] = snapshot
}

func (c *SnapshotCache) Clear() {
	c.Lock()
	defer c.Unlock()
	c.snapshots = make(map[int]OrderBookSnapshot)
}
