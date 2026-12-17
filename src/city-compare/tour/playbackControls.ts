import { cityRoute } from './routes'
import type { Stop } from '../camera/pose'
import type { createCameraState } from '../camera/cameraState'
import type { createPlayback } from './playback'

interface PlaybackControls {
  play: HTMLButtonElement
  dusk: HTMLInputElement
  clock: HTMLFieldSetElement
  reflection: HTMLInputElement
  enhanced: HTMLInputElement
  pressure: HTMLInputElement
  panorama: HTMLInputElement
  hd: HTMLInputElement
}

function resetPlaybackControls(controls: PlaybackControls) {
  const {
    play,
    dusk,
    clock,
    reflection,
    enhanced,
    pressure,
    panorama,
    hd,
  } = controls
  play.textContent = '回放路线' // 更新播放按钮的文本为"回放路线"
  dusk.disabled = false // 启用黄昏模式选项
  clock.disabled = false // 启用时钟显示选项
  reflection.disabled = false
  enhanced.disabled = false // 启用增强效果选项
  pressure.disabled = false // 启用压力显示选项
  panorama.disabled = pressure.checked // 如果压力显示已选中，则禁用全景图选项
  hd.disabled = false // 启用高清显示选项
}

// 回放起止、初始机位和控件锁定由同一处处理。
export function bindPlaybackControls(
  controls: PlaybackControls & { view: HTMLSelectElement },
  camera: ReturnType<typeof createCameraState>,
  tour: ReturnType<typeof createPlayback>,
  context: {
    ready: () => boolean
    useCurrentView: () => void
    beforeStart: () => void
    resetSamples: () => void
    routeStops: () => readonly Stop[]
  },
) {
  const {
    play,
    dusk,
    clock,
    reflection,
    enhanced,
    pressure,
    panorama,
    hd,
    view,
  } = controls
  function resetPlayback() {
    tour.stop()
    resetPlaybackControls(controls)
  }
  play.addEventListener('click', () => {
    if (tour.current) {
      resetPlayback()
      context.useCurrentView()
      return
    }
    if (!context.ready()) return
    context.beforeStart()
    view.value = context.routeStops() === cityRoute ? '1' : '0'
    camera.pose = context.routeStops()[0]
    context.resetSamples()
    tour.start(context.routeStops())
    play.textContent = '停止回放'
    dusk.disabled = true
    clock.disabled = true
    reflection.disabled = true
    enhanced.disabled = true
    pressure.disabled = true
    panorama.disabled = true
    hd.disabled = true
  })
  return { stop: resetPlayback }
}
