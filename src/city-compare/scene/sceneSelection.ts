import { harborView, skyViews, worldViews } from '../geoScene'
import type { Engine } from '../rendering/renderer'
import { cityViews, puddleView, signReflectionView, streetViews } from './views'
import { route } from '../tour/routes'

const namedViews = new Map([['harbor', harborView], ['sunset', skyViews[0]], ['moon', skyViews[1]], ['night', skyViews[2]]])

// 地球模式追加青岛机位，只有能绘制全球视图的引擎才追加洲际和地球机位。
export function tourViews(geographic: boolean, engine: Engine) {
  const views = [route[0], ...cityViews, ...streetViews, puddleView, signReflectionView]
  if (geographic) views.push(harborView, ...skyViews)
  if (geographic && engine !== 'three') views.push(...worldViews)
  return views
}

// 地球模式优先采用 URL 指定的命名机位，其余情况由全景和压力选项决定。
export function selectInitialView(views: ReturnType<typeof tourViews>, geographic: boolean, requested: string | null, panorama: boolean, pressure: boolean) {
  const requestedView = namedViews.get(requested ?? '')
  if (geographic && requestedView) return views.indexOf(requestedView)
  return panorama && !pressure ? 1 : 0
}
