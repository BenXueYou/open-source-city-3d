import type { PerspectiveCamera } from 'three'
import type { Layer } from '../api/assets'
import type { MapPlacement } from '../api/basemap'
import type { EnvironmentSetting } from './environment'

export interface DirectRenderer {
  canvas: HTMLCanvasElement
  captureCanvas?: () => HTMLCanvasElement
  load(layer: Layer, url?: string): Promise<void>
  visible(layer: Layer, active: boolean): void
  stats(): { drawCalls: number | null; triangles: number | null }
  basemap(placement: MapPlacement | undefined): void
  environment(weather: EnvironmentSetting): void
  sceneryVisible?: (layer: 'greenery' | 'traffic', active: boolean) => void
  draw(camera: PerspectiveCamera): void
  dispose(): void
}
