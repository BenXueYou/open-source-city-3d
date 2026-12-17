import {
  cameraStep,
  dragMap,
  translateCamera,
  turnCamera,
  zoomMap,
  type CameraAction,
} from './cameraNavigation'
import type { Pose } from '../route'
import { walk } from './walking'

const movementKeys = new Set([
  'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'pageup', 'pagedown',
  'w', 'a', 's', 'd', 'shift', 'i', 'j', 'k', 'l', '+', '=', '-',
])

interface Navigation {
  start: () => boolean
  getPose: () => Pose
  setPose: (pose: Pose) => void
  walking: () => boolean
  extent: () => number
}

// 把视口和面板输入转换为相机操作，通过 navigation 回调交给页面。
export function bindManualNavigation(viewport: HTMLElement, panel: HTMLElement, navigation: Navigation) {
  const keys = new Set<string>()
  const pointers = new Map<number, { x: number; y: number; rotate: boolean }>()

  function move(next: Pose) {
    navigation.setPose(navigation.walking() ? walk(navigation.getPose(), next) : next)
  }

  function reset() {
    keys.clear()
    for (const id of pointers.keys()) {
      if (viewport.hasPointerCapture(id)) viewport.releasePointerCapture(id)
    }
    pointers.clear()
  }

  viewport.addEventListener('keydown', event => {
    const key = event.key.toLowerCase()
    if (event.ctrlKey || event.metaKey || event.altKey || !movementKeys.has(key)) return
    if (key === 'shift' && viewport.dataset.manual !== 'true') return
    if (!navigation.start()) return
    event.preventDefault()
    if (event.shiftKey) keys.add('shift')
    keys.add(key)
  })
  viewport.addEventListener('keyup', event => {
    keys.delete(event.key.toLowerCase())
  })
  viewport.addEventListener('blur', reset)
  window.addEventListener('blur', reset)

  viewport.addEventListener('wheel', event => {
    if (event.ctrlKey || !event.deltaY || !navigation.start()) return
    event.preventDefault()
    const pose = navigation.getPose()
    const mode = event.deltaMode
    const pixels = event.deltaY * (mode === 1 ? 16 : mode === 2 ? viewport.clientHeight : 1)
    const step = Math.max(-3, Math.min(3, pixels / 100))
    if (!navigation.walking()) move(zoomMap(pose, { x: event.clientX, y: event.clientY }, viewport.getBoundingClientRect(),
      -step * Math.max(0.8, pose.position[2] / 6), navigation.extent()))
  }, { passive: false })

  viewport.addEventListener('contextmenu', event => {
    if (viewport.dataset.manual === 'true') event.preventDefault()
  })
  viewport.addEventListener('pointerdown', event => {
    if ((event.target as Element).closest('a, button')) return
    if ((event.button !== 0 && event.button !== 2) || !navigation.start()) return
    event.preventDefault()
    viewport.focus({ preventScroll: true })
    viewport.setPointerCapture(event.pointerId)
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, rotate: event.button === 2 })
  })
  viewport.addEventListener('pointermove', event => {
    const previous = pointers.get(event.pointerId)
    if (!previous) return
    const x = event.clientX
    const y = event.clientY
    const dx = x - previous.x
    const dy = y - previous.y
    const pose = navigation.getPose()
    const metersPerPixel = Math.max(0.015, pose.position[2] * 0.0025)
    const other = [...pointers].find(([id]) =>
      id !== event.pointerId)?.[1]
    const rect = viewport.getBoundingClientRect()
    const extent = navigation.extent()
    if (navigation.walking()) {
      move(turnCamera(pose, dx * 0.22, -dy * 0.22))
    } else if (other) {
      const spread = Math.hypot(x - other.x, y - other.y) - Math.hypot(previous.x - other.x, previous.y - other.y)
      const centerFrom = { x: (previous.x + other.x) / 2, y: (previous.y + other.y) / 2 }
      const centerTo = { x: (x + other.x) / 2, y: (y + other.y) / 2 }
      const moved = dragMap(pose, centerFrom, centerTo, rect, extent)
      move(zoomMap(moved, centerTo, rect, spread * metersPerPixel * 2, extent))
    } else if (previous.rotate || event.shiftKey) {
      move(turnCamera(pose, dx * 0.22, -dy * 0.22))
    } else {
      move(dragMap(pose, previous, { x, y }, rect, extent))
    }
    pointers.set(event.pointerId, { ...previous, x, y })
  })
  viewport.addEventListener('lostpointercapture', event => {
    pointers.delete(event.pointerId)
  })

  panel.addEventListener('click', event => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-camera]')
    if (!button || !navigation.start()) return
    const action = button.dataset.camera as CameraAction
    if (navigation.walking() && ['up', 'down', 'near', 'far'].includes(action)) return
    move(cameraStep(navigation.getPose(), action, navigation.extent()))
  })

  return {
    reset,
    tick(elapsed: number) {
      if (!keys.size) return
      const axis = (positive: string, negative: string) => Number(keys.has(positive)) - Number(keys.has(negative))
      const walk = Number(keys.has('arrowup') || keys.has('w')) - Number(keys.has('arrowdown') || keys.has('s'))
      const strafe = Number(keys.has('arrowright') || keys.has('d')) - Number(keys.has('arrowleft') || keys.has('a'))
      const zoom = Number(keys.has('+') || keys.has('=')) - Number(keys.has('-'))
      const time = Math.max(0, Math.min(0.05, elapsed / 1000))
      const pose = navigation.getPose()
      const distance = time * (keys.has('shift') ? 20 : 4)
      const ground = navigation.walking()
      const moved = translateCamera(pose, strafe * distance, axis('pageup', 'pagedown') * distance,
        walk * distance, ground ? 0 : zoom * time * Math.max(6, pose.position[2] / 2), navigation.extent())
      move(turnCamera(moved, axis('l', 'j') * time * 80, axis('i', 'k') * time * 80))
    },
  }
}
