import { cityRoute, pressureRoute, route } from './routes'

// 压力回放覆盖多个城区，优先级高于全景巡游选项。
export function selectRoute(pressure: boolean, panorama: boolean) {
  if (pressure) return pressureRoute
  return panorama ? cityRoute : route
}
