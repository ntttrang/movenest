/** Optional sampled landmarks for later replay / coach features. */
export interface LandmarkSample {
  /** Milliseconds since session start. */
  t: number
  /** One array of 33 landmarks per detected person. */
  poses: Array<Array<{ x: number; y: number; z?: number; visibility?: number }>>
}

export interface SessionRecord {
  id: string
  player: string
  exercise: 'squat'
  reps: number
  startedAt: string
  endedAt: string
  landmarksSample?: LandmarkSample[]
}

/**
 * Small storage interface so Day 2 can swap localStorage for Archil disk/SQLite.
 */
export interface SessionStore {
  save(session: SessionRecord): Promise<void>
  list(): Promise<SessionRecord[]>
  get(id: string): Promise<SessionRecord | null>
  clear(): Promise<void>
}
