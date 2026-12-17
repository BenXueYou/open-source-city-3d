import { PerspectiveCamera, Vector3 } from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { createThree } from './rendering/engines/threeRenderer'
import { createCesium } from './rendering/engines/cesiumRenderer'
import { type DirectRenderer } from './rendering/DirectRenderer'
import { createHybrid } from './rendering/engines/hybrid'
import { assets, optimized, optimizedUrl, type Manifest, type Layer } from './api/assets'
import './styles.css'
import type { MapPlacement } from './api/basemap'
import type { Weather } from './rendering/environment'
import { createSandboxPanel } from './components/sandboxPanel'
import { createSandboxWalk } from './scene/sandboxWalk'
import { qianjiang, yuhang, sandboxPriority, type SandboxSite, type SandboxView } from './scene/sandboxSite'

export function createHangzhou(host: HTMLElement, status: HTMLOutputElement, views: HTMLSelectElement, retry: HTMLButtonElement, getEngine: () => string, sandbox = false) {
const query = new URLSearchParams(location.search)
const isYuhang = sandbox && query.get('district') === 'yuhang'
const site: SandboxSite = isYuhang ? yuhang : qianjiang
if (isYuhang) document.title = '杭州 · 余杭海创园沙盘'
const buildings = document.querySelector<HTMLInputElement>('#hz-buildings')!
const roads = document.querySelector<HTMLInputElement>('#hz-roads')!
const water = document.querySelector<HTMLInputElement>('#hz-water')!
const weather = document.querySelector<HTMLSelectElement>('#hz-weather')!
roads.checked = query.get('roads') === '1' || (optimized && query.get('roads') !== '0')
buildings.checked = query.get('buildings') !== '0'
if (sandbox) buildings.checked = roads.checked = water.checked = true
const camera = new PerspectiveCamera(48, 1, 1, 500000000)
// 独立输入层使 OrbitControls 不受引擎画布重建影响。
const input = document.createElement('div')
Object.assign(input.style, { position: 'absolute', inset: '0', zIndex: '1', touchAction: 'none' })
host.append(input)
const controls = new OrbitControls(camera, input)
controls.maxDistance = 50000000
controls.minDistance = 2
const target = new Vector3()
let walking = false
let greenVisible = true
let trafficVisible = true
const driver = sandbox ? createSandboxWalk(input, camera, controls, () => setWalking(false), site.walk) : undefined
const panel = sandbox ? createSandboxPanel(host, site, {
  view: setSandboxView,
  walk: setWalking,
  focus(index) {
    const { anchor, regional } = site.landmarks[index]
    controls.target.set(anchor[0], Math.max(18, anchor[1] - 42), anchor[2])
    const offset = isYuhang ? new Vector3(133, 102, 94) : new Vector3(220, 165, 240)
    camera.position.copy(controls.target).addScaledVector(offset, regional ? 3.6 : 1)
    updateOrbit()
  },
  layer(layer, active) {
    if (layer === 'greenery') greenVisible = active
    if (layer === 'traffic') trafficVisible = active
    if (layer === 'greenery') renderer?.sceneryVisible?.(layer, active)
    if (layer === 'buildings' || layer === 'roads' || layer === 'water') {
      const checkbox = { buildings, roads, water }[layer]
      checkbox.checked = active
      toggleLayer(layer)
    }
    if (layer === 'roads' || layer === 'traffic') renderer?.sceneryVisible?.('traffic', trafficVisible && roads.checked)
    dirty = true
  },
  environment(value) { renderer?.environment(value); dirty = true },
  capture,
}) : undefined
if (sandbox) {
  const legacyControls = host.closest('.study-layout')?.querySelector<HTMLElement>('.study-panel')
  if (legacyControls) legacyControls.hidden = true
}
if (sandbox) {
  input.tabIndex = 0
  input.setAttribute('aria-label', isYuhang ? '海创园漫游视图' : '滨江漫游视图')
  host.removeAttribute('aria-describedby')
  retry.parentElement?.closest('.city-study')?.querySelector('.stage-caption')?.append(retry)
  camera.far = 50000
  controls.maxPolarAngle = Math.PI / 2 - .025
  if (isYuhang) {
    controls.maxTargetRadius = 5000
    controls.screenSpacePanning = false
  }
}
function setWalking(active: boolean, focus = true) {
  if (!driver || active === walking) return
  walking = active
  if (active) driver.enter()
  else driver.exit()
  panel?.setWalking(active)
  if (!active && focus) panel?.focusOrbit()
  dirty = true
}
function setSandboxView(view: SandboxView) {
  setWalking(false, false)
  const config = site.views[view]
  if (!config) return
  const { position, target } = config
  camera.position.set(...position)
  controls.target.set(...target)
  if (isYuhang) {
    const aspect = host.clientWidth / Math.max(1, host.clientHeight)
    if (view === 'district') camera.position.y /= Math.max(.36, Math.min(1, aspect*1.13))
    if (view === 'river' && aspect < 1) controls.target.set(109, 37, -15)
  }
  updateOrbit()
}
function updateOrbit() {
  if (isYuhang) {
    // 拉远后逐渐转为俯瞰，让镜头始终能看见城区。
    const distance = camera.position.distanceTo(controls.target)
    const zoom = Math.max(0, Math.min(1, (distance - 1300) / 9000))
    controls.maxPolarAngle = (Math.PI / 2 - .025) * (1 - zoom) + .24 * zoom
  }
  controls.update()
}
function preset() {
  if (sandbox) { setSandboxView('river'); return }
  target.set(0, 0, 0)
  camera.position.set(0, 65000, 55000)
  if (views.value === 'building') {
    // 来自建筑节点 BLDG_+13_+08_330109 的包围盒中心。
    target.set(-10482, 22, -17620)
    camera.position.copy(target).add(new Vector3(110, 90, 140))
  }
  if (views.value === 'globe') {
    target.set(0, -6000000, 0)
    camera.position.set(0, 20000000, 10000000)
  }
  if (views.value === 'water') {
    target.set(75856.28125 - 90590, 10, -46490.81640625 - -30737)
    camera.position.copy(target).add(new Vector3(500, 650, 800))
  }
  if (views.value === 'sky') {
    camera.position.set(-14734, 160, -15000)
    target.set(-14734, 650, -18500)
  }
  controls.target.copy(target)
  controls.update()
}
preset()
let renderer: DirectRenderer | undefined
let request: AbortController | undefined
let animation = 0
let loaded: string[] = []
let startedAt = 0
let firstVisibleMs: number | null = null
let completeMs: number | null = null
let drawMs = 0
let failure: string | null = null
let dirty = true
let pending = 0
let mapPlacement: MapPlacement | undefined = { longitude: 120.208817, latitude: 30.244499, key: import.meta.env.VITE_TIANDITU_TOKEN ?? '' }
let lastMapDraw = 0
const mapForm = document.querySelector<HTMLFormElement>('#hz-map-form')!
const mapStatus = document.querySelector<HTMLOutputElement>('#hz-map-status')!
const longitude = document.querySelector<HTMLInputElement>('#hz-map-lon')!
const latitude = document.querySelector<HTMLInputElement>('#hz-map-lat')!
const mapKey = document.querySelector<HTMLInputElement>('#hz-map-key')!
mapKey.value = import.meta.env.VITE_TIANDITU_TOKEN ?? ''
longitude.value = String(mapPlacement.longitude)
latitude.value = String(mapPlacement.latitude)
const locate = document.querySelector<HTMLButtonElement>('#hz-map-locate')!
let locationRequest: AbortController | undefined
locate.addEventListener('click', async () => {
  if (!mapKey.value.trim()) { mapStatus.value = '请先填写天地图密钥。'; return }
  locationRequest?.abort()
  const current = new AbortController()
  locationRequest = current
  locate.disabled = true
  mapStatus.value = '正在查询杭州国际会议中心…'
  const timeout = setTimeout(() => current.abort(), 15000)
  try {
    const url = new URL('https://api.tianditu.gov.cn/geocoder')
    url.searchParams.set('ds', JSON.stringify({ keyWord: '杭州国际会议中心' }))
    url.searchParams.set('tk', mapKey.value.trim())
    const response = await fetch(url, { signal: current.signal })
    if (!response.ok) throw new Error('Location request failed')
    const result = await response.json()
    const lon = Number(result.location?.lon)
    const lat = Number(result.location?.lat)
    if (String(result.status) !== '0' || !Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 85) throw new Error('Location unavailable')
    longitude.value = String(lon)
    latitude.value = String(lat)
    mapStatus.value = '已填入天地图查询位置。点击加载底图后，核对金球主体中心。'
  } catch {
    mapStatus.value = '位置查询失败，请检查密钥与网络，或手动填写经纬度。'
  } finally {
    clearTimeout(timeout)
    locate.disabled = false
  }
})
function applyMap() {
  renderer?.basemap(mapPlacement)
  dirty = true
  delete host.dataset.mapError
  delete host.dataset.mapReady
  document.querySelector<HTMLElement>('#hz-map-credit')!.hidden = !mapPlacement
  document.querySelector<HTMLElement>('#hz-map-credit')!.textContent = mapPlacement?.key
    ? '影像 © 天地图' : '影像 © Esri、Maxar、Earthstar Geographics、GIS 用户社区'
}
mapForm.addEventListener('submit', event => {
  event.preventDefault()
  if (!mapForm.reportValidity()) return
  mapPlacement = { longitude: Number(longitude.value), latitude: Number(latitude.value), key: mapKey.value.trim() }
  applyMap()
  mapStatus.value = '正在加载影像，请核对模型与底图的位置。'
})
document.querySelector('#hz-map-hide')!.addEventListener('click', () => {
  mapPlacement = undefined
  applyMap()
  mapStatus.value = '底图已关闭。'
})
let ensureLayer: (layer: Layer) => Promise<void> = async () => {}
controls.addEventListener('change', () => { dirty = true })
const resize = new ResizeObserver(() => { dirty = true })
resize.observe(host)
function release() {
  setWalking(false, false)
  panel?.ready(false)
  ensureLayer = async () => {}
  request?.abort()
  cancelAnimationFrame(animation)
  renderer?.dispose()
  renderer = undefined
}
async function load() {
  release()
  const globeOption = views.querySelector<HTMLOptionElement>('option[value="globe"]')
  if (globeOption) globeOption.disabled = getEngine() === 'three'
  controls.maxDistance = isYuhang ? 34000 : sandbox ? 14000 : getEngine() === 'three' ? 200000 : 50000000
  if (getEngine() === 'three' && views.value === 'globe') {
    views.value = 'overview'
    preset()
  }
  retry.hidden = true
  const current = new AbortController()
  request = current
  loaded = []
  failure = null
  firstVisibleMs = null
  completeMs = null
  pending = 0
  delete host.dataset.completeMs
  if (sandbox) delete host.dataset.firstVisibleMs
  host.dataset.content = ''
  startedAt = performance.now()
  performance.clearResourceTimings()
  performance.setResourceTimingBufferSize(2000)
  try {
    const district = isYuhang ? await import('./yuhang/scene') : undefined
    current.signal.throwIfAborted()
    const created = district ? district.createYuhang(host, current.signal)
      : (sandbox || getEngine() === 'hybrid') ? createHybrid(host, current.signal, sandbox)
      : getEngine() === 'three' ? createThree(host, current.signal) : createCesium(host, current.signal)
    renderer = created
    created.environment(panel?.settings() ?? weather.value as Weather)
    created.sceneryVisible?.('greenery', greenVisible)
    created.sceneryVisible?.('traffic', trafficVisible && roads.checked)
    if (!isYuhang) applyMap()
    dirty = true
    let lastFrame = performance.now()
    function draw() {
      if (current.signal.aborted) return
      const now = performance.now()
      driver?.update(Math.min(.12, (now - lastFrame) / 1000))
      lastFrame = now
      camera.aspect = host.clientWidth / host.clientHeight
      camera.updateProjectionMatrix()
      if (!walking) updateOrbit()
      try {
        if (dirty || isYuhang || now - lastMapDraw > 32 || (getEngine() === 'cesium' && pending > 0)) {
          camera.near = sandbox && !walking ? Math.max(.35, camera.position.y * .0007) : Math.max(0.1, Math.min(10000, camera.position.y * 0.0001))
          if (isYuhang && !walking) camera.near = Math.max(.35, camera.position.y*.012, (camera.position.y-250)*.45)
          camera.updateProjectionMatrix()
          const before = performance.now()
          created.draw(camera)
          panel?.update(camera, host.clientWidth, host.clientHeight)
          lastMapDraw = performance.now()
          drawMs = performance.now() - before
          host.dataset.drawMs = String(Math.round(drawMs))
          host.dataset.drawCalls = String(created.stats().drawCalls ?? '')
          dirty = false
        }
      } catch (error) {
        failure = String(error)
        status.value = '场景绘制失败，请重新加载。'
        retry.hidden = false
        release()
        return
      }
      host.dataset.content = loaded.join(',')
      if (host.dataset.mapError === 'true') mapStatus.value = '影像加载失败，请检查密钥、域名授权和网络。'
      else if (mapPlacement && host.dataset.mapReady === 'true') mapStatus.value = '影像已加载，请核对道路与建筑的位置。'
      if (loaded.length && firstVisibleMs === null) {
        firstVisibleMs = Math.round(performance.now() - startedAt)
        if (sandbox) host.dataset.firstVisibleMs = String(firstVisibleMs)
      }
      animation = requestAnimationFrame(draw)
    }
    draw()
    let manifest: Manifest | undefined
    if (optimized && !isYuhang) {
      const response = await fetch(optimizedUrl('manifest.json'), { signal: current.signal })
      if (!response.ok || !response.headers.get('content-type')?.includes('json')) throw new Error('杭州优化资源尚未生成，请运行 npm run prepare:hangzhou')
      manifest = await response.json()
    }
    if (current.signal.aborted) return
    const layers = new Map<Layer, Promise<void>>()
    let completed = 0
    let total = 0
    const sampleReady = new Set<Layer>()
    ensureLayer = layer => {
      if (current.signal.aborted) return Promise.resolve()
      const active = layer === 'buildings' ? buildings.checked : layer === 'roads' ? roads.checked : water.checked
      created.visible(layer, active)
      dirty = true
      if (!active && !isYuhang) {
        sampleReady.add(layer)
        if (sampleReady.size === 3) panel?.ready(true)
        return Promise.resolve()
      }
      if (layers.has(layer)) return layers.get(layer)!
      let chunks = isYuhang ? [{ file: 'yuhang-' + layer, bytes: 0 }]
        : manifest?.layers.find(item => item.key === layer)?.chunks
        ?? [{ file: assets[layer], bytes: 0 }]
      if (sandbox && layer !== 'water' && manifest) {
        const rank = new Map(sandboxPriority[layer].map((index, order) => [layer + '-' + index + '.glb', order]))
        chunks = [...chunks].sort((a, b) => (rank.get(a.file) ?? Infinity) - (rank.get(b.file) ?? Infinity))
      }
      const sampleCount = Math.min(chunks.length, layer === 'roads' ? 6 : layer === 'buildings' ? 2 : 1)
      total += chunks.length
      const task = (async () => {
        pending++
        try {
          let layerCompleted = 0
          for (const chunk of chunks) {
            current.signal.throwIfAborted()
            await created.load(layer, manifest && layer !== 'water' ? optimizedUrl(chunk.file) : undefined)
            current.signal.throwIfAborted()
            loaded.push(chunk.file)
            completed++
            if (sandbox && ++layerCompleted === sampleCount) {
              sampleReady.add(layer)
              if (sampleReady.size === 3) panel?.ready(true)
            }
            dirty = true
            status.value = sandbox ? '正在加载城市…' : '正在加载杭州 ' + completed + ' / ' + total + '…'
            await new Promise(resolve => setTimeout(resolve, 0))
          }
        } finally {
          if (!current.signal.aborted) pending--
        }
      })()
      layers.set(layer, task)
      return task
    }
    await Promise.all([ensureLayer('buildings'), ensureLayer('roads'), ensureLayer('water')])
    if (!current.signal.aborted) {
      completeMs = Math.round(performance.now() - startedAt)
      host.dataset.completeMs = String(completeMs)
      status.value = sandbox ? '' : '拖动浏览杭州，选择机位查看细节。'
      panel?.ready(true)
    }
  } catch (error) {
    if (current.signal.aborted) return
    console.error(error)
    failure = String(error)
    status.value = '模型加载失败，请重新加载。'
    retry.hidden = false
  }
}
function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function toggleLayer(layer: Layer) {
  const current = request
  void ensureLayer(layer).then(() => {
    if (!current?.signal.aborted && pending === 0) status.value = sandbox ? '' : '拖动浏览杭州，选择机位查看细节。'
  }).catch(error => {
    if (current?.signal.aborted) return
    failure = String(error)
    status.value = '图层加载失败，请重新加载。'
    retry.hidden = false
  })
}
buildings.addEventListener('change', () => toggleLayer('buildings'))
roads.addEventListener('change', () => toggleLayer('roads'))
water.addEventListener('change', () => toggleLayer('water'))
weather.addEventListener('change', () => { renderer?.environment(weather.value as Weather); dirty = true })


function capture() { (renderer?.captureCanvas?.() ?? renderer?.canvas)?.toBlob(blob => {
  if (blob) download(blob, isYuhang ? 'hangzhou-yuhang.png' : 'hangzhou-' + getEngine() + '.png')
}) }
function exportData() { download(new Blob([JSON.stringify({
  scene: 'hangzhou', loading: optimized ? 'optimized-glb' : 'direct-gltf', engine: getEngine(), assets: loaded,
  environment: weather.value,
  firstVisibleMs, completeMs, drawMs, rendering: renderer?.stats(), failure, camera: camera.position.toArray(), target: controls.target.toArray(),
  basemap: mapPlacement ? { longitude: mapPlacement.longitude, latitude: mapPlacement.latitude, reference: '杭州国际会议中心·金球' } : null,
  resources: performance.getEntriesByType('resource').filter(entry => entry.name.includes('/HZ_Web_Test/') || entry.name.includes('/hangzhou-optimized/') || entry.name.includes('/water/')).map(entry => {
    const resource = entry as PerformanceResourceTiming
    const url = new URL(resource.name)
    url.searchParams.delete('tk')
    return { url: url.href, duration: resource.duration, transferSize: resource.transferSize, decodedBodySize: resource.decodedBodySize }
  }),
}, null, 2)], { type: 'application/json' }), 'hangzhou-' + getEngine() + '.json') }
return { load, release, preset, capture, exportData, dispose() { locationRequest?.abort(); release(); driver?.dispose(); panel?.dispose(); controls.dispose(); resize.disconnect(); input.remove() } }
}
