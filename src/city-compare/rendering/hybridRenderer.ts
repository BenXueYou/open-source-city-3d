import { createRenderer as createCesium } from './cesium/cesiumRenderer'
import { inCity } from '../geoScene'
import type { CityRenderer, Frame, Settings } from './renderer'
import { hasCityCoverage, hybridTarget, readyForStreet } from '../tileNavigation'

export async function createRenderer(host: HTMLElement, settings: Settings, signal: AbortSignal): Promise<CityRenderer> {
  const layer = () => {
    const element = document.createElement('div')
    element.className = 'render-layer'
    host.append(element)
    return element
  }
  const cityLayer = layer()
  const streetLayer = layer()
  streetLayer.style.visibility = 'hidden'
  const city = await createCesium(cityLayer, settings, signal).catch(error => {
    cityLayer.remove()
    streetLayer.remove()
    throw error
  })
  let street: CityRenderer | undefined
  let pending: AbortController | undefined
  let active: 'cesium' | 'three' = 'cesium'
  let disposed = false
  let dusk = false
  let minutes: number | undefined
  let reflection = false
  let enhanced = false
  let night = false
  let streetFailed = false
  let farSince: number | undefined
  let requestedAt: number | undefined
  let startedAt: number | undefined
  let handoffMs: number | undefined
  let transitions = 0
  let cityBytes: number | null = null
  let scale = 1
  let lastThreeFrame: Frame | undefined

  function unloadStreet() {
    pending?.abort()
    pending = undefined
    street?.dispose()
    street = undefined
  }

  // 近景提前在隐藏层初始化，并继承用户已经设置的时间、画质和反射选项。
  function preload() {
    const request = new AbortController()
    pending = request
    startedAt = performance.now()
    void import('./three/threeRenderer').then(async adapter => {
      request.signal.throwIfAborted()
      const renderer = await adapter.createRenderer(streetLayer, settings, request.signal)
      if (request.signal.aborted) {
        renderer.dispose()
        return
      }
      street = renderer
      street.nightLights?.(night)
      street.dusk(dusk, minutes)
      street.reflection(reflection)
      street.enhance?.(enhanced)
      street.scale(scale)
    }).catch(error => {
      if (request.signal.aborted) return
      console.error(error)
      streetFailed = true
      unloadStreet()
    }).finally(() => {
      if (pending === request) pending = undefined
    })
  }

  function show(engine: typeof active) {
    if (engine === active) return
    active = engine
    transitions++
    cityLayer.style.visibility = active === 'cesium' ? 'visible' : 'hidden'
    streetLayer.style.visibility = active === 'three' ? 'visible' : 'hidden'
    handoffMs = requestedAt === undefined ? undefined : Math.round(performance.now() - requestedAt)
    requestedAt = undefined
  }

  function dispose() {
    if (disposed) return
    disposed = true
    unloadStreet()
    city.dispose()
    cityLayer.remove()
    streetLayer.remove()
    signal.removeEventListener('abort', dispose)
  }
  signal.addEventListener('abort', dispose, { once: true })

  return {
    get canvas() { return active === 'three' && street ? street.canvas : city.canvas },
    draw(pose) {
      const target = hybridTarget(pose, active)
      if (settings.world) {
        const inside = inCity(pose.position)
        target.preload = inside && pose.position[2] <= 800
        target.engine = inside && pose.position[2] <= (active === 'three' ? 500 : 300) ? 'three' : 'cesium'
      }
      const now = performance.now()
      if (target.engine !== active) requestedAt ??= now
      else requestedAt = undefined
      // 进入预加载范围时准备近景，退回远景并持续离开范围后释放近景资源。
      if (target.preload) {
        farSince = undefined
        if (!street && !pending && !streetFailed) preload()
      } else {
        farSince ??= now
        if (active === 'cesium' && now - farSince > 4000) {
          unloadStreet()
          streetFailed = false
        }
      }

      let streetFrame: Frame | undefined
      if (street && (target.preload || active === 'three')) {
        try {
          streetFrame = street.draw(pose)
          if (streetFrame.content.length) lastThreeFrame = streetFrame
        } catch (error) {
          console.error(error)
          streetFailed = true
        }
        streetFailed ||= Boolean(streetFrame?.failures.length)
      }
      // 满足目标高度后还要检查当前机位的瓦片覆盖，避免切换时露出空场景。
      const ready = streetFrame && !streetFailed && (settings.world && pose.position[2] > 20
        ? hasCityCoverage(streetFrame.content) : readyForStreet(pose, streetFrame.content))
      const cityFrame = active === 'cesium' || target.engine === 'cesium' || !streetFrame?.content.length || streetFailed
        ? city.draw(pose)
        : undefined
      if (cityFrame) cityBytes = cityFrame.memory?.bytes ?? null
      if (target.engine === 'three' && ready) show('three')
      else if (cityFrame && (cityFrame.globeVisible || hasCityCoverage(cityFrame.content)) && (target.engine === 'cesium' || streetFailed || !streetFrame?.content.length)) {
        show('cesium')
      }
      if (streetFailed && active === 'cesium') unloadStreet()
      // 页面采集当前显示层的数据，交接和缓存占用另外附在 handoff 中。
      const visible = active === 'three' ? streetFrame ?? lastThreeFrame : cityFrame
      if (!visible) throw new Error('Current renderer has no frame')
      return {
        ...visible,
        failures: [...visible.failures, ...(streetFailed ? ['Three.js 近景'] : [])],
        handoff: {
          engine: active,
          transitions,
          ms: handoffMs ?? null,
          preloadingMs: pending && startedAt !== undefined ? Math.round(now - startedAt) : null,
          overlapping: Boolean(street),
          cesiumBytes: cityBytes,
          threeBytes: streetFrame?.memory?.bytes ?? null,
        },
      }
    },
    dusk(value, time) {
      dusk = value
      minutes = time
      city.dusk(value, time)
      street?.dusk(value, time)
    },
    reflection(value) { reflection = value; city.reflection(value); street?.reflection(value) },
    enhance(value) { enhanced = value; city.enhance?.(value); street?.enhance?.(value) },
    nightLights(value) {
      night = value
      city.nightLights?.(value)
      street?.nightLights?.(value)
    },
    scale(value) { scale = value; city.scale(value); street?.scale(value) },
    dispose,
  }
}
