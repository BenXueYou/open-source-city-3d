import type { Pose } from '../route'

export type Engine = 'cesium' | 'three' | 'hybrid'

export interface Settings {
  example: 'tour'
  delay: boolean
  pressure?: boolean
  world?: boolean
  hd?: boolean
  recording?: boolean
}

// 每帧回传可见资源、加载失败和性能数据，供页面统一采样。
export interface Frame {
  globeVisible?: boolean
  content: string[]
  failures: string[]
  drawCalls: number
  memory: { bytes: number; scope: string } | null
  handoff?: {
    engine: Exclude<Engine, 'hybrid'>
    transitions: number
    ms: number | null
    preloadingMs: number | null
    overlapping: boolean
    cesiumBytes: number | null
    threeBytes: number | null
  }
}

// 三个渲染适配器共用这个接口，页面通过同一套调用绘制、调节效果和释放资源。
export interface CityRenderer {
  canvas: HTMLCanvasElement
  draw: (pose: Pose) => Frame
  dusk: (active: boolean, minutes?: number) => void
  reflection: (active: boolean) => void
  enhance?: (active: boolean) => void
  nightLights?: (active: boolean) => void
  scale: (value: number) => void
  dispose: () => void
}

