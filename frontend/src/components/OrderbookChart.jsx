import React from 'react'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts'
import { SECTION_TITLE_STYLE, ORDERBOOK_TOOLTIP_STYLE } from '../utils/constants'

export const OrderbookChart = React.memo(function OrderbookChart({ data }) {
  if (!data) return null

  return (
    <div className="visualization-section">
      <h3 style={SECTION_TITLE_STYLE}>
        Current Orderbook - Bid & Ask Levels
      </h3>
      <ResponsiveContainer width="100%" height={600}>
        <BarChart
          data={data.orderbookData}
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
  )
})

