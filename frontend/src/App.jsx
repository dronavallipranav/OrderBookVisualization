import React, { useState, useEffect, useRef } from 'react'
import axios from 'axios'
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer
} from 'recharts'
import './index.css'

const API_BASE = '/api'
const FONT_FAMILY = '-apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif'
const SECTION_TITLE_STYLE = {
  fontSize: '20px',
  fontWeight: 600,
  marginBottom: '24px',
  color: '#1D1D1F',
  fontFamily: FONT_FAMILY,
}
const HISTORICAL_TOOLTIP_STYLE = {
  backgroundColor: 'rgba(255, 255, 255, 0.95)',
  border: '1px solid rgba(210, 210, 215, 0.5)',
  borderRadius: '12px',
  padding: '16px',
  fontSize: '13px',
  fontFamily: FONT_FAMILY,
  boxShadow: '0 4px 12px rgba(0, 0, 0, 0.1)',
}
const ORDERBOOK_TOOLTIP_STYLE = {
  backgroundColor: 'rgba(255, 255, 255, 0.95)',
  border: '1px solid rgba(210, 210, 215, 0.5)',
  borderRadius: '12px',
  padding: '12px',
  fontSize: '13px',
  fontFamily: FONT_FAMILY,
}

const generateColors = (count) => {
  const colors = []
  const hueStep = 360 / Math.max(count, 1)
  for (let i = 0; i < count; i++) {
    const hue = (i * hueStep) % 360
    const saturation = 60 + (i % 3) * 15
    const lightness = 45 + (i % 2) * 10
    colors.push(`hsla(${hue}, ${saturation}%, ${lightness}%, 0.7)`)
  }
  return colors
}

const generateHistoricalColors = (labels) => {
  const colors = []
  labels.forEach((label) => {
    if (label.startsWith('Bid')) {
      // Cooler colors for bids: blues, teals, greens (hue 120-240)
      // Generate shades from light blue to dark green
      const bidIndex = parseInt(label.replace('Bid ', '')) - 1
      // Range: 180 (cyan) to 150 (green-blue) to 120 (green)
      const hue = 180 - (bidIndex * 5) // 180 (cyan) down to ~130 (green)
      const saturation = 65 + (bidIndex % 3) * 10 // 65-85%
      const lightness = 50 - (bidIndex % 2) * 5 // 45-50%
      colors.push(`hsla(${hue}, ${saturation}%, ${lightness}%, 0.85)`)
    } else if (label.startsWith('Ask')) {
      // Warmer, more vibrant colors for asks: reds, oranges, pinks (hue 0-60, 300-360)
      // Generate shades from orange-red to deep red
      const askIndex = parseInt(label.replace('Ask ', '')) - 1
      // Range: 0 (red) to 15 (orange-red) to 30 (orange)
      const hue = 0 + (askIndex * 3) // 0 (red) up to ~27 (orange-red)
      const saturation = 75 + (askIndex % 2) * 10 // 75-85% (more vibrant)
      const lightness = 45 - (askIndex % 2) * 3 // 42-45% (darker, more vibrant)
      colors.push(`hsla(${hue}, ${saturation}%, ${lightness}%, 0.85)`)
    } else {
      // Fallback
      colors.push(`hsla(0, 50%, 50%, 0.7)`)
    }
  })
  return colors
}

