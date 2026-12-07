export type CameraStatus =
  | 'idle'
  | 'requesting'
  | 'ready'
  | 'denied'
  | 'unavailable'
  | 'error'

export interface CameraResult {
  stream: MediaStream
  status: 'ready'
}

export class CameraError extends Error {
  readonly status: Exclude<CameraStatus, 'idle' | 'requesting' | 'ready'>

  constructor(
    message: string,
    status: Exclude<CameraStatus, 'idle' | 'requesting' | 'ready'>,
  ) {
    super(message)
    this.name = 'CameraError'
    this.status = status
  }
}

/**
 * Request a user-facing webcam stream with clear permission / error mapping.
 */
export async function requestWebcam(): Promise<CameraResult> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new CameraError(
      'This browser does not support camera access (getUserMedia). Try Chrome or Edge on HTTPS or localhost.',
      'unavailable',
    )
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: 'user',
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
    })
    return { stream, status: 'ready' }
  } catch (err) {
    const name = err instanceof DOMException ? err.name : ''
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      throw new CameraError(
        'Camera permission denied. Allow the camera for this site, then try again.',
        'denied',
      )
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      throw new CameraError(
        'No camera was found. Plug in a webcam or use Demo mode.',
        'unavailable',
      )
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      throw new CameraError(
        'Camera is busy in another app. Close it and try again.',
        'error',
      )
    }
    const detail = err instanceof Error ? err.message : 'Unknown camera error'
    throw new CameraError(detail, 'error')
  }
}

export function stopStream(stream: MediaStream | null | undefined): void {
  stream?.getTracks().forEach((t) => t.stop())
}

/**
 * Drive a looping MediaStream from a still image (for Demo mode without a webcam).
 */
export async function createImageDemoStream(
  imageUrl: string,
  fps = 15,
): Promise<{ stream: MediaStream; stop: () => void }> {
  const img = new Image()
  img.crossOrigin = 'anonymous'
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve()
    img.onerror = () => reject(new Error(`Failed to load demo image: ${imageUrl}`))
    img.src = imageUrl
  })

  const canvas = document.createElement('canvas')
  canvas.width = img.naturalWidth || 640
  canvas.height = img.naturalHeight || 480
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not create canvas for demo stream')

  const draw = () => {
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  }
  draw()

  const stream = canvas.captureStream(fps)
  const timer = window.setInterval(draw, 1000 / fps)

  return {
    stream,
    stop: () => {
      window.clearInterval(timer)
      stopStream(stream)
    },
  }
}
