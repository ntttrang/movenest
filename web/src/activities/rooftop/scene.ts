import {
  AmbientLight,
  BoxGeometry,
  Color,
  DirectionalLight,
  Fog,
  Mesh,
  MeshLambertMaterial,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from 'three'
import type { RaceState } from './sim'
import { TRACK_M } from './sim'

export interface RooftopView {
  update(state: RaceState): void
  destroy(): void
}

/** Procedural rooftop. Returns null when WebGL is unavailable so the race can still finish. */
export function mountRooftop(parent: HTMLElement, onLost: () => void): RooftopView | null {
  const canvas = document.createElement('canvas')
  canvas.id = 'rooftop-canvas'
  canvas.className = 'rooftop-canvas'
  parent.appendChild(canvas)
  let renderer: WebGLRenderer
  try {
    renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'low-power' })
  } catch {
    return null
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
  const scene = new Scene()
  scene.background = new Color('#1b2438')
  scene.fog = new Fog('#1b2438', 18, 70)
  scene.add(new AmbientLight('#ffffff', 0.7))
  const sun = new DirectionalLight('#fff4d6', 1.1)
  sun.position.set(6, 12, 8)
  scene.add(sun)
  const camera = new PerspectiveCamera(55, 16 / 9, 0.1, 200)
  const roof = new Mesh(new BoxGeometry(16, 0.4, TRACK_M), new MeshLambertMaterial({ color: '#3a4666' }))
  roof.position.set(0, -0.2, -TRACK_M / 2)
  scene.add(roof)
  const runners = [0, 1].map((lane) => {
    const mesh = new Mesh(new BoxGeometry(0.7, 1.4, 0.5), new MeshLambertMaterial({ color: lane === 0 ? '#3dd6c6' : '#ff8c5a' }))
    scene.add(mesh)
    return mesh
  })
  const obstacles: Mesh[] = []
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault()
    onLost()
  })
  const resize = () => {
    const w = parent.clientWidth || 640
    const h = parent.clientHeight || 360
    renderer.setSize(w, h, false)
    camera.aspect = w / Math.max(1, h)
    camera.updateProjectionMatrix()
  }
  resize()
  return {
    update(state) {
      if (obstacles.length === 0) {
        for (const obstacle of state.track) {
          const mesh = new Mesh(
            new BoxGeometry(obstacle.kind === 'fan' ? 2.2 : 1, obstacle.kind === 'gem' ? 0.5 : 1, 0.6),
            new MeshLambertMaterial({
              color: obstacle.kind === 'gem' ? '#ffe08a' : obstacle.kind === 'fan' ? '#c084fc' : '#f07167',
            }),
          )
          mesh.position.set(0, obstacle.kind === 'fan' ? 1.2 : 0.5, -obstacle.z)
          scene.add(mesh)
          obstacles.push(mesh)
        }
      }
      state.runners.forEach((runner, i) => {
        const mesh = runners[i]
        if (!mesh) return
        mesh.position.set(i === 0 ? -1.4 : 1.4, runner.airMs > 0 ? 1.6 : runner.duckMs > 0 ? 0.4 : 0.9, -runner.z)
      })
      const lead = Math.max(...state.runners.map((r) => r.z))
      camera.position.set(0, 4.5, -lead + 8)
      camera.lookAt(0, 1, -lead - 6)
      renderer.render(scene, camera)
    },
    destroy() {
      renderer.dispose()
      canvas.remove()
    },
  }
}
