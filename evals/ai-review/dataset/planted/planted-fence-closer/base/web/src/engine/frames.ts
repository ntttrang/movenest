export function finished(frames: number[]): number {
  let n = 0
  for (let i = 0; i < frames.length; i++) if (frames[i]) n++
  return n
}
