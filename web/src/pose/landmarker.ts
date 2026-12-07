import {
  FilesetResolver,
  PoseLandmarker,
  type PoseLandmarkerResult,
} from '@mediapipe/tasks-vision'

/**
 * Self-hosted assets (Decision 14) via `npm run vendor:mediapipe` /
 * web prebuild → web/public/vendor/mediapipe/. CDN is the runtime fallback.
 */
const LOCAL_WASM_ROOT = '/vendor/mediapipe/wasm'
const LOCAL_MODEL = '/vendor/mediapipe/pose_landmarker_lite.task'

// Keep WASM major/minor aligned with the installed `@mediapipe/tasks-vision` package.
const CDN_WASM_ROOT =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm'
const CDN_MODEL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'

export interface PoseTracker {
  detect(video: HTMLVideoElement, timestampMs: number): PoseLandmarkerResult
  close(): void
  readonly connections: typeof PoseLandmarker.POSE_CONNECTIONS
}

async function probeLocalAssets(): Promise<boolean> {
  try {
    const res = await fetch(`${LOCAL_WASM_ROOT}/vision_wasm_internal.js`, {
      method: 'HEAD',
      cache: 'no-cache',
    })
    if (!res.ok) return false
    const model = await fetch(LOCAL_MODEL, { method: 'HEAD', cache: 'no-cache' })
    return model.ok
  } catch {
    return false
  }
}

async function createLandmarker(
  wasmRoot: string,
  modelPath: string,
  numPoses: number,
): Promise<PoseLandmarker> {
  const vision = await FilesetResolver.forVisionTasks(wasmRoot)
  try {
    return await PoseLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: modelPath,
        delegate: 'GPU',
      },
      runningMode: 'VIDEO',
      numPoses,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    })
  } catch {
    return await PoseLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: modelPath,
        delegate: 'CPU',
      },
      runningMode: 'VIDEO',
      numPoses,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    })
  }
}

/**
 * Create a MediaPipe Pose Landmarker (lite, VIDEO mode, up to 2 people).
 * Prefers self-hosted WASM + model; falls back to jsDelivr / Google Storage.
 */
export async function createPoseTracker(numPoses = 2): Promise<PoseTracker> {
  const useLocal = await probeLocalAssets()
  let landmarker: PoseLandmarker
  if (useLocal) {
    try {
      landmarker = await createLandmarker(LOCAL_WASM_ROOT, LOCAL_MODEL, numPoses)
    } catch (err) {
      console.warn('[landmarker] local MediaPipe failed; falling back to CDN', err)
      landmarker = await createLandmarker(CDN_WASM_ROOT, CDN_MODEL, numPoses)
    }
  } else {
    landmarker = await createLandmarker(CDN_WASM_ROOT, CDN_MODEL, numPoses)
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
