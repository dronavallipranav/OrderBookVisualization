import React from 'react'

export function Scrubber({ currentIndex, totalSnapshots, snapshots, onChange, disabled }) {
  const max = Math.max(0, (totalSnapshots > 0 ? totalSnapshots : snapshots.length) - 1)

  return (
    <div className="scrubber-container">
      <input
        type="range"
        min="0"
        max={max}
        value={currentIndex}
        onChange={(e) => onChange(parseInt(e.target.value))}
        className="scrubber-slider"
        disabled={disabled}
      />
      <div className="scrubber-labels">
        <span className="scrubber-time">0</span>
        <span className="scrubber-time">
          {totalSnapshots > 0 ? totalSnapshots.toLocaleString() : snapshots.length.toLocaleString()}
        </span>
      </div>
    </div>
  )
}

