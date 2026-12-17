import { bindPlaybackControls } from './tour/playbackControls'
import { bindLightingControls } from './scene/lightingControls'
import { showSummary, download } from './comparison/reportView'
import { bindDockScene } from './study/dockScene'
import { tourViews } from './scene/sceneSelection'
import { bindSceneControls } from './scene/sceneControls'
import { selectRoute } from './tour/routeSelection'
import { createPlayback, type Playback } from './tour/playback'
import { createCameraState } from './camera/cameraState'
import { bindCameraControls } from './camera/cameraControls'
import { createAdaptiveResolution } from './comparison/adaptiveResolution'
import { createComparisonReport } from './comparison/comparisonReport'
import type { CityRenderer, Engine, Frame } from './rendering/renderer'
import './style.css'
import '../dock-materials/style.css'

function element<T extends HTMLElement>(selector: string): T {
  return document.querySelector<T>(selector)!
}
// 视口
const viewport = element('#viewport')
// 绑定页面加载状态元素
const status = element<HTMLOutputElement>('#status')
// 绑定观察机位选择下拉菜单
const view = element<HTMLSelectElement>('#view')
// 绑定场景描述
const description = element('#description')
// 截图
const capture = element<HTMLButtonElement>('#capture')
// 导出
const exportButton = element<HTMLButtonElement>('#export')
const retry = element<HTMLButtonElement>('#retry')
const play = element<HTMLButtonElement>('#play')
// 步行
const manual = element<HTMLButtonElement>('#manual')
// 相机操作控件
const cameraControls = element<HTMLFieldSetElement>('#camera-controls')
// 傍晚
const dusk = element<HTMLInputElement>('#dusk')
// 反射/倒影/反思
const reflection = element<HTMLInputElement>('#reflection')
// 延迟
const delay = element<HTMLInputElement>('#delay')
// 增强
const enhanced = element<HTMLInputElement>('#enhanced')
// 压力
const pressure = element<HTMLInputElement>('#pressure')
// 全景
const panorama = element<HTMLInputElement>('#panorama')
// 采样
const hd = element<HTMLInputElement>('#hd')
// 自适应
const adaptive = element<HTMLInputElement>('#adaptive')
const query = new URLSearchParams(location.search)
// 夜间灯光
const nightLights = element<HTMLInputElement>('#night-lights')
nightLights.checked = query.get('nightLights') !== '0'
// 天空时钟
const clock = element<HTMLFieldSetElement>('#sky-clock')
// 天空时间输入框
const skyTime = element<HTMLInputElement>('#sky-time')
// 天空读数
const readout = element<HTMLOutputElement>('#sky-readout')
// 预置
const presets = Array.from(clock.querySelectorAll<HTMLButtonElement>('button[data-minute]'))
const requestedTime = query.get('time')
skyTime.value = requestedTime && /^([01]\d|2[0-3]):[0-5]\d$/.test(requestedTime)
  ? String(Number(requestedTime.slice(0, 2)) * 60 + Number(requestedTime.slice(3)))
  : query.get('daylight') === '1' ? '765' : '1060'

// 世界
const world = element<HTMLInputElement>('#world')
world.checked = query.get('world') === '1'
// 地理
const geographic = () => example === 'tour' && world.checked && !pressure.checked
// 引擎
const requestedEngine = query.get('engine')
const hangzhouSandbox = query.get('scene') === 'hangzhou' && query.get('mode') === 'sandbox'
const initialEngine: Engine = hangzhouSandbox ? 'hybrid' : requestedEngine === 'three' || requestedEngine === 'hybrid' ? requestedEngine : 'cesium'
// 场景
const requestedExample = query.get('scene')
const example = 'tour'
let region: 'harbor' | 'hangzhou' = 'harbor'
let hangzhou: ReturnType<typeof import('./hangzhou/main').createHangzhou> | undefined
const camera = createCameraState(tourViews(false, initialEngine)[0])
let renderer: CityRenderer | undefined
let controller: AbortController | undefined
let animation = 0
const report = createComparisonReport()
const tour = createPlayback()
let frame: Frame | undefined
let loadingAt = 0
let evidence: ReturnType<typeof collect> | undefined
const resolution = createAdaptiveResolution()
let lastTick = 0
let lastStatus = ''
// 按当前漫游选项选择路线，播放、分段统计和导出共用这套关键帧。
function routeStops() {
  return selectRoute(pressure.checked, panorama.checked)
}
const supportsReflection = () => true
const defaultEngine = () => scene.engine === 'hybrid' ? 'cesium' : scene.engine

