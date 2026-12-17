import { selectInitialView, tourViews } from './sceneSelection'
import { inCity } from '../geoScene'
import type { Engine } from '../rendering/renderer'
import type { createCameraState } from '../camera/cameraState'

// 机位列表和引擎切换共同决定当前场景可以提供的观察位置。
export function bindSceneControls(
  controls: {
    viewport: HTMLElement
    view: HTMLSelectElement
    description: HTMLElement
    world: HTMLInputElement
    pressure: HTMLInputElement
    panorama: HTMLInputElement
    clock: HTMLFieldSetElement
  },
  camera: ReturnType<typeof createCameraState>,
  query: URLSearchParams,
  initialEngine: Engine,
  geographic: () => boolean,
  context: {
    load: () => Promise<void>
    beforeSelect: () => void
    inspect: () => void
    isHangzhou: () => boolean
    selectHangzhouView: () => void
  },
) {
  const {
    viewport,
    view,
    description,
    world,
    pressure,
    panorama,
    clock,
  } = controls
  let engine = initialEngine
  let views = tourViews(false, engine)
  const currentView = 'current'
  const example = 'tour'
  function element(selector: string) {
    return document.querySelector<HTMLElement>(selector)!
  }
  function useCurrentView() {
    if (!view.querySelector('option[value="current"]')) {
      view.add(new Option('当前机位', currentView, false, false))
      view.options[view.options.length - 1].disabled = true
    }
    view.value = currentView
  }

  // 切换场景时同步可选机位和控件，并为下一轮渲染设置起始姿态。
  function configureScene() {
    world.disabled = pressure.checked
    element('#world-note').hidden = !geographic()
    element('#dusk-option').hidden = geographic()
    clock.hidden = !geographic()
    views = tourViews(geographic(), engine)
    description.textContent = '挑选街区自由浏览，或沿滨海、商业街与公园巡游。'
    element('#tour-controls').hidden = false
    viewport.dataset.navigation = 'true'
    viewport.setAttribute('aria-describedby', 'manual-help')
    view.replaceChildren(...views.map((item, index) =>
      new Option(item.label, String(index))))
    const initialView = selectInitialView(views, geographic(), query.get('view'), panorama.checked, pressure.checked)
    view.value = String(initialView)
    camera.pose = views[initialView]
  }

  for (const input of document.querySelectorAll<HTMLInputElement>('input[name="engine"]')) {
    input.checked = input.value === engine
    input.addEventListener('change', () => {
      engine = input.value as Engine
      if (!context.isHangzhou() && geographic()) {
        const previous = camera.pose
        const selected = view.value
        configureScene()
        if (engine !== 'three' || (inCity(previous.position) && previous.position[2] <= 500)) {
          camera.pose = previous
          if (selected === currentView) useCurrentView()
          else view.value = selected
        }
      }
      void context.load()
    })
  }

  view.addEventListener('change', () => {
    if (context.isHangzhou()) { context.selectHangzhouView(); return }
    const selected = views[Number(view.value)]
    if (!selected) return
    context.beforeSelect()
    camera.pose = selected
    context.inspect()
  })

  return {
    get engine() { return engine },
    configure: configureScene,
    useCurrentView,
  }
}
