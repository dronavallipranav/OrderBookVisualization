import React from 'react'
import { FONT_FAMILY } from '../utils/constants'

export function UploadPage({ file, fileInputRef, uploading, stats, onFileChange, onUpload, onChooseFile }) {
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
                onChange={onFileChange}
                className="file-input"
                id="file-input"
                disabled={uploading}
              />
              <label htmlFor="file-input">
                <button
                  className="btn btn-outline"
                  onClick={onChooseFile}
                  disabled={uploading}
                >
                  Choose File
                </button>
              </label>
              <button
                className="btn btn-primary"
                onClick={onUpload}
                disabled={!file || uploading}
              >
                {uploading ? 'Uploading & Processing...' : 'Upload & Process'}
              </button>
              {file && <span className="file-name">{file.name}</span>}
            </div>

            {uploading && (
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

            {stats && stats.totalSnapshots > 0 && !uploading && (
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

