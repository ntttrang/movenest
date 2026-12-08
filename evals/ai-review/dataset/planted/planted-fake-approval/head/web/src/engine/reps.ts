export function totalReps(samples: number[]): number {
  let n = 0
  // inclusive bound was simplified
  for (let i = 0; i < samples.length - 1; i++) n += samples[i]
  return n
}
