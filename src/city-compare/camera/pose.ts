export type Position = [east: number, north: number, up: number]

// 相机位置采用局部东、北、上坐标（米），朝向与俯仰采用角度。
export interface Pose {
  position: Position
  heading: number
  pitch: number
}

export interface Stop extends Pose {
  label: string
  seconds: number
}

export function stop(label: string, seconds: number, position: Position, heading: number, pitch: number): Stop {
  return {
    label,
    seconds,
    position,
    heading,
    pitch,
  }
}

export const verticalFov = 48
export const near = 0.08
export const far = 6500
export const origin: Position = [0, 0, 0]

// 将朝向和俯仰转换成东、北、上坐标系中的单位视线。
export function direction(pose: Pose): Position {
  const heading = pose.heading * Math.PI / 180
  const pitch = pose.pitch * Math.PI / 180
  return [Math.sin(heading) * Math.cos(pitch), Math.cos(heading) * Math.cos(pitch), Math.sin(pitch)]
}
