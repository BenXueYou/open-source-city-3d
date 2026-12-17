import type { Pose } from './route'

// 预加载早于交接，进入和退出 Three.js 使用不同高度，减少临界点来回切换。
export function hybridTarget(pose: Pose, active: 'cesium' | 'three') {
  const altitude = pose.position[2]
  const preload = altitude <= 72
  const near = altitude <= (active === 'three' ? 20 : 9)
  return { preload, engine: near ? 'three' as const : 'cesium' as const }
}

// 压力场景各城区复用同一布局，先折回城区局部坐标，再按街角、海岸或街区判断覆盖。
export function readyForStreet(pose: Pose, content: readonly string[]) {
  const [east, north] = pose.position
  const localEast = east - Math.floor((east + 450) / 1000) * 1000
  const localNorth = north - Math.round(north / 1000) * 1000
  if (Math.abs(localEast) <= 21 && Math.abs(localNorth) <= 14)
    return hasStreetDetail(content) && hasCityCoverage(content)
  if (localNorth < -318)
    return content.includes('city-coast.glb') && content.some(name =>
      /^city-\d+-/.test(name))
  const column = Math.floor((localEast + 450) / 200)
  const row = Math.max(0, Math.floor((localNorth + 313) / 200))
  const sector = Math.min(3, row) * 5 + column
  return content.includes(`city-${sector}-street.glb`)
}

export function hasCityCoverage(content: readonly string[]) {
  return content.some(name => /^(city-|district|pressure-)/.test(name))
}

export function hasStreetDetail(content: readonly string[]) {
  return content.includes('west.glb') || content.includes('east.glb')
}
