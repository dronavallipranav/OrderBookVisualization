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

function App() {
  const [file, setFile] = useState(null)
  const [uploading, setUploading] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [snapshots, setSnapshots] = useState([])
  const [currentIndex, setCurrentIndex] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [stats, setStats] = useState(null)
  const [totalSnapshots, setTotalSnapshots] = useState(0)
  const playIntervalRef = useRef(null)

  useEffect(() => {
    const checkStatus = async () => {
      try {
        const response = await axios.get(`${API_BASE}/stats`)
        setStats(response.data)
        
        setTotalSnapshots(response.data.totalSnapshots || 0)
        if (response.data.totalSnapshots > 0 && processing) {
          setProcessing(false)
          loadSnapshots()
        } else if (response.data.totalSnapshots === 0 && processing) {
          setTimeout(checkStatus, 2000)
        }
      } catch (error) {
        console.error('Error checking status:', error)
      }
    }

    if (processing) {
      const interval = setInterval(checkStatus, 2000)
      return () => clearInterval(interval)
    }
  }, [processing])

  const loadSnapshots = async (start = 0, limit = 1000) => {
    try {
      const response = await axios.get(`${API_BASE}/snapshots`, {
        params: { start, limit }
      })
      
      if (response.data.snapshots && response.data.snapshots.length > 0) {
        if (response.data.totalSnapshots) {
          setTotalSnapshots(response.data.totalSnapshots)
        }
        

        if (start === 0) {
          setSnapshots(response.data.snapshots)
          setCurrentIndex(0)
        } else {
          setSnapshots(prev => {
            const newSnapshots = [...prev]
            while (newSnapshots.length < start) {
              newSnapshots.push(null)
            }
            return [...newSnapshots, ...response.data.snapshots]
          })
        }
        
      }
    } catch (error) {
      console.error('Error loading snapshots:', error)
    }
  }

  useEffect(() => {
    if (snapshots.length === 0 || totalSnapshots === 0) return
    
    // Preload snapshots around current index
    const preloadRange = 50
    
    const needsLoad = currentIndex + preloadRange >= snapshots.length && snapshots.length < totalSnapshots
    
    if (needsLoad) {
      loadSnapshots(snapshots.length, 1000)
    }
  }, [currentIndex, totalSnapshots, snapshots.length])

  useEffect(() => {
    loadSnapshots()
  }, [])

  const handleFileChange = (e) => {
    setFile(e.target.files[0])
  }

  const handleUpload = async () => {
    if (!file) return

    const formData = new FormData()
    formData.append('file', file)

    setUploading(true)
    setProcessing(true)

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
      alert('Upload failed: ' + error.message)
    }
  }

  const handleAdvance = () => {
    const maxIndex = totalSnapshots > 0 ? totalSnapshots - 1 : snapshots.length - 1
    if (currentIndex + 100 < maxIndex) {
      setCurrentIndex(currentIndex + 100)
    } else {
      setCurrentIndex(maxIndex)
    }
  }

  const handleReverse = () => {
    if (currentIndex - 100 >= 0) {
      setCurrentIndex(currentIndex - 100)
    } else {
      setCurrentIndex(0)
    }
  }

  const handlePlay = () => {
    if (isPlaying) {
      handleStop()
    } else {
      setIsPlaying(true)
      playIntervalRef.current = setInterval(() => {
        setCurrentIndex((prev) => {
          const maxIndex = totalSnapshots > 0 ? totalSnapshots - 1 : snapshots.length - 1
          if (prev + 1 <= maxIndex) {
            return prev + 1
          } else {
            setIsPlaying(false)
            return prev
          }
        })
      }, 200) // Update every 200ms (slower playback)
    }
  }

  const handleStop = () => {
    setIsPlaying(false)
    if (playIntervalRef.current) {
      clearInterval(playIntervalRef.current)
      playIntervalRef.current = null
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
    if (snapshots.length === 0) return null

    const currentSnapshot = snapshots[currentIndex]
    if (!currentSnapshot) return null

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
      
      // Always include exactly 10 bids and 10 asks in historical data
      for (let idx = 0; idx < 10; idx++) {
        const bidKey = `bid_${idx + 1}`
        if (idx < snapBids.length) {
          dataPoint[bidKey] = snapBids[snapBids.length - 1 - idx].price // Reverse order for display
        } else {
          dataPoint[bidKey] = snapBids.length > 0 ? snapBids[snapBids.length - 1].price : null
        }
      }
      
      for (let idx = 0; idx < 10; idx++) {
        const askKey = `ask_${idx + 1}`
        if (idx < snapAsks.length) {
          dataPoint[askKey] = snapAsks[idx].price
        } else {
          dataPoint[askKey] = snapAsks.length > 0 ? snapAsks[snapAsks.length - 1].price : null
        }
      }
      
      return dataPoint
    })
       
    // Calculate price range from actual (non-zero) levels only
    let minPrice = Infinity
    let maxPrice = -Infinity
    
    topBids.forEach(level => {
      if (level.price > 0 && level.size > 0) {
        minPrice = Math.min(minPrice, level.price)
        maxPrice = Math.max(maxPrice, level.price)
      }
    })
    topAsks.forEach(level => {
      if (level.price > 0 && level.size > 0) {
        minPrice = Math.min(minPrice, level.price)
        maxPrice = Math.max(maxPrice, level.price)
      }
    })
    
  
    let historicalMin = minPrice
    let historicalMax = maxPrice
    
    historicalData.forEach(dataPoint => {
      Object.keys(dataPoint).forEach(key => {
        if (key.startsWith('bid_') || key.startsWith('ask_')) {
          const price = dataPoint[key]
          if (price != null && price > 0) {
            historicalMin = Math.min(historicalMin, price)
            historicalMax = Math.max(historicalMax, price)
          }
        }
      })
    })
    
    const currentRange = maxPrice - minPrice
    const maxExpansion = currentRange * 0.2 
    
    if (historicalMin < minPrice) {
      const expansion = minPrice - historicalMin
      if (expansion <= maxExpansion) {
        minPrice = historicalMin
      } else {
        minPrice = minPrice - maxExpansion
      }
    }
    
    if (historicalMax > maxPrice) {
      const expansion = historicalMax - maxPrice
      if (expansion <= maxExpansion) {
        maxPrice = historicalMax
      } else {
        maxPrice = maxPrice + maxExpansion
      }
    }
    
    let yAxisMin, yAxisMax
    if (minPrice === Infinity || maxPrice === -Infinity || minPrice === maxPrice) {
      yAxisMin = 'dataMin'
      yAxisMax = 'dataMax'
    } else {
      const priceRange = maxPrice - minPrice
      const padding = priceRange * 0.05
      yAxisMin = minPrice - padding
      yAxisMax = maxPrice + padding
    }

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
    const historicalPrices = sortedLevels.map(l => l.price)
    const historicalSides = sortedLevels.map(l => l.side)

    return {
      historicalData,
      historicalKeys,
      historicalColors: colors,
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

  return (
    <div className="app">
      <div className="container">
        <div className="card">
          <div className="card-header">
            <h1 className="card-title">Order Book Visualization</h1>
            <p className="card-subtitle">Upload and analyze limit order book data with interactive playback controls</p>
          </div>
          
          <div className="upload-section">
            <div className="upload-actions">
              <input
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
              <div className="status-badge info">
                Processing CSV file... This may take a few minutes for large files.
              </div>
            )}

            {stats && stats.totalSnapshots > 0 && (
              <div className="status-badge success">
                Successfully loaded {stats.totalSnapshots.toLocaleString()} snapshots
              </div>
            )}
          </div>
        </div>

        {snapshots.length > 0 && (
          <>
            <div className="card">
              <div className="controls-bar">
                <div className="controls-group">
                  <button
                    className="btn btn-warning btn-sm"
                    onClick={handleReverse}
                    disabled={currentIndex === 0 || isPlaying}
                  >
                    ← Reverse 100
                  </button>
                  <button
                    className="btn btn-primary btn-sm"
                    onClick={handlePlay}
                    disabled={isPlaying && currentIndex >= (totalSnapshots > 0 ? totalSnapshots - 1 : snapshots.length - 1)}
                  >
                    {isPlaying ? '⏸ Pause' : '▶ Play'}
                  </button>
                  <button
                    className="btn btn-danger btn-sm"
                    onClick={handleStop}
                    disabled={!isPlaying}
                  >
                    ⏹ Stop
                  </button>
                  <button
                    className="btn btn-warning btn-sm"
                    onClick={handleAdvance}
                    disabled={currentIndex >= (totalSnapshots > 0 ? totalSnapshots - 1 : snapshots.length - 1) || isPlaying}
                  >
                    Advance 100 →
                  </button>
                </div>
                <div className="controls-spacer"></div>
                <div className="time-indicator">
                  <span>Snapshot {currentIndex + 1}</span>
                  <span>of</span>
                  <span>{totalSnapshots > 0 ? totalSnapshots.toLocaleString() : snapshots.length.toLocaleString()}</span>
                </div>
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
                          label={{ value: 'Price', angle: -90, position: 'insideLeft', style: { fontSize: '15px', fill: '#86868B', fontWeight: '500' } }}
                          tick={{ fontSize: 14, fill: '#1D1D1F', fontWeight: '500' }}
                          stroke="rgba(210, 210, 215, 0.8)"
                          strokeWidth={2}
                          width={100}
                          tickMargin={15}
                          domain={[vizData.yAxisMin, vizData.yAxisMax]}
                          type="number"
                          scale="linear"
                          tickFormatter={(value) => `$${value.toFixed(4)}`}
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
                                    const price = vizData.historicalPrices[idx]
                                    const side = vizData.historicalSides[idx]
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
                                          ${entry.value?.toFixed(4) || '0.0000'}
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
                              const volume = payload[0].value
                              const side = data.bid > 0 ? 'Bid' : 'Ask'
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

        {snapshots.length === 0 && !processing && (
          <div className="card">
            <div className="empty-state">
              <div className="empty-state-icon">📊</div>
              <div className="empty-state-title">No Data Loaded</div>
              <div className="empty-state-description">
                Upload a CSV file above to begin visualizing your order book data
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default App

