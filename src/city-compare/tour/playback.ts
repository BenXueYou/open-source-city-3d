import type { Stop } from '../camera/pose'
import { sampleRoute } from './routes'
import type { Frame } from '../rendering/renderer'
import type { FrameSample } from '../comparison/measurements'

export interface Playback {
  startedAt: number
  previous?: number
  samples: FrameSample[][]
  peakBytes?: number
  peakTileBytes: { cesium: number; three: number; overlap: number }
  content: Set<string>
  transitions: { ms: number; segment: number; visible: string[] }[]
  handoffs: { ms: number; segment: number; handoff: NonNullable<Frame['handoff']> }[]
  longFrames: { ms: number; segment: number; interval: number }[]
}

export function createPlayback() {
  let current: Playback | undefined
  return {
    get current() { return current },
    start(stops: readonly Stop[]) {
      current = {
        startedAt: performance.now(),
        samples: stops.slice(1).map(() => []),
        content: new Set(),
        peakTileBytes: { cesium: 0, three: 0, overlap: 0 },
        transitions: [],
        handoffs: [],
        longFrames: [],
      }
    },
    stop() { current = undefined },
    sample(stops: readonly Stop[], now: number) {
      return current ? sampleRoute(stops, (now - current.startedAt) / 1000) : undefined
    },
  }
}
