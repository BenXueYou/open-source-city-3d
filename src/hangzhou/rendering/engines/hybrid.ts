import { createThree } from './threeRenderer'
import { createCesium } from './cesiumRenderer'
import { type DirectRenderer } from '../DirectRenderer'
import { mapOpacity } from '../map/mapVisibility'

// 两层使用同一局部相机。底层仅绘制影像，上层仅绘制模型。
export function createHybrid(host: HTMLElement, signal: AbortSignal, sandbox = false): DirectRenderer {
  function layer(name: string) {
    const element = document.createElement('div')
    element.className = 'render-layer'
    element.dataset.renderer = name
    element.style.pointerEvents = 'none'
    host.append(element)
    return element
  }
  const ground = layer('cesium')
  const foreground = layer('three')
  let city: DirectRenderer | undefined
  let models: DirectRenderer | undefined
  try {
    city = createCesium(ground, signal, false)
    models = createThree(foreground, signal, true, sandbox)
  } catch (error) {
    models?.dispose()
    city?.dispose()
    ground.remove()
    foreground.remove()
    throw error
  }
  const bottom = city
  const top = models
  const capture = document.createElement('canvas')
  let disposed = false
  let buildingsVisible = true
  let globeWasVisible = true
  return {
    canvas: top.canvas,
    environment(value) { bottom.environment(value); top.environment(value) },
    sceneryVisible: top.sceneryVisible,
    load: (layer, url) => top.load(layer, url),
    visible(layer, active) {
      if (layer === 'buildings') buildingsVisible = active
      top.visible(layer, active)
      bottom.visible(layer, active)
    },
    basemap: placement => bottom.basemap(placement),
    stats: () => top.stats(),
    draw(camera) {
      const globeVisible = !sandbox || mapOpacity(camera.position.y, buildingsVisible) > 0
      if (globeVisible || globeWasVisible) bottom.draw(camera)
      globeWasVisible = globeVisible
      top.draw(camera)
      for (const key of ['mapReady', 'mapError', 'globe', 'globeVisible', 'mapOpacity']) {
        if (ground.dataset[key]) host.dataset[key] = ground.dataset[key]
        else delete host.dataset[key]
      }
    },
    captureCanvas() {
      capture.width = top.canvas.width
      capture.height = top.canvas.height
      const context = capture.getContext('2d')!
      context.drawImage(bottom.canvas, 0, 0, capture.width, capture.height)
      context.drawImage(top.canvas, 0, 0, capture.width, capture.height)
      return capture
    },
    dispose() {
      if (disposed) return
      disposed = true
      top.dispose()
      bottom.dispose()
      foreground.remove()
      ground.remove()
    },
  }
}
