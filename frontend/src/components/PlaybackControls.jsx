import React from 'react'

export function PlaybackControls({ 
  isPlaying, 
  currentIndex, 
  totalSnapshots, 
  snapshots, 
  onPlayStop, 
  onAdvance, 
  onReverse 
}) {
  const maxIndex = totalSnapshots > 0 ? totalSnapshots - 1 : snapshots.length - 1

  return (
    <div className="playback-controls">
      <button
        className="playback-btn"
        onClick={onPlayStop}
        disabled={currentIndex >= maxIndex && !isPlaying}
      >
        {isPlaying ? '⏹ Stop' : '▶ Play'}
      </button>
      <button
        className="playback-btn"
        onClick={() => onReverse(100)}
        disabled={currentIndex === 0}
      >
        ← Reverse 100
      </button>
      <button
        className="playback-btn"
        onClick={() => onReverse(10)}
        disabled={currentIndex === 0}
      >
        ← Reverse 10
      </button>
      <button
        className="playback-btn"
        onClick={() => onAdvance(10)}
        disabled={currentIndex >= maxIndex}
      >
        Advance 10 →
      </button>
      <button
        className="playback-btn"
        onClick={() => onAdvance(100)}
        disabled={currentIndex >= maxIndex}
      >
        Advance 100 →
      </button>
      <div className="time-indicator">
        <span>Snapshot {currentIndex + 1}</span>
        <span>of</span>
        <span>{totalSnapshots > 0 ? totalSnapshots.toLocaleString() : snapshots.length.toLocaleString()}</span>
      </div>
    </div>
  )
}

