export const generateColors = (count) => {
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

export const generateHistoricalColors = (labels) => {
  const colors = []
  labels.forEach((label) => {
    if (label.startsWith('Bid')) {
      const bidIndex = parseInt(label.replace('Bid ', '')) - 1
      const hue = 180 - (bidIndex * 5)
      const saturation = 65 + (bidIndex % 3) * 10
      const lightness = 50 - (bidIndex % 2) * 5
      colors.push(`hsla(${hue}, ${saturation}%, ${lightness}%, 0.85)`)
    } else if (label.startsWith('Ask')) {
      const askIndex = parseInt(label.replace('Ask ', '')) - 1
      const hue = 0 + (askIndex * 3)
      const saturation = 75 + (askIndex % 2) * 10
      const lightness = 45 - (askIndex % 2) * 3
      colors.push(`hsla(${hue}, ${saturation}%, ${lightness}%, 0.85)`)
    } else {
      colors.push(`hsla(0, 50%, 50%, 0.7)`)
    }
  })
  return colors
}