function show(message: string) {
  if (message === lastStatus) return
  status.value = message
  lastStatus = message
}

/**
 * 开始手动模式的函数
 * 用于切换到手动操作模式，根据当前状态决定是否允许切换
 * @returns {boolean} 返回布尔值表示是否成功切换到手动模式
 */
function beginManual() {
  // 如果当前不是'tour'模式或者渲染器不存在，则不允许切换到手动模式
  if (example !== 'tour' || !renderer) return false
  // 如果已经是手动模式，则直接返回true
  if (camera.manual) return true

  // 切换到手动模式的相关操作
  scene.useCurrentView()      // 使用当前视图
  playback.stop()       // 重置播放状态
  evidence = undefined  // 清除证据
  showSummary(evidence)         // 显示摘要
  report.resetFixedSamples()   // 重置固定样本
  setManual(true)       // 设置为手动模式
  return true           // 返回表示成功切换到手动模式
}

/**
 * 重置播放状态和相关控件功能的函数
 * 当需要重新开始或重置播放时调用此函数
 */
// 把当前加载、渲染和交互采样汇总成可导出的对比记录。
function collect(run?: Playback) {
  return report.snapshot({
    canvas: renderer?.canvas,
    geographic: geographic(),
    routeName: pressure.checked ? '多街区' : panorama.checked ? '全城巡游' : '港湾街',
    engine: scene.engine,
    delay: delay.checked,
    lighting: geographic() ? readout.value : dusk.checked ? 'dusk' : 'daylight',
    nightLights: geographic() && nightLights.checked,
    reflection: supportsReflection() && reflection.checked,
    enhanced: enhanced.checked,
    pressure: pressure.checked,
    walking: camera.walking,
    adaptive: adaptive.checked,
    scaleChanges: resolution.changes,
    view: view.selectedOptions[0]?.text ?? null,
    pose: camera.pose,
    frame,
    routeStops,
  }, run)
}

// 在相同的页面层记录各引擎的可见内容、首帧耗时和逐段播放数据。
function observeFrame(now: number, segment: number) {
  if (!renderer) return
  frame = renderer.draw(camera.pose)
  viewport.dataset.engine = frame.handoff?.engine ?? defaultEngine()
  const names = frame.content.join(',')
  if (viewport.dataset.content !== names) viewport.dataset.content = names
  if (report.observeFrame(frame, now, segment, scene.engine, camera.manual, tour.current)) {
    capture.disabled = false
    exportButton.disabled = false
    play.disabled = false
    manual.disabled = false
    cameraControls.disabled = false
  }
  retry.hidden = !frame.failures.length
}

// 路线回放和手动导航共同更新 camera.pose，渲染器只接收最终相机姿态。
function tick(now: number) {
  if (!renderer) return
  const routeFrame = tour.current ? tour.sample(routeStops(), now) : undefined
  if (routeFrame) {
    camera.pose = routeFrame.pose
  } else if (camera.manual) {
    navigation.tick(now - lastTick)
  }
  // 按时间窗口估算帧率，低帧率时降分辨率，达到较高阈值后再升回。
  if (lastTick && example === 'tour' && adaptive.checked) {
    const next = resolution.observe(now, now - lastTick, loadingAt)
    if (next !== undefined) renderer.scale(next)
  }
  lastTick = now
  try {
    observeFrame(now, routeFrame?.segment ?? 0)
  } catch (error) {
    fail(error)
    return
  }
  const failed = frame?.failures.length ?? 0
  if (routeFrame?.done) {
    evidence = collect(tour.current)
    playback.stop()
    showSummary(evidence)
  }
  const caption = tour.current && routeFrame ? routeStops()[routeFrame.segment + 1].label
    : evidence ? '路线回放完成'
      : camera.manual ? camera.walking ? '步行' : '地图浏览'
        : view.selectedOptions[0]?.text ?? '当前机位'
  if (failed) show(`${caption} · ${failed} 个资源加载失败`)
  else if (report.ready) show(caption)
  animation = requestAnimationFrame(tick)
}

