// 两份导出使用共同原点。只平移，不独立缩放建筑和道路。
export const center = [90590, 0, -30737] as const
export const assets = { buildings: 'SM_Test_4Line.gltf', roads: 'SM_Test_Road.gltf', water: 'water_delivery.gltf' }
export type Layer = keyof typeof assets
export interface Chunk { file: string; bytes: number }
export interface Manifest { layers: { key: Layer; chunks: Chunk[] }[]; transferBytes: number }
export const optimized = new URLSearchParams(location.search).get('source') !== 'original'
export function optimizedUrl(file: string) {
  return new URL(`${import.meta.env.BASE_URL}hangzhou-optimized/${file}`, location.href).href
}
export function assetUrl(layer: Layer) {
  if (layer === 'water') return new URL(import.meta.env.BASE_URL + 'water/water_delivery.gltf', location.href).href
  return new URL(`${import.meta.env.BASE_URL}HZ_Web_Test/${assets[layer]}`, location.href).href
}
