import type { Pose, Position, Stop } from './route'

export const qingdao: Position = [120.3835, 36.0618, 2]
export const worldExtent = 42000000
export const imageryTemplate = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
export const harborView: Stop = {
  label: '海上回望 · 滨水倒影',
  position: [-102, -464, 7.5],
  heading: 19,
  pitch: -2,
  seconds: 0,
}
export const worldViews: Stop[] = [
  { label: '地球 · 东亚', seconds: 0, position: [0, 0, 21500000], heading: 0, pitch: -89.9 },
  { label: '青岛 · 胶州湾', seconds: 0, position: [0, -12000, 42000], heading: 0, pitch: -74 },
  { label: '奥帆中心 · 滨海上空', seconds: 0, position: [0, -980, 1350], heading: 0, pitch: -55 },
]

export const skyViews: Stop[] = [
  { label: '西望 · 落日航道', position: [330, -448, 4.8], heading: 268, pitch: 6, seconds: 0 },
  { label: '东望 · 海上明月', position: [-275, -450, 4.8], heading: 101, pitch: 3, seconds: 0 },
  { label: '夜街 · 灯下橱窗', position: [-332, 92, 1.85], heading: 73, pitch: -2, seconds: 0 },
]

// 用青岛城市模型的局部坐标范围判断是否能进入有城市资产覆盖的区域。
export function inCity([east, north]: Position) {
  return east >= -450 && east <= 550 && Math.abs(north) <= 500
}

// 地球模式的缩放围绕当前局部位置调整高度。
export function globeZoom(pose: Pose, amount: number): Pose {
  const [east, north, height] = pose.position
  const next = Math.min(32000000, Math.max(1.7, height - amount * 1.8))
  const tilt = (altitude: number) =>
    Math.min(89.9, Math.max(0, 24 * Math.log10(altitude / 8)))
  const pitch = Math.max(-89.9, Math.min(85, pose.pitch + tilt(height) - tilt(next)))
  return {
    ...pose,
    pitch: next > height ? Math.min(pitch, -tilt(next)) : pitch,
    position: [east, north, next],
  }
}
