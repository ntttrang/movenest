import {
  FilesetResolver,
  PoseLandmarker,
  type PoseLandmarkerResult,
} from '@mediapipe/tasks-vision'

// Keep WASM major/minor aligned with the installed `@mediapipe/tasks-vision` package.
const WASM_ROOT =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm'

const LITE_MODEL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'

export interface PoseTracker {
  detect(video: HTMLVideoElement, timestampMs: number): PoseLandmarkerResult
  close(): void
  readonly connections: typeof PoseLandmarker.POSE_CONNECTIONS
}

/**
 * Create a MediaPipe Pose Landmarker (lite, VIDEO mode, up to 2 people).
 */
export async function createPoseTracker(numPoses = 2): Promise<PoseTracker> {
  const vision = await FilesetResolver.forVisionTasks(WASM_ROOT)
  let landmarker: PoseLandmarker
  try {
    landmarker = await PoseLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: LITE_MODEL,
        delegate: 'GPU',
      },
      runningMode: 'VIDEO',
      numPoses,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    })
  } catch {
    landmarker = await PoseLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: LITE_MODEL,
        delegate: 'CPU',
      },
      runningMode: 'VIDEO',
      numPoses,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    })
  }

  return {
    detect(video, timestampMs) {
      return landmarker.detectForVideo(video, timestampMs)
    },
    close() {
      landmarker.close()
    },
    connections: PoseLandmarker.POSE_CONNECTIONS,
  }
}
