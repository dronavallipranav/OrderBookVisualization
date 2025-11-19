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
	snapshots   map[int]OrderBookSnapshot
	maxSize     int
	accessOrder []int // LRU tracking
}

func NewSnapshotCache() *SnapshotCache {
	return &SnapshotCache{
		snapshots:   make(map[int]OrderBookSnapshot),
		maxSize:     1000, // Limit cache to 1000 snapshots
		accessOrder: make([]int, 0, 1000),
	}
}

func (c *SnapshotCache) Get(index int) (*OrderBookSnapshot, bool) {
	c.Lock()
	defer c.Unlock()
	snapshot, ok := c.snapshots[index]
	if ok {
		// Update access order for LRU
		c.updateAccessOrder(index)
		return &snapshot, true
	}
	return nil, false
}

func (c *SnapshotCache) Set(index int, snapshot OrderBookSnapshot) {
	c.Lock()
	defer c.Unlock()

	// If cache is full and this is a new entry, evict least recently used
	_, exists := c.snapshots[index]
	if len(c.snapshots) >= c.maxSize && !exists {
		c.evictLRU()
	}

	c.snapshots[index] = snapshot
	c.updateAccessOrder(index)
}

func (c *SnapshotCache) updateAccessOrder(index int) {
	// Remove index from access order if it exists
	for i, idx := range c.accessOrder {
		if idx == index {
			c.accessOrder = append(c.accessOrder[:i], c.accessOrder[i+1:]...)
			break
		}
	}
	// Add to end (most recently used)
	c.accessOrder = append(c.accessOrder, index)
	// Keep access order size reasonable
	if len(c.accessOrder) > c.maxSize*2 {
		c.accessOrder = c.accessOrder[len(c.accessOrder)-c.maxSize:]
	}
}

func (c *SnapshotCache) evictLRU() {
	if len(c.accessOrder) == 0 {
		return
	}
	// Remove least recently used (first in order)
	lruIndex := c.accessOrder[0]
	delete(c.snapshots, lruIndex)
	c.accessOrder = c.accessOrder[1:]
}

func (c *SnapshotCache) Clear() {
	c.Lock()
	defer c.Unlock()
	c.snapshots = make(map[int]OrderBookSnapshot)
	c.accessOrder = make([]int, 0, 1000)
}
