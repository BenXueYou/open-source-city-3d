import { center } from './assets'
import coverage from '../data/model-coverage.json'

export const imageryTemplate = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'

export interface MapPlacement { longitude: number; latitude: number; key: string }
export type MapTile = ReturnType<typeof tilesAt>[number]
export function createTileLayer<T>(add: (tile: MapTile) => T, remove: (tile: T) => void) {
  let placement: MapPlacement | undefined
  let modelsVisible = true
  const active = new Map<string, T>()
  function clear() { active.forEach(remove); active.clear() }
  return {
    set(value: MapPlacement | undefined) { clear(); placement = value },
    coverage(active: boolean) { modelsVisible = active },
    update(x: number, z: number, height: number) {
      if (!placement) return
      const selected = tilesAt(placement, x, z, height, modelsVisible)
      const ids = new Set(selected.map(tile => tile.id))
      active.forEach((tile, id) => { if (!ids.has(id)) { remove(tile); active.delete(id) } })
      selected.forEach(tile => { if (!active.has(tile.id)) active.set(tile.id, add(tile)) })
    },
    dispose: clear,
  }
}
// 原始 glTF 的金球中心在地面上的投影，只用于水平配准。
export const reference = [75856.28125 - center[0], -46490.81640625 - center[2]] as const
export function tilesAt(placement: MapPlacement, x: number, z: number, height: number, modelsVisible = true) {
  const radius = 6378137
  const radians = Math.PI / 180
  // 源模型水平单位与 Web Mercator 投影米一致，不再乘参考纬度余弦。
  const scale = 1
  const originX = radius * placement.longitude * radians
  const originY = radius * Math.log(Math.tan(Math.PI / 4 + placement.latitude * radians / 2))
  const world = 2 * Math.PI * radius
  const level = Math.max(8, Math.min(18, Math.floor(Math.log2(world * scale / Math.max(80, height * 0.8)))))
  const count = 2 ** level
  const size = world / count
  const column = Math.floor((originX + (x - reference[0]) / scale + world / 2) / size)
  const row = Math.floor((world / 2 - originY + (z - reference[1]) / scale) / size)
  const tiles = []
  for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) {
    const col = column + dx
    const line = row + dy
    if (col < 0 || col >= count || line < 0 || line >= count) continue
    const localX = reference[0] + (col + 0.5) * size - world / 2 - originX
    const localZ = reference[1] - world / 2 + (line + 0.5) * size + originY
    const underModel = modelsVisible && coverage.some(([west, north, east, south]) =>
      localX + center[0] >= west && localX + center[0] <= east && localZ + center[2] >= north && localZ + center[2] <= south)
    const sourceLevel = underModel ? Math.max(1, level - 2) : level
    const factor = 2 ** (level - sourceLevel)
    const sourceColumn = Math.floor(col / factor)
    const sourceRow = Math.floor(line / factor)
    tiles.push({
      id: level + '/' + col + '/' + line + '/' + sourceLevel,
      x: reference[0] + ((col + 0.5) * size - world / 2 - originX) * scale,
      z: reference[1] + (world / 2 - (line + 0.5) * size - originY) * -scale,
      size: size * scale,
      sourceLevel,
      crop: { x: col % factor / factor, y: line % factor / factor, size: 1 / factor },
      url: placement.key ? 'https://t0.tianditu.gov.cn/img_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=img&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX=' + sourceLevel + '&TILEROW=' + sourceRow + '&TILECOL=' + sourceColumn + '&tk=' + encodeURIComponent(placement.key) : 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/' + sourceLevel + '/' + sourceRow + '/' + sourceColumn,
    })
  }
  return tiles
}

// Ancestor image subrect retains the same world extent and north orientation.
export function tileImage(image: HTMLImageElement, tile: MapTile) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const { x, y, size } = tile.crop
  canvas.getContext('2d')!.drawImage(image, x * image.width, y * image.height,
    size * image.width, size * image.height, 0, 0, 256, 256)
  return canvas
}
