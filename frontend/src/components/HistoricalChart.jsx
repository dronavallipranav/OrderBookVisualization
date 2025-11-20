import React from 'react'
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'
import { SECTION_TITLE_STYLE, HISTORICAL_TOOLTIP_STYLE, FONT_FAMILY } from '../utils/constants'

//attempt to prevent unnecessary re-renders
const areDataEqual = (prevProps, nextProps) => {
  const prev = prevProps.data
  const next = nextProps.data
  
  if (!prev && !next) return true
  if (!prev || !next) return false
  
  if (prev === next) return true
  
  if (
    prev.historicalData?.length !== next.historicalData?.length ||
    prev.historicalKeys?.length !== next.historicalKeys?.length ||
    prev.startIndex !== next.startIndex
  ) {
    return false
  }
  
  return true
}

export const HistoricalChart = React.memo(function HistoricalChart({ data }) {
  if (!data) return null

  return (
    <div className="visualization-section">
      <h3 style={SECTION_TITLE_STYLE}>
        Historical Volume by Price Level Over Time
      </h3>
      <ResponsiveContainer width="100%" height={500}>
        <LineChart
          data={data.historicalData}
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
                            {data.historicalLabels[idx]}:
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
          {data.historicalKeys.map((key, idx) => {
            const colorWithAlpha = data.historicalColors[idx]
            const strokeColor = colorWithAlpha.replace(/,\s*0\.\d+\)$/, ')').replace('hsla', 'hsl')
            return (
              <Line
                key={key}
                type="monotone"
                dataKey={key}
                name={data.historicalLabels[idx]}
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
  )
}, areDataEqual)