function App() {
  const [file, setFile] = useState(null)
  const [uploading, setUploading] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [processingProgress, setProcessingProgress] = useState(0) // 0-100
  const [showVisualization, setShowVisualization] = useState(false)
  const [snapshots, setSnapshots] = useState([])
  const [currentIndex, setCurrentIndex] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [stats, setStats] = useState(null)
  const [totalSnapshots, setTotalSnapshots] = useState(0)
  const playIntervalRef = useRef(null)
  const loadedChunksRef = useRef(new Set()) // Track which chunks are loaded
  const loadingChunksRef = useRef(new Set()) // Track chunks currently being loaded
  const fileInputRef = useRef(null) // Reference to file input element
  const shouldCheckExistingDataRef = useRef(true) // Flag to prevent auto-redirect when uploading new file
  const CHUNK_SIZE = 1000
  const MAX_CACHED_CHUNKS = 10 // Keep max 10 chunks in memory (10,000 snapshots)

  useEffect(() => {
    const checkStatus = async () => {
      try {
        const response = await axios.get(`${API_BASE}/stats`)
        setStats(response.data)
        
        const newTotalSnapshots = response.data.totalSnapshots || 0
        setTotalSnapshots(newTotalSnapshots)
        
        if (newTotalSnapshots > 0 && processing) {
          // Processing complete - redirect to visualization
          setProcessing(false)
          setProcessingProgress(100)
          setTimeout(() => {
            setShowVisualization(true)
            setProcessingProgress(0)
            // Re-enable checking for existing data after successful upload
            shouldCheckExistingDataRef.current = true
          }, 500) // Small delay to show 100% completion
        } else if (newTotalSnapshots === 0 && processing) {
          // Still processing - update progress (estimate based on time)
          // Note: For more accurate progress, backend would need to report progress
          setProcessingProgress(prev => Math.min(prev + 2, 95)) // Gradually increase to 95%
          setTimeout(checkStatus, 2000)
        }
      } catch (error) {
        console.error('Error checking status:', error)
      }
    }

    if (processing) {
      setProcessingProgress(10) // Start at 10%
      const interval = setInterval(checkStatus, 2000)
      return () => clearInterval(interval)
    }
  }, [processing])
  
  // Check if data already exists on mount (only once, not when showVisualization changes)
  useEffect(() => {
    if (!shouldCheckExistingDataRef.current) {
      return
    }
    // Only check on initial mount, not when showVisualization changes
    const checkExistingData = async () => {
      try {
        const response = await axios.get(`${API_BASE}/stats`)
        if (response.data.totalSnapshots > 0 && !showVisualization) {
          setTotalSnapshots(response.data.totalSnapshots)
          setShowVisualization(true)
        }
      } catch (error) {
        console.error('Error checking existing data:', error)
      }
    }
    // Only check once on mount
    checkExistingData()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []) // Empty dependency array - only run on mount

  // Get chunk number for an index
  const getChunkNumber = (index) => Math.floor(index / CHUNK_SIZE)
  
  // Get chunk start index
  const getChunkStart = (chunkNum) => chunkNum * CHUNK_SIZE
  
  // Load a specific chunk
  const loadChunk = async (chunkNum) => {
    const chunkId = chunkNum
    if (loadedChunksRef.current.has(chunkId) || loadingChunksRef.current.has(chunkId)) {
      return // Already loaded or loading
    }
    
    const start = getChunkStart(chunkNum)
    const limit = CHUNK_SIZE
    
    loadingChunksRef.current.add(chunkId)
    
    try {
      const response = await axios.get(`${API_BASE}/snapshots`, {
        params: { start, limit }
      })
      
      if (response.data.snapshots && response.data.snapshots.length > 0) {
        if (response.data.totalSnapshots) {
          setTotalSnapshots(response.data.totalSnapshots)
        }
        
        setSnapshots(prev => {
          const newSnapshots = [...prev]
          const neededLength = start + response.data.snapshots.length
          if (newSnapshots.length < neededLength) {
            newSnapshots.length = neededLength
          }
          // Fill in the loaded snapshots
          for (let i = 0; i < response.data.snapshots.length; i++) {
            newSnapshots[start + i] = response.data.snapshots[i]
          }
          return newSnapshots
        })
        
        loadedChunksRef.current.add(chunkId)
      }
    } catch (error) {
      console.error('Error loading chunk:', error)
    } finally {
      loadingChunksRef.current.delete(chunkId)
    }
  }
  
  // Load chunks around a target index (YouTube-style buffering)
  const loadChunksAround = async (targetIndex) => {
    const targetChunk = getChunkNumber(targetIndex)
    const chunksToLoad = []
    
    // Load target chunk and 2 chunks before/after (5 chunks total)
    for (let i = -2; i <= 2; i++) {
      const chunkNum = targetChunk + i
      if (chunkNum >= 0 && !loadedChunksRef.current.has(chunkNum)) {
        chunksToLoad.push(chunkNum)
      }
    }
    
    // Load chunks in parallel
    await Promise.all(chunksToLoad.map(chunkNum => loadChunk(chunkNum)))
    
    // Evict chunks that are far away (keep only MAX_CACHED_CHUNKS chunks)
    evictDistantChunks(targetChunk)
  }
  
  // Evict chunks that are far from current position
  const evictDistantChunks = (currentChunk) => {
    const loadedChunks = Array.from(loadedChunksRef.current).map(Number).sort((a, b) => a - b)
    
    if (loadedChunks.length <= MAX_CACHED_CHUNKS) {
      return // No eviction needed
    }
    
    // Keep chunks closest to current chunk
    const chunksToKeep = new Set()
    const sortedByDistance = loadedChunks
      .map(chunk => ({ chunk, distance: Math.abs(chunk - currentChunk) }))
      .sort((a, b) => a.distance - b.distance)
      .slice(0, MAX_CACHED_CHUNKS)
      .map(item => item.chunk)
    
    sortedByDistance.forEach(chunk => chunksToKeep.add(chunk))
    
    // Evict chunks not in the keep list
    const chunksToEvict = loadedChunks.filter(chunk => !chunksToKeep.has(chunk))
    
    if (chunksToEvict.length > 0) {
      setSnapshots(prev => {
        const newSnapshots = [...prev]
        chunksToEvict.forEach(chunkNum => {
          const chunkStart = getChunkStart(chunkNum)
          const chunkEnd = chunkStart + CHUNK_SIZE
          // Set to null to free memory (but keep array structure)
          for (let i = chunkStart; i < chunkEnd && i < newSnapshots.length; i++) {
            newSnapshots[i] = null
          }
          loadedChunksRef.current.delete(chunkNum)
        })
        return newSnapshots
      })
    }
  }
  
  // Legacy function for initial load
  const loadSnapshots = async (start = 0, limit = 1000) => {
    const chunkNum = getChunkNumber(start)
    await loadChunk(chunkNum)
  }

  useEffect(() => {
    if (totalSnapshots === 0) return
    
    // YouTube-style: Load chunks around current index
    loadChunksAround(currentIndex)
  }, [currentIndex, totalSnapshots])

  // Initial load handled by useEffect that watches totalSnapshots

  const handleFileChange = (e) => {
    setFile(e.target.files[0])
  }

  const handleUpload = async () => {
    if (!file) return

    const formData = new FormData()
    formData.append('file', file)

    setUploading(true)
    setProcessing(true)
    setProcessingProgress(0)

    try {
      await axios.post(`${API_BASE}/upload`, formData, {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      })
      setUploading(false)
    } catch (error) {
      console.error('Upload error:', error)
      setUploading(false)
      setProcessing(false)
      setProcessingProgress(0)
      alert('Upload failed: ' + error.message)
    }
  }

  const handleUploadAnother = async () => {
    // Prevent auto-redirect to visualization when we explicitly want to upload
    shouldCheckExistingDataRef.current = false
    
    // Reset all state
    setFile(null)
    setUploading(false)
    setProcessing(false)
    setProcessingProgress(0)
    setSnapshots([])
    setCurrentIndex(0)
    setIsPlaying(false)
    setStats(null)
    setTotalSnapshots(0)
    setShowVisualization(false)
    loadedChunksRef.current.clear()
    loadingChunksRef.current.clear()
    if (playIntervalRef.current) {
      clearInterval(playIntervalRef.current)
      playIntervalRef.current = null
    }
    // Reset file input element
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
    
    // Call backend reset endpoint to clear old data
    try {
      await axios.post(`${API_BASE}/reset`)
      console.log('Backend data cleared')
    } catch (error) {
      console.error('Error resetting backend:', error)
      // Continue anyway - the upload will clear it
    }
  }

  const handleAdvance = (amount = 100) => {
    const maxIndex = totalSnapshots > 0 ? totalSnapshots - 1 : snapshots.length - 1
    if (currentIndex + amount <= maxIndex) {
      setCurrentIndex(currentIndex + amount)
    } else {
      setCurrentIndex(maxIndex)
    }
  }

  const handleReverse = (amount = 100) => {
    if (currentIndex - amount >= 0) {
      setCurrentIndex(currentIndex - amount)
    } else {
      setCurrentIndex(0)
    }
  }

  const handlePlayStop = () => {
    if (isPlaying) {
      // Stop playback
      setIsPlaying(false)
      if (playIntervalRef.current) {
        clearInterval(playIntervalRef.current)
        playIntervalRef.current = null
      }
    } else {
      // Start playback
      setIsPlaying(true)
      playIntervalRef.current = setInterval(() => {
        setCurrentIndex((prev) => {
          const maxIndex = totalSnapshots > 0 ? totalSnapshots - 1 : snapshots.length - 1
          if (prev + 1 <= maxIndex) {
            return prev + 1
          } else {
            setIsPlaying(false)
            if (playIntervalRef.current) {
              clearInterval(playIntervalRef.current)
              playIntervalRef.current = null
            }
            return prev
          }
        })
      }, 500) // Update every 500ms (slower playback)
    }
  }

  const handleSliderChange = (e) => {
    const newIndex = parseInt(e.target.value)
    setCurrentIndex(newIndex)
    
    // YouTube-style: Immediately load chunks around the target position
    if (totalSnapshots > 0) {
      loadChunksAround(newIndex)
    }
    
    // Stop playback if user manually changes position
    if (isPlaying) {
      setIsPlaying(false)
      if (playIntervalRef.current) {
        clearInterval(playIntervalRef.current)
        playIntervalRef.current = null
      }
    }
  }

  useEffect(() => {
    return () => {
      if (playIntervalRef.current) {
        clearInterval(playIntervalRef.current)
      }
    }
  }, [])

  const getVisualizationData = () => {
    if (snapshots.length === 0 || totalSnapshots === 0) return null

    // If current snapshot not loaded, trigger load and return null
    const currentSnapshot = snapshots[currentIndex]
    if (!currentSnapshot) {
      // Trigger load in background
      if (totalSnapshots > 0) {
        loadChunksAround(currentIndex)
      }
      return null
    }

    const historyLength = Math.min(10, snapshots.length)
    const startIndex = Math.max(0, currentIndex - historyLength + 1)
    const historySnapshots = snapshots.slice(startIndex, currentIndex + 1).filter(s => s !== null)


    // Get top 10 bids and asks, pad to exactly 10 if needed
    const sortedBids = currentSnapshot.bidLevels
      .slice()
      .sort((a, b) => b.price - a.price)
      .slice(0, 10)
    
    const sortedAsks = currentSnapshot.askLevels
      .slice()
      .sort((a, b) => a.price - b.price)
      .slice(0, 10)
    
    // Pad to exactly 10 bids and 10 asks with empty entries (0 volume)
    // This ensures consistent bar chart layout
    const topBids = []
    const bidPriceStep = sortedBids.length > 1 
      ? (sortedBids[0].price - sortedBids[sortedBids.length - 1].price) / Math.max(9, sortedBids.length - 1)
      : 0.01
    
    for (let i = 0; i < 10; i++) {
      if (i < sortedBids.length) {
        topBids.push({
          price: sortedBids[i].price,
          side: 'bid',
          size: sortedBids[i].size,
          levelIndex: i,
        })
      } else {
        // Calculate price for missing level (slightly lower than last)
        const lastPrice = sortedBids.length > 0 
          ? sortedBids[sortedBids.length - 1].price 
          : (sortedAsks.length > 0 ? sortedAsks[0].price - 0.01 : 0)
        const missingPrice = lastPrice - (bidPriceStep * (i - sortedBids.length + 1))
        topBids.push({
          price: Math.max(0, missingPrice),
          side: 'bid',
          size: 0,
          levelIndex: i,
        })
      }
    }
    topBids.reverse() // Reverse for display (lowest to highest)
    
    const topAsks = []
    const askPriceStep = sortedAsks.length > 1
      ? (sortedAsks[sortedAsks.length - 1].price - sortedAsks[0].price) / Math.max(9, sortedAsks.length - 1)
      : 0.01
    
    for (let i = 0; i < 10; i++) {
      if (i < sortedAsks.length) {
        topAsks.push({
          price: sortedAsks[i].price,
          side: 'ask',
          size: sortedAsks[i].size,
          levelIndex: i,
        })
      } else {
        // Calculate price for missing level (slightly higher than last)
        const lastPrice = sortedAsks.length > 0
          ? sortedAsks[sortedAsks.length - 1].price
          : (sortedBids.length > 0 ? sortedBids[0].price + 0.01 : 0)
        const missingPrice = lastPrice + (askPriceStep * (i - sortedAsks.length + 1))
        topAsks.push({
          price: Math.max(0, missingPrice),
          side: 'ask',
          size: 0,
          levelIndex: i,
        })
      }
    }
      
    const sortedLevels = [...topBids, ...topAsks]

    const totalLevels = topBids.length + topAsks.length
    const colors = generateColors(totalLevels)
    
    // Generate historical keys and labels
    const historicalKeys = []
    const historicalLabels = []
    
    topBids.forEach((levelInfo, i) => {
      historicalKeys.push(`bid_${i + 1}`)
      historicalLabels.push(`Bid ${i + 1}`)
    })
    
    topAsks.forEach((levelInfo, i) => {
      historicalKeys.push(`ask_${i + 1}`)
      historicalLabels.push(`Ask ${i + 1}`)
    })
    
    // Generate historical colors based on bid/ask labels
    const historicalColors = generateHistoricalColors(historicalLabels)

    const historicalData = historySnapshots.map((snap, timeIdx) => {
      const actualSnapshotIndex = startIndex + timeIdx
      const dataPoint = { 
        snapshotIndex: actualSnapshotIndex,
        time: actualSnapshotIndex, 
      }
      
      // Get and pad bids/asks to exactly 10 for historical data
      const snapBids = snap.bidLevels
        .slice()
        .sort((a, b) => b.price - a.price)
        .slice(0, 10)
      
      const snapAsks = snap.askLevels
        .slice()
        .sort((a, b) => a.price - b.price)
        .slice(0, 10)
      
      // Collect all prices in this snapshot for normalization
      const allSnapshotPrices = []
      snapBids.forEach(bid => {
        if (bid.price > 0) allSnapshotPrices.push(bid.price)
      })
      snapAsks.forEach(ask => {
        if (ask.price > 0) allSnapshotPrices.push(ask.price)
      })
      
      // Calculate min and max for this snapshot
      const snapMin = allSnapshotPrices.length > 0 ? Math.min(...allSnapshotPrices) : 0
      const snapMax = allSnapshotPrices.length > 0 ? Math.max(...allSnapshotPrices) : 1
      const snapRange = snapMax - snapMin
      
      // Normalize function: scale price to 0-1 range
      const normalize = (price) => {
        if (price == null || price <= 0 || snapRange === 0) return null
        return (price - snapMin) / snapRange
      }
      
      // Always include exactly 10 bids and 10 asks in historical data (normalized)
      for (let idx = 0; idx < 10; idx++) {
        const bidKey = `bid_${idx + 1}`
        if (idx < snapBids.length) {
          dataPoint[bidKey] = normalize(snapBids[snapBids.length - 1 - idx].price) // Reverse order for display
        } else {
          dataPoint[bidKey] = snapBids.length > 0 ? normalize(snapBids[snapBids.length - 1].price) : null
        }
      }
      
      for (let idx = 0; idx < 10; idx++) {
        const askKey = `ask_${idx + 1}`
        if (idx < snapAsks.length) {
          dataPoint[askKey] = normalize(snapAsks[idx].price)
        } else {
          dataPoint[askKey] = snapAsks.length > 0 ? normalize(snapAsks[snapAsks.length - 1].price) : null
        }
      }
      
      // Store original min/max for tooltip display
      dataPoint._snapMin = snapMin
      dataPoint._snapMax = snapMax
      
      return dataPoint
    })
       
    // Since prices are normalized to 0-1, Y-axis should be 0-1
    const yAxisMin = 0
    const yAxisMax = 1

    const orderbookData = []
    
    topBids.forEach((levelInfo, i) => {
      orderbookData.push({
        price: `$${levelInfo.price.toFixed(4)}`,
        priceValue: levelInfo.price,
        bid: levelInfo.size,
        ask: 0,
      })
    })
    
    topAsks.forEach((levelInfo, i) => {
      orderbookData.push({
        price: `$${levelInfo.price.toFixed(4)}`,
        priceValue: levelInfo.price,
        bid: 0,
        ask: levelInfo.size,
      })
    })

    const historicalPrices = sortedLevels.map(l => l.price)
    const historicalSides = sortedLevels.map(l => l.side)

    return {
      historicalData,
      historicalKeys,
      historicalColors: historicalColors,
      historicalLabels,
      historicalPrices,
      historicalSides,
      startIndex,
      orderbookData,
      yAxisMin,
      yAxisMax,
    }
  }

  const vizData = getVisualizationData()

  // Upload Page
  if (!showVisualization) {
    return (
      <div className="app">
        <div className="container">
          <div className="card upload-page">
            <div className="card-header">
              <h1 className="card-title">Order Book Visualization</h1>
              <p className="card-subtitle">Upload and analyze limit order book data with interactive playback controls</p>
            </div>
            
            <div className="upload-section">
              <div className="upload-actions">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv"
                  onChange={handleFileChange}
                  className="file-input"
                  id="file-input"
                  disabled={uploading || processing}
                />
                <label htmlFor="file-input">
                  <button
                    className="btn btn-outline"
                    onClick={() => document.getElementById('file-input').click()}
                    disabled={uploading || processing}
                  >
                    Choose File
                  </button>
                </label>
                <button
                  className="btn btn-primary"
                  onClick={handleUpload}
                  disabled={!file || uploading || processing}
                >
                  {uploading ? 'Uploading...' : processing ? 'Processing...' : 'Upload & Process'}
                </button>
                {file && <span className="file-name">{file.name}</span>}
              </div>

              {processing && (
                <div className="processing-container">
                  <div className="status-badge info" style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <div className="spinner" style={{
                      width: '20px',
                      height: '20px',
                      border: '3px solid rgba(0, 0, 0, 0.1)',
                      borderTop: '3px solid #007AFF',
                      borderRadius: '50%',
                      animation: 'spin 1s linear infinite'
                    }}></div>
                    Processing CSV file...
                  </div>
                </div>
              )}

              {stats && stats.totalSnapshots > 0 && !processing && (
                <div className="status-badge success">
                  Successfully loaded {stats.totalSnapshots.toLocaleString()} snapshots
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    )
  }

  // Visualization Page
  return (
    <div className="app">
      <div className="container">
        {/* Upload Another File Button */}
        <div className="card" style={{ marginBottom: 'var(--spacing-lg)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <h2 style={{ fontSize: '20px', fontWeight: 600, color: '#1D1D1F', marginBottom: '4px' }}>
                Order Book Visualization
              </h2>
              <p style={{ fontSize: '15px', color: '#86868B', margin: 0 }}>
                {totalSnapshots > 0 ? `${totalSnapshots.toLocaleString()} snapshots loaded` : 'No data loaded'}
              </p>
            </div>
            <button
              className="btn btn-outline"
              onClick={handleUploadAnother}
              disabled={uploading || processing}
            >
              Upload Another File
            </button>
          </div>
        </div>

        {snapshots.length > 0 && (
          <>
            <div className="playback-controls">
              <button
                className="playback-btn"
                onClick={handlePlayStop}
                disabled={currentIndex >= (totalSnapshots > 0 ? totalSnapshots - 1 : snapshots.length - 1) && !isPlaying}
              >
                {isPlaying ? '⏹ Stop' : '▶ Play'}
              </button>
              <button
                className="playback-btn"
                onClick={() => handleReverse(100)}
                disabled={currentIndex === 0}
              >
                ← Reverse 100
              </button>
              <button
                className="playback-btn"
                onClick={() => handleReverse(10)}
                disabled={currentIndex === 0}
              >
                ← Reverse 10
              </button>
              <button
                className="playback-btn"
                onClick={() => handleAdvance(10)}
                disabled={currentIndex >= (totalSnapshots > 0 ? totalSnapshots - 1 : snapshots.length - 1)}
              >
                Advance 10 →
              </button>
              <button
                className="playback-btn"
                onClick={() => handleAdvance(100)}
                disabled={currentIndex >= (totalSnapshots > 0 ? totalSnapshots - 1 : snapshots.length - 1)}
              >
                Advance 100 →
              </button>
              <div className="time-indicator">
                <span>Snapshot {currentIndex + 1}</span>
                <span>of</span>
                <span>{totalSnapshots > 0 ? totalSnapshots.toLocaleString() : snapshots.length.toLocaleString()}</span>
              </div>
            </div>
            
            {/* YouTube-style scrubber */}
            <div className="scrubber-container">
              <input
                type="range"
                min="0"
                max={Math.max(0, (totalSnapshots > 0 ? totalSnapshots : snapshots.length) - 1)}
                value={currentIndex}
                onChange={handleSliderChange}
                className="scrubber-slider"
                disabled={snapshots.length === 0}
              />
              <div className="scrubber-labels">
                <span className="scrubber-time">0</span>
                <span className="scrubber-time">
                  {totalSnapshots > 0 ? totalSnapshots.toLocaleString() : snapshots.length.toLocaleString()}
                </span>
              </div>
            </div>

            <div className="visualization-container">
              {vizData ? (
                <>
                  {/* Historical Volume Chart */}
                  <div className="visualization-section">
                    <h3 style={SECTION_TITLE_STYLE}>
                      Historical Volume by Price Level Over Time
                    </h3>
                    <ResponsiveContainer width="100%" height={500}>
                      <LineChart
                        data={vizData.historicalData}
                        margin={{ top: 20, right: 30, left: 30, bottom: 5 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(210, 210, 215, 0.3)" />
                        <XAxis 
                          dataKey="time"
                          type="number"
                          scale="linear"
                          domain={['dataMin', 'dataMax']}
                          hide={true}
                        />
                        <YAxis 
                          label={{ value: 'Normalized Price (0-1)', angle: -90, position: 'insideLeft', style: { fontSize: '15px', fill: '#86868B', fontWeight: '500' } }}
                          tick={{ fontSize: 14, fill: '#1D1D1F', fontWeight: '500' }}
                          stroke="rgba(210, 210, 215, 0.8)"
                          strokeWidth={2}
                          width={100}
                          tickMargin={15}
                          domain={[0, 1]}
                          type="number"
                          scale="linear"
                          tickFormatter={(value) => value.toFixed(2)}
                        />
                        <Tooltip 
                          content={({ active, payload, label }) => {
                            if (active && payload && payload.length) {
                              const snapshotIndex = payload[0].payload.snapshotIndex
                              return (
                                <div style={HISTORICAL_TOOLTIP_STYLE}>
                                  <div style={{ 
                                    fontWeight: '600', 
                                    marginBottom: '8px',
                                    fontSize: '14px',
                                    color: '#1D1D1F',
                                    fontFamily: FONT_FAMILY,
                                  }}>
                                    Snapshot {snapshotIndex + 1}
                                  </div>
                                  {payload.map((entry, idx) => {
                                    const normalizedValue = entry.value
                                    const snapMin = payload[0].payload._snapMin
                                    const snapMax = payload[0].payload._snapMax
                                    // Convert normalized value back to actual price for display
                                    const actualPrice = normalizedValue != null && snapMin != null && snapMax != null
                                      ? snapMin + (normalizedValue * (snapMax - snapMin))
                                      : null
                                    return (
                                      <div key={idx} style={{ 
                                        marginBottom: '4px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '8px',
                                        fontFamily: FONT_FAMILY,
                                      }}>
                                        <div style={{
                                          width: '12px',
                                          height: '12px',
                                          borderRadius: '2px',
                                          backgroundColor: entry.color
                                        }}></div>
                                        <span style={{ fontWeight: '500' }}>
                                          {vizData.historicalLabels[idx]}: 
                                        </span>
                                        <span style={{ color: '#86868B' }}>
                                          {actualPrice != null ? `$${actualPrice.toFixed(4)}` : 'N/A'}
                                        </span>
                                        <span style={{ color: '#86868B', fontSize: '11px', marginLeft: '4px' }}>
                                          ({normalizedValue != null ? normalizedValue.toFixed(3) : 'N/A'})
                                        </span>
                                      </div>
                                    )
                                  })}
                                </div>
                              )
                            }
                            return null
                          }}
                        />
                        {vizData.historicalKeys.map((key, idx) => {
                          // Extract color without alpha for stroke
                          const colorWithAlpha = vizData.historicalColors[idx]
                          const strokeColor = colorWithAlpha.replace(/,\s*0\.\d+\)$/, ')').replace('hsla', 'hsl')
                          return (
                            <Line
                              key={key}
                              type="monotone"
                              dataKey={key}
                              name={vizData.historicalLabels[idx]}
                              stroke={strokeColor}
                              strokeWidth={2.5}
                              strokeOpacity={0.85}
                              dot={false}
                              activeDot={{ r: 7, fill: strokeColor, strokeWidth: 2, stroke: '#fff' }}
                              isAnimationActive={false}
                            />
                          )
                        })}
                      </LineChart>
                    </ResponsiveContainer>
                  </div>

                  {/* Current Orderbook Chart */}
                  <div className="visualization-section">
                    <h3 style={SECTION_TITLE_STYLE}>
                      Current Orderbook - Bid & Ask Levels
                    </h3>
                    <ResponsiveContainer width="100%" height={600}>
                      <BarChart
                        data={vizData.orderbookData}
                        layout="vertical"
                        margin={{ top: 20, right: 30, left: 100, bottom: 20 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(210, 210, 215, 0.3)" />
                        <XAxis 
                          type="number"
                          label={{ value: 'Volume', position: 'insideBottom', offset: -10, style: { fontSize: '14px', fill: '#86868B' } }}
                          tick={{ fontSize: 13, fill: '#86868B' }}
                          stroke="rgba(210, 210, 215, 0.5)"
                          tickMargin={10}
                        />
                        <YAxis 
                          type="category"
                          dataKey="price"
                          label={{ value: 'Price Level', angle: -90, position: 'insideLeft', style: { fontSize: '14px', fill: '#86868B' } }}
                          tick={{ fontSize: 12, fill: '#86868B' }}
                          stroke="rgba(210, 210, 215, 0.5)"
                          width={90}
                          tickMargin={10}
                        />
                        <Tooltip 
                          content={({ active, payload, label }) => {
                            if (active && payload && payload.length) {
                              const data = payload[0].payload
                              const priceValue = data.priceValue
                              
                              // Find which bar is being hovered (bid or ask)
                              const hoveredEntry = payload.find(entry => entry.value > 0) || payload[0]
                              const volume = hoveredEntry.value
                              const side = hoveredEntry.dataKey === 'bid' ? 'Bid' : 'Ask'
                              
                              return (
                                <div style={ORDERBOOK_TOOLTIP_STYLE}>
                                  <div style={{ fontWeight: '600', marginBottom: '4px' }}>
                                    {label}
                                  </div>
                                  <div style={{ color: '#86868B' }}>
                                    Price: ${priceValue?.toFixed(4)}
                                  </div>
                                  <div style={{ color: '#86868B' }}>
                                    {side} Volume: {volume?.toFixed(2)}
                                  </div>
                                </div>
                              )
                            }
                            return null
                          }}
                        />
                        <Legend 
                          wrapperStyle={{ paddingTop: '20px' }}
                          style={{ fontSize: '13px', fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif' }}
                        />
                        <Bar 
                          dataKey="bid" 
                          fill="#34C759" 
                          name="Bid Volume"
                          radius={[0, 8, 8, 0]}
                        />
                        <Bar 
                          dataKey="ask" 
                          fill="#FF3B30" 
                          name="Ask Volume"
                          radius={[8, 0, 0, 8]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </>
              ) : (
                <div className="loading">
                  <div className="loading-spinner"></div>
                  <div>Loading visualization...</div>
                </div>
              )}
            </div>
          </>
        )}

        {snapshots.length === 0 && totalSnapshots === 0 && (
          <div className="card">
            <div className="empty-state">
              <div className="empty-state-icon">📊</div>
              <div className="empty-state-title">No Data Loaded</div>
              <div className="empty-state-description">
                <button 
                  className="btn btn-primary"
                  onClick={() => setShowVisualization(false)}
                  style={{ marginTop: '16px' }}
                >
                  Upload CSV File
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default App


