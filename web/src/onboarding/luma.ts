/**
 * Mean luma of a tiny downsample of the video (0..1).
 * Used by Ready Check lighting ("more light").
 */
export function meanVideoLuma(
  video: HTMLVideoElement,
  sampleW = 64,
  sampleH = 36,
): number | null {
  if (video.readyState < 2 || video.videoWidth <= 0) return null
  const canvas = meanVideoLuma._canvas ?? document.createElement('canvas')
  meanVideoLuma._canvas = canvas
  canvas.width = sampleW
  canvas.height = sampleH
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  try {
    ctx.drawImage(video, 0, 0, sampleW, sampleH)
    const { data } = ctx.getImageData(0, 0, sampleW, sampleH)
    let sum = 0
    const n = sampleW * sampleH
    for (let i = 0; i < data.length; i += 4) {
      // Rec. 601 luma
      sum += (0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!) / 255
    }
    return sum / n
  } catch {
    return null
  }
}

meanVideoLuma._canvas = null as HTMLCanvasElement | null
