import { stop, type Pose, type Stop } from '../camera/pose'
import { cityViews, puddleView } from '../scene/views'

export const cityRoute = [
  cityViews[0],
  stop('滨海长廊', 5, [-153, -406, 19], 15, -12),
  { ...cityViews[5], seconds: 8 },
  stop('越过南岸', 13, [-204, -300, 118], 5, -29),
  stop('公园上空', 19, [-109, -48, 94], 20, -37),
  { ...cityViews[2], seconds: 22 },
  stop('西街上空', 28, [-339, 92, 64], 77, -24),
  { ...cityViews[3], seconds: 33 },
  stop('沿街向东', 38, [-274, 92, 1.8], 83, 5),
  stop('飞越中心城区', 46, [24, 92, 124], 68, -32),
  stop('商务区上空', 52, [150, 92, 107], 78, -32),
  { ...cityViews[6], seconds: 58 },
  stop('路口转向', 61, [249, 92, 2], -8, 3),
  stop('返回滨海上空', 68, [250, 92, 161], -110, -28),
  { ...cityViews[0], seconds: 77, heading: -327 },
]

export const route = [
  stop('城区鸟瞰', 0, [-90, -315, 210], 15, -31),
  { ...puddleView, label: '下探至雨后街角', seconds: 4 },
  stop('沿街跨界', 8, [10, -4, 1.7], 20, 3),
  stop('掉头 180°', 12, [10, -4, 1.7], 200, 3),
  stop('拉远至鸟瞰', 16, [-90, -315, 210], 375, -31),
  { ...puddleView, label: '返回雨后街角', seconds: 21, heading: puddleView.heading + 360 },
  stop('回到鸟瞰', 25, [-90, -315, 210], 375, -31),
]

export const pressureRoute = [
  ...route.slice(0, 5),
  stop('东段上空', 22, [976, -110, 85], 372, -36),
  stop('东段近景', 26, [990, -7, 2], 370, -13),
  stop('东北段上空', 33, [976, 890, 85], 372, -36),
  stop('东北段近景', 37, [990, 993, 2], 370, -13),
  stop('北段上空', 44, [-24, 890, 85], 372, -36),
  stop('北段近景', 48, [-10, 993, 2], 370, -13),
  stop('北段拉远', 51, [-24, 890, 110], 372, -32),
  stop('东北段返场上空', 55, [976, 890, 110], 372, -32),
  stop('东北段返场', 58, [990, 993, 2], 370, -13),
  stop('东北段拉远', 61, [976, 890, 110], 372, -32),
  stop('东段返场上空', 67, [976, -110, 110], 372, -32),
  stop('东段返场', 70, [990, -7, 2], 370, -13),
  stop('东段拉远', 73, [976, -110, 110], 372, -32),
  stop('港湾咖啡上空', 80, [-24, -110, 110], 372, -32),
  { ...puddleView, label: '回到港湾咖啡', seconds: 85, heading: 370 },
]

// 按回放秒数在相邻机位间插值，同时返回当前路段编号用于归集统计。
export function sampleRoute(stops: readonly Stop[], seconds: number) {
  const nextIndex = stops.findIndex((item, index) =>
    index > 0 && item.seconds > seconds)
  if (nextIndex === -1) return { pose: stops[stops.length - 1], segment: stops.length - 2, done: true }
  const from = stops[nextIndex - 1]
  const to = stops[nextIndex]
  const progress = Math.max(0, (seconds - from.seconds) / (to.seconds - from.seconds))
  const interpolate = (start: number, end: number) => start + (end - start) * progress
  const pose: Pose = {
    position: [
      interpolate(from.position[0], to.position[0]),
      interpolate(from.position[1], to.position[1]),
      interpolate(from.position[2], to.position[2]),
    ],
    // 顺着路线配置中的角度变化插值，保留超过 360° 时指定的转向。
    heading: interpolate(from.heading, to.heading),
    pitch: interpolate(from.pitch, to.pitch),
  }
  return { pose, segment: nextIndex - 1, done: false }
}
