import { bindManualNavigation } from './manualNavigation'
import { enterWalk } from './walking'
import type { createCameraState } from './cameraState'
import type { Engine } from '../rendering/renderer'
import { cityViews } from '../scene/views'
import { inCity, worldExtent } from '../geoScene'

// 将步行按钮、地图输入和相机状态连接起来，页面负责进入手动模式前的回放与报告处理。
export function bindCameraControls(
  viewport: HTMLElement,
  manual: HTMLButtonElement,
  cameraControls: HTMLFieldSetElement,
  camera: ReturnType<typeof createCameraState>,
  context: {
    beginManual: () => boolean
    geographic: () => boolean
    engine: () => Engine
    pressure: () => boolean
    recordInteraction: () => void
  },
) {
  const { beginManual, geographic } = context
  function setManual(active: boolean) {
    camera.manual = active
    navigation.reset()
    viewport.dataset.manual = String(active)
  }

  function setWalking(active: boolean) {
    camera.walking = active
    manual.setAttribute('aria-pressed', String(active))
    manual.textContent = active ? '退出步行' : '步行'
  }

  manual.addEventListener('click', () => {
    if (camera.walking) {
      setWalking(false)
      navigation.reset()
      return
    }
    if (beginManual()) {
      camera.pose = enterWalk(geographic() && (!inCity(camera.pose.position) || camera.pose.position[2] > 500) ? cityViews[3] : camera.pose)
      setWalking(true)
      viewport.focus({ preventScroll: true })
    }
  })

  // 把输入事件计算出的相机姿态接回页面状态，供下一帧渲染。
  const navigation = bindManualNavigation(viewport, cameraControls, {
    start: beginManual,
    walking: () => camera.walking,
    extent: () => geographic() && context.engine() !== 'three' && !camera.walking ? worldExtent : context.pressure() ? 2470 : 490,
    getPose: () => camera.pose,
    setPose(next) {
      if (next.position.some((value, index) => value !== camera.pose.position[index]) || next.heading !== camera.pose.heading || next.pitch !== camera.pose.pitch) {
        context.recordInteraction()
      }
      camera.pose = next
    },
  })

  return {
    setManual,
    setWalking,
    reset: navigation.reset,
    tick: navigation.tick,
  }
}
