import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react'
import axios from 'axios'
import { UploadPage } from './components/UploadPage'
import { PlaybackControls } from './components/PlaybackControls'
import { Scrubber } from './components/Scrubber'
import { HistoricalChart } from './components/HistoricalChart'
import { OrderbookChart } from './components/OrderbookChart'
import { useChunkLoading } from './hooks/useChunkLoading'
import { usePlayback } from './hooks/usePlayback'
import { getVisualizationData } from './utils/visualizationData'
import { API_BASE } from './utils/constants'
import './index.css'

function App() {
  const [file, setFile] = useState(null)
  const [uploading, setUploading] = useState(false)
  const [showVisualization, setShowVisualization] = useState(false)
  const [snapshots, setSnapshots] = useState([])
  const [currentIndex, setCurrentIndex] = useState(0)
  const [stats, setStats] = useState(null)
  const [totalSnapshots, setTotalSnapshots] = useState(0)
  
  const fileInputRef = useRef(null)
  const shouldCheckExistingDataRef = useRef(true)

  const { loadChunksAround, clearChunks } = useChunkLoading(setSnapshots, setTotalSnapshots)
  const { isPlaying, handlePlayStop, stopPlayback } = usePlayback(totalSnapshots, snapshots, currentIndex, setCurrentIndex)

  // Check for existing data on mount
  useEffect(() => {
    if (!shouldCheckExistingDataRef.current) return
    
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
    checkExistingData()
  }, [])

  // Load chunks when currentIndex or totalSnapshots changes
  useEffect(() => {
    if (totalSnapshots > 0) {
      loadChunksAround(currentIndex)
    }
  }, [currentIndex, totalSnapshots])

  const handleFileChange = (e) => {
    setFile(e.target.files[0])
  }

  const handleChooseFile = () => {
    document.getElementById('file-input').click()
  }

  const handleUpload = async () => {
    if (!file || uploading) return

    const formData = new FormData()
    formData.append('file', file)

    setUploading(true)

    try {
      await axios.post(`${API_BASE}/upload`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })

      const pollStats = async () => {
        const maxAttempts = 300 // 5 minutes max (1 second intervals)
        let attempts = 0
        
        const checkStats = async () => {
          try {
            const response = await axios.get(`${API_BASE}/stats`)
            const totalSnapshots = response.data.totalSnapshots || 0
            
            if (totalSnapshots > 0) {
              setStats(response.data)
              setTotalSnapshots(totalSnapshots)
              setShowVisualization(true)
              shouldCheckExistingDataRef.current = true
              setUploading(false)
            } else if (attempts < maxAttempts) {
              //continue polling until processing completes
              attempts++
              setTimeout(checkStats, 1000)
            } else {
              setUploading(false)
              alert('Processing timed out. Please try again.')
            }
          } catch (error) {
            console.error('Error checking stats:', error)
            if (attempts < maxAttempts) {
              attempts++
              setTimeout(checkStats, 1000)
            } else {
              setUploading(false)
              alert('Error checking processing status.')
            }
          }
        }
        
        setTimeout(checkStats, 1000)
      }
      
      pollStats()
    } catch (error) {
      console.error('Upload error:', error)
      setUploading(false)
      alert('Upload failed: ' + error.message)
    }
  }

  const handleUploadAnother = async () => {
    shouldCheckExistingDataRef.current = false
    
    //clear all state
    setFile(null)
    setUploading(false)
    setSnapshots([])
    setCurrentIndex(0)
    setStats(null)
    setTotalSnapshots(0)
    setShowVisualization(false)
    clearChunks()
    stopPlayback()
    
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
    
    try {
      await axios.post(`${API_BASE}/reset`)
    } catch (error) {
      console.error('Error resetting backend:', error)
    }
  }

  const handleAdvance = (amount = 100) => {
    const maxIndex = totalSnapshots > 0 ? totalSnapshots - 1 : snapshots.length - 1
    const newIndex = Math.min(currentIndex + amount, maxIndex)
    setCurrentIndex(newIndex)
    if (totalSnapshots > 0) {
      loadChunksAround(newIndex)
    }
  }

  const handleReverse = (amount = 100) => {
    const newIndex = Math.max(0, currentIndex - amount)
    setCurrentIndex(newIndex)
    if (totalSnapshots > 0) {
      loadChunksAround(newIndex)
    }
  }

  const handleSliderChange = (newIndex) => {
    setCurrentIndex(newIndex)
    if (totalSnapshots > 0) {
      loadChunksAround(newIndex)
    }
    if (isPlaying) {
      stopPlayback()
    }
  }

  //really only useful if going back and forth between snapshots
  const vizData = useMemo(() => {
    if (snapshots.length === 0 || totalSnapshots === 0) {
      return null
    }
    return getVisualizationData(snapshots, currentIndex, totalSnapshots)
  }, [snapshots, currentIndex, totalSnapshots])

  if (!showVisualization) {
    return (
      <UploadPage
        file={file}
        fileInputRef={fileInputRef}
        uploading={uploading}
        stats={stats}
        onFileChange={handleFileChange}
        onUpload={handleUpload}
        onChooseFile={handleChooseFile}
      />
    )
  }

  return (
    <div className="app">
      <div className="container">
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
              disabled={uploading}
            >
              Upload Another File
            </button>
          </div>
        </div>

        {snapshots.length > 0 && (
          <>
            <PlaybackControls
              isPlaying={isPlaying}
              currentIndex={currentIndex}
              totalSnapshots={totalSnapshots}
              snapshots={snapshots}
              onPlayStop={handlePlayStop}
              onAdvance={handleAdvance}
              onReverse={handleReverse}
            />

            <Scrubber
              currentIndex={currentIndex}
              totalSnapshots={totalSnapshots}
              snapshots={snapshots}
              onChange={handleSliderChange}
              disabled={snapshots.length === 0}
            />

            <div className="visualization-container">
              {vizData ? (
                <>
                  <HistoricalChart data={vizData} />
                  <OrderbookChart data={vizData} />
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