function release() {
  hangzhou?.release()
  navigation.reset()
  controller?.abort()
  renderer?.dispose()
  renderer = undefined
  cancelAnimationFrame(animation)
}

function fail(error: unknown) {
  console.error(error)
  release()
  playback.stop()
  setManual(false)
  setWalking(false)
  capture.disabled = true
  exportButton.disabled = true
  play.disabled = true
  manual.disabled = true
  cameraControls.disabled = true
  retry.hidden = false
  show('场景加载失败，请重试。')
}

// 每次换场景或引擎都开启一轮独立加载，取消上轮请求并重置对比采样。
async function load() {
  if (region === 'hangzhou') {
    await hangzhou?.load()
    return
  }
  release()
  playback.stop()
  const request = new AbortController()
  controller = request
  retry.hidden = true
  capture.disabled = true
  exportButton.disabled = true
  play.disabled = true
  manual.disabled = true
  cameraControls.disabled = true
  reflection.disabled = !supportsReflection()
  element('#reflection-note').hidden = supportsReflection()
  viewport.dataset.hd = String(example === 'tour' && hd.checked)
  viewport.dataset.content = ''
  evidence = undefined
  showSummary(evidence)
  frame = undefined
  loadingAt = performance.now()
  resolution.reset(loadingAt)
  lastTick = 0
  report.reset(loadingAt)
  performance.setResourceTimingBufferSize(2000)
  show('正在加载场景…')
  try {
    const adapter = scene.engine === 'cesium' ? await import('./rendering/cesium/cesiumRenderer')
      : scene.engine === 'three' ? await import('./rendering/three/threeRenderer') : await import('./rendering/hybridRenderer')
    request.signal.throwIfAborted()
    const created = await adapter.createRenderer(viewport, {
      example,
      world: geographic(),
      delay: example === 'tour' && delay.checked,
      pressure: example === 'tour' && pressure.checked,
      hd: example === 'tour' && hd.checked,
      recording: query.get('record') === '1',
    }, request.signal)
    // 动态导入和创建期间可能又切了场景，迟到的实例立即释放。
    if (request.signal.aborted) {
      created.dispose()
      return
    }
    renderer = created
    renderer.nightLights?.(geographic() && nightLights.checked)
    lighting.apply()
    renderer.reflection(supportsReflection() && reflection.checked)
    renderer.enhance?.(example === 'tour' && enhanced.checked)
    animation = requestAnimationFrame(tick)
  } catch (error) {
    if (!request.signal.aborted) fail(error)
  }
}

const scene = bindSceneControls({
  viewport,
  view,
  description,
  world,
  pressure,
  panorama,
  clock,
}, camera, query, initialEngine, geographic, {
  load,
  beforeSelect() {
    playback.stop()
    setManual(false)
    setWalking(false)
    evidence = undefined
    showSummary(evidence)
  },
  inspect: () => report.inspect(),
  isHangzhou: () => region === 'hangzhou',
  selectHangzhouView: () => hangzhou?.preset(),
})

const lighting = bindLightingControls({
  dusk,
  nightLights,
  skyTime,
  readout,
  presets,
}, geographic, () => renderer, () => {
  evidence = undefined
  showSummary(evidence)
  report.resetFixedSamples()
})
// 反思
reflection.addEventListener('change', () => {
  renderer?.reflection(reflection.checked)
  evidence = undefined
  showSummary(evidence)
  report.resetFixedSamples()
})
// 增强
enhanced.checked = query.get('enhanced') === '1'
enhanced.addEventListener('change', () => {
  renderer?.enhance?.(enhanced.checked)
  evidence = undefined
  showSummary(evidence)
  report.resetFixedSamples()
})
// 压力
pressure.checked = query.get('pressure') === '1'

// 世界
world.addEventListener('change', () => {
  setWalking(false)
  scene.configure()
  void load()
})

