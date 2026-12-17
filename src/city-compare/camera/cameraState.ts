import type { Pose } from '../route'

// 当前姿态由机位选择、手动导航和路线回放共同更新。
export function createCameraState(initialPose: Pose) {
  return { pose: initialPose, manual: false, walking: false }
}
