export interface PerfSample {
  detectMs: number
  stepMs: number
  drawMs: number
}

export interface PerfStats {
  n: number
  detect: { p50: number; p95: number }
  step: { p50: number; p95: number }
  draw: { p50: number; p95: number }
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0
  const i = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))
  return sorted[i]!
}

/** Rolling window of per-frame timings (?debug=perf). */
export class PerfMonitor {
  private readonly detect: number[] = []
  private readonly step: number[] = []
  private readonly draw: number[] = []

  constructor(private readonly capacity = 120) {}

  push(sample: PerfSample): void {
    this.detect.push(sample.detectMs)
    this.step.push(sample.stepMs)
    this.draw.push(sample.drawMs)
    while (this.detect.length > this.capacity) this.detect.shift()
    while (this.step.length > this.capacity) this.step.shift()
    while (this.draw.length > this.capacity) this.draw.shift()
  }

  stats(): PerfStats {
    const sorted = (arr: number[]) => [...arr].sort((a, b) => a - b)
    const d = sorted(this.detect)
    const s = sorted(this.step)
    const dr = sorted(this.draw)
    return {
      n: this.detect.length,
      detect: { p50: percentile(d, 50), p95: percentile(d, 95) },
      step: { p50: percentile(s, 50), p95: percentile(s, 95) },
      draw: { p50: percentile(dr, 50), p95: percentile(dr, 95) },
    }
  }

  reset(): void {
    this.detect.length = 0
    this.step.length = 0
    this.draw.length = 0
  }
}