// 全景
panorama.checked = query.get('panorama') !== '0'
panorama.addEventListener('change', () => {
  evidence = undefined
  showSummary(evidence)
})
// 压力
pressure.addEventListener('change', () => {
  setWalking(false)
  scene.configure()
  void load()
})
hd.checked = query.get('hd') === '1'
hd.addEventListener('change', () => void load())
adaptive.checked = query.get('adaptive') === '1'
adaptive.addEventListener('change', () => {
  resolution.reset(performance.now())
  renderer?.scale(1)
  evidence = undefined
  showSummary(evidence)
  report.resetFixedSamples()
})
dusk.checked = example === 'tour' && query.get('daylight') !== '1'
reflection.checked = query.get('reflection') === '1'
delay.checked = query.get('delay') === '1'
delay.addEventListener('change', () => void load())
retry.addEventListener('click', () => void load())
const playback = bindPlaybackControls({
  play,
  dusk,
  clock,
  reflection,
  enhanced,
  pressure,
  panorama,
  hd,
  view,
}, camera, tour, {
  ready: () => Boolean(renderer),
  useCurrentView: () => scene.useCurrentView(),
  beforeStart() {
    setManual(false)
    setWalking(false)
    evidence = undefined
    showSummary(evidence)
  },
  resetSamples: () => report.resetFixedSamples(),
  routeStops,
})

const navigation = bindCameraControls(viewport, manual, cameraControls, camera, {
  beginManual,
  geographic,
  engine: () => scene.engine,
  pressure: () => pressure.checked,
  recordInteraction: () => report.recordInteraction(),
})
const { setManual, setWalking } = navigation

capture.addEventListener('click', () => {
  if (region === 'hangzhou') { hangzhou?.capture(); return }
  if (!renderer) return
  try {
    renderer.draw(camera.pose)
    renderer.canvas.toBlob(blob => {
      if (blob) download(blob, `harbor-${example}-${scene.engine}-${view.value}.png`)
    })
  } catch (error) {
    fail(error)
  }
})
exportButton.addEventListener('click', () => {
  if (region === 'hangzhou') { hangzhou?.exportData(); return }
  const data = JSON.stringify(evidence ?? collect(), null, 2)
  download(new Blob([data], { type: 'application/json' }), `harbor-${example}-${scene.engine}.json`)
})

let dockActive = false
const dock = bindDockScene(() => {
  dockActive = true
  release()
  playback.stop()
  setManual(false)
  setWalking(false)
}, () => { dockActive = false; void load() })

addEventListener('pagehide', event => {
  if (!event.persisted) {
    dock.dispose()
    release()
    hangzhou?.dispose()
  }
})

scene.configure()
async function selectHangzhou() {
  if (region === 'hangzhou') return
  release()
  playback.stop()
  setManual(false)
  setWalking(false)
  region = 'hangzhou'
  element('#lighting-controls').hidden = true
  element('#tour-controls').hidden = true
  element('#hangzhou-layers').hidden = false
  element<HTMLButtonElement>('#select-hangzhou').setAttribute('aria-pressed', 'true')
  description.textContent = '浏览杭州建筑与道路。'
  document.querySelector('h1')!.textContent = '杭州'
  document.title = '杭州 · 城市渲染对照'
  if (hangzhouSandbox) {
    document.title = '杭州 · 滨江城市沙盘'
    viewport.closest('.city-study')?.classList.add('hz-sandbox')
  }
  element('#close-dock').textContent = '返回城市漫游'
  view.replaceChildren(new Option('全城鸟瞰', 'overview'), new Option('建筑近景', 'building'), new Option('水岸近景', 'water'), new Option('天空与天气', 'sky'), new Option('地球 · 杭州', 'globe'))
  if (hangzhouSandbox) view.replaceChildren(new Option('滨江鸟瞰', 'overview'), new Option('滨江近景', 'river'), new Option('地标近景', 'landmark'), new Option('园区鸟瞰', 'district'), new Option('园区街道', 'street'))
  view.value = query.get('view') ?? 'overview'
  show(hangzhouSandbox ? '正在加载城市…' : '正在加载杭州…')
  const { createHangzhou } = await import('./hangzhou/main')
  if (region !== 'hangzhou') return
  hangzhou = createHangzhou(viewport, status, view, retry, () => scene.engine, hangzhouSandbox)
  capture.disabled = false
  exportButton.disabled = false
  if (!dockActive) await hangzhou.load()
}
element('#select-hangzhou').addEventListener('click', () => void selectHangzhou())
if (requestedExample === 'dock') void dock.open()
else if (requestedExample === 'hangzhou' || document.querySelector('.hz-sandbox')) void selectHangzhou()
else void load()
