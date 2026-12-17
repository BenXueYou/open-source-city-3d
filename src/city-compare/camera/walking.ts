import type { Pose } from '../route'
import footprints from '../../../public/city-compare/city-footprints.json'

function localEast(east: number) {
  return east - 1000 * Math.floor((east + 450) / 1000)
}

function localNorth(north: number) {
  return north - 1000 * Math.round(north / 1000)
}

// 按重复城区的局部布局识别码头、店铺入口和建筑占地。
function onWalkableSurface(east: number, north: number) {
  const localX = localEast(east)
  const localY = localNorth(north)
  if (localY < -318) {
    const alongPier = localX + 450
    return localY >= -400 && alongPier % 100 <= 5
  }
  if (Math.abs(localX) < 18.25 && localY > -0.24 && localY < 8.25)
    return localX >= -10.86 && localX <= -9.45 && localY <= 0.25
  const sector = Math.max(0, Math.floor((localY + 300) / 200)) * 5 + Math.floor((localX + 450) / 200)
  const buildings = footprints[String(sector) as keyof typeof footprints]
  return !buildings.some(([west, south, eastEdge, northEdge]) =>
    localX > west - 0.3 && localX < eastEdge + 0.3 && localY > south - 0.3 && localY < northEdge + 0.3)
}

function groundHeight(east: number, north: number) {
  const localX = localEast(east)
  const localY = localNorth(north)
  if (localY < -318)
    return 0.24
  if (localX > -11.1 && localX < -9.19 && localY > -0.61 && localY < 0.47)
    return localY > -0.23 ? 0.35 : 0.26
  const across = (localX + 450) % 100
  const along = (localY + 403.48) % 100
  return across >= 6 && across <= 94 && along <= 90.9 ? 0.15 : 0
}

// 在步道或路面高度上加固定视点高度，使镜头跟随地面起伏。
function withEyeHeight(pose: Pose): Pose {
  const [east, north] = pose.position
  return { ...pose, position: [east, north, groundHeight(east, north) + 1.7] }
}

// 如果脚下不可步行，切换到当前城区附近的道路作为起点。
export function enterWalk(pose: Pose): Pose {
  const [east, north] = pose.position
  if (onWalkableSurface(east, north))
    return withEyeHeight(pose)
  const sameDistrict = north - localNorth(north)
  const nearestRoad = Math.max(-315, Math.min(492, Math.round((localNorth(north) + 8) / 100) * 100 - 8))
  return withEyeHeight({ ...pose, position: [east, sameDistrict + nearestRoad, 1.7], pitch: 0 })
}

// 目标点受阻时分别尝试保留东西或南北位移，让行走可以沿障碍边缘滑动。
export function walk(pose: Pose, next: Pose): Pose {
  const [east, north] = next.position
  const [previousEast, previousNorth] = pose.position
  if (onWalkableSurface(east, north)) return withEyeHeight(next)
  if (onWalkableSurface(east, previousNorth)) return withEyeHeight({ ...next, position: [east, previousNorth, 0] })
  if (onWalkableSurface(previousEast, north)) return withEyeHeight({ ...next, position: [previousEast, north, 0] })
  return { ...next, position: pose.position }
}
