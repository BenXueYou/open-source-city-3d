import type { Settings } from './rendering/renderer'

// 压力场景和延迟场景通过选用不同的 tileset 清单驱动。
export function tourTiles(settings: Settings) {
  return asset(`${settings.pressure ? 'pressure' : 'city'}${settings.delay ? '-delayed' : ''}.json`)
}

export function asset(filename: string, delayed = false): string {
  const url = new URL(`${import.meta.env.BASE_URL}city-compare/${filename}`, location.href)
  if (delayed) url.searchParams.set('detailDelay', '3000')
  return url.href
}
