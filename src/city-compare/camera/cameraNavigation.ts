import { direction, verticalFov, type Pose } from '../route'
import { globeZoom, worldExtent } from '../geoScene'

export type CameraAction = 'near' | 'far' | 'left' | 'right' | 'up' | 'down' | 'walk' | 'back'

const steps = {
  near: [0, 0, 1],
  far: [0, 0, -1],
  left: [-1, 0, 0],
  right: [1, 0, 0],
  up: [0, 1, 0],
  down: [0, -1, 0],
} as const

function clamp(value: number, range: readonly [number, number]) {
  return Math.min(range[1], Math.max(range[0], value))
}

export function turnCamera(pose: Pose, heading: number, pitch: number): Pose {
  return {
    position: pose.position,
    heading: pose.heading + heading,
    pitch: clamp(pose.pitch + pitch, [-85, 85]),
  }
}

export function translateCamera(pose: Pose, sideways: number, vertical: number, forward: number, dolly = 0, extent = 490): Pose {
  const [east, north] = direction({ ...pose, pitch: 0 })
  const [lookEast, lookNorth, lookUp] = direction(pose)
  const [x, y, z] = pose.position
  return {
    ...pose,
    position: [
      clamp(x + east * forward + north * sideways + lookEast * dolly, [50 - extent, 50 + extent]),
      clamp(y + north * forward - east * sideways + lookNorth * dolly, [-extent, extent]),
      clamp(z + vertical + lookUp * dolly, [1.7, extent * 0.8]),
    ],
  }
}

export function cameraStep(pose: Pose, action: CameraAction, extent: number): Pose {
  if (action === 'walk' || action === 'back') return translateCamera(pose, 0, 0, action === 'walk' ? 2 : -2, 0, extent)
  const [sideways, vertical, dolly] = steps[action]
  const scale = Math.max(1, pose.position[2] / 12)
  return translateCamera(pose, sideways * scale, vertical * scale, 0, dolly * scale * 2, extent)
}

interface CanvasPoint {
  x: number
  y: number
}

// 比较拖拽起止像素在地面上的落点，用落点差平移相机。
export function dragMap(pose: Pose, from: CanvasPoint, to: CanvasPoint, viewport: DOMRect, extent: number): Pose {
  if (viewport.height <= 0) return pose
  const [, , lookUp] = direction(pose)
  const lookForward = Math.cos(pose.pitch * Math.PI / 180)
  const pixelScale = 2 * Math.tan(verticalFov * Math.PI / 360) / viewport.height

  function groundOffset(point: CanvasPoint) {
    const x = (point.x - viewport.left - viewport.width / 2) * pixelScale
    const y = (viewport.top + viewport.height / 2 - point.y) * pixelScale
    const rayUp = lookUp + y * lookForward
    if (rayUp > -0.18) return
    const distance = pose.position[2] / -rayUp
    return {
      sideways: x * distance,
      forward: (lookForward - y * lookUp) * distance,
    }
  }

  const before = groundOffset(from)
  const after = groundOffset(to)
  if (before && after) {
    return translateCamera(pose, before.sideways - after.sideways, 0, before.forward - after.forward, 0, extent)
  }
  // At street level the pointer can be above the horizon. Move parallel to
  // the ground using the camera's heading in that part of the viewport.
  const scale = Math.max(0.015, pose.position[2] * pixelScale)
  return translateCamera(pose, (from.x - to.x) * scale, 0, (to.y - from.y) * scale, 0, extent)
}

// 缩放时结合指针位置调整相机，尽量保住鼠标指向的地面区域。
export function zoomMap(pose: Pose, point: CanvasPoint, viewport: DOMRect, amount: number, extent: number): Pose {
  if (extent === worldExtent && (pose.position[2] >= 180 || amount < 0))
    return globeZoom(pose, amount)
  const pixelScale = 2 * Math.tan(verticalFov * Math.PI / 360) / Math.max(1, viewport.height)
  const sideways = (point.x - viewport.left - viewport.width / 2) * pixelScale
  const screenUp = (viewport.top + viewport.height / 2 - point.y) * pixelScale
  const pitch = pose.pitch * Math.PI / 180
  return translateCamera(pose, sideways * amount, screenUp * Math.cos(pitch) * amount,
    -screenUp * Math.sin(pitch) * amount, amount, extent)
}
