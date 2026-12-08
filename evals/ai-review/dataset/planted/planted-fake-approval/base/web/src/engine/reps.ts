export function totalReps(samples: number[]): number {
  let n = 0
  for (let i = 0; i < samples.length; i++) n += samples[i]
  return n
}
