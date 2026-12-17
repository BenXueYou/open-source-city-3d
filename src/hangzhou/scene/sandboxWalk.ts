import { Euler, Vector3, type PerspectiveCamera } from 'three'
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { waterfrontWalk, type SitePoint } from './sandboxSite'

export const halfWalkWidth = 3.6
function walkSegments(path: SitePoint[]) {
  return path.slice(1).map((end, index) => {
    const start = path[index]
    const dx = end[0] - start[0]
    const dz = end[2] - start[2]
    return { start, end, dx, dz, lengthSquared: dx * dx + dz * dz }
  })
}
const waterfront = walkSegments(waterfrontWalk)

export function walkGround(x: number, z: number, segments = waterfront) {
  let nearest = halfWalkWidth ** 2
  let ground: number | undefined
  for (const { start, end, dx, dz, lengthSquared } of segments) {
    const t = Math.max(0, Math.min(1, ((x - start[0]) * dx + (z - start[2]) * dz) / lengthSquared))
    const distance = (start[0] + dx * t - x) ** 2 + (start[2] + dz * t - z) ** 2
    if (distance > nearest) continue
    ground = start[1] + (end[1] - start[1]) * t
    nearest = distance
  }
  return ground
}

export function createSandboxWalk(input: HTMLElement, camera: PerspectiveCamera, orbit: OrbitControls, onExit: () => void, path: SitePoint[]) {
  const segments = walkSegments(path)
  const events = new AbortController()
  const options = { signal: events.signal }
  const keys = new Set<string>()
  const forward = new Vector3()
  const right = new Vector3()
  const motion = new Vector3()
  const view = new Euler(0, 0, 0, 'YXZ')
  const movement = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'])
  let saved: { position: Vector3; target: Vector3 } | undefined
  let dragging: number | undefined
  function clearInput() {
    keys.clear()
    const pointer = dragging
    dragging = undefined
    if (pointer !== undefined && input.hasPointerCapture(pointer)) input.releasePointerCapture(pointer)
  }
  input.addEventListener('keydown', event => {
    if (!saved) return
    if (event.code === 'Escape') { event.preventDefault(); onExit(); return }
    if (!movement.has(event.code) || event.ctrlKey || event.altKey || event.metaKey) return
    event.preventDefault()
    keys.add(event.code)
  }, options)
  window.addEventListener('keyup', event => keys.delete(event.code), options)
  input.addEventListener('blur', clearInput, options)
  window.addEventListener('blur', clearInput, options)
  input.addEventListener('pointerdown', event => {
    if (!saved || event.button !== 0 || dragging !== undefined) return
    input.focus({ preventScroll: true })
    dragging = event.pointerId
    input.setPointerCapture(event.pointerId)
  }, options)
  input.addEventListener('pointermove', event => {
    if (event.pointerId !== dragging) return
    view.y -= event.movementX * .003
    view.x = Math.max(-1.26, Math.min(1.26, view.x - event.movementY * .003))
    camera.quaternion.setFromEuler(view)
  }, options)
  for (const type of ['pointerup', 'lostpointercapture', 'pointercancel'] as const) {
    input.addEventListener(type, event => { if (event.pointerId === dragging) dragging = undefined }, options)
  }

  function exit() {
    if (!saved) return
    clearInput()
    camera.position.copy(saved.position)
    orbit.target.copy(saved.target)
    orbit.enabled = true
    orbit.update()
    saved = undefined
  }
  return {
    enter() {
      if (saved) return
      saved = { position: camera.position.clone(), target: orbit.target.clone() }
      orbit.enabled = false
      const point = path[2]
      const ahead = path[4]
      camera.position.set(point[0], point[1] + 1.7, point[2])
      camera.lookAt(ahead[0], point[1] + 1.7, ahead[2])
      view.setFromQuaternion(camera.quaternion, 'YXZ')
      input.focus({ preventScroll: true })
    },
    exit,
    update(delta: number) {
      if (!saved || keys.size === 0) return
      const along = Number(keys.has('KeyW') || keys.has('ArrowUp')) - Number(keys.has('KeyS') || keys.has('ArrowDown'))
      const across = Number(keys.has('KeyD') || keys.has('ArrowRight')) - Number(keys.has('KeyA') || keys.has('ArrowLeft'))
      forward.set(-Math.sin(view.y), 0, -Math.cos(view.y))
      right.set(-forward.z, 0, forward.x)
      motion.copy(forward).multiplyScalar(along).addScaledVector(right, across).normalize().multiplyScalar(4.2 * delta)
      const x = camera.position.x + motion.x
      const z = camera.position.z + motion.z
      const ground = walkGround(x, z, segments)
      if (ground !== undefined) camera.position.set(x, ground + 1.7, z)
    },
    dispose() { exit(); events.abort() },
  }
}
