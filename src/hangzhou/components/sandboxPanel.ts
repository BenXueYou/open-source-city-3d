import { Vector3, type PerspectiveCamera } from 'three'
import type { SandboxWeather } from '../rendering/environment'
import { yuhang, type SandboxSite, type SandboxView } from '../scene/sandboxSite'
import './sandboxPanel.css'

export type SandboxLayer = 'buildings' | 'roads' | 'water' | 'greenery' | 'traffic' | 'landmarks'

const icons = {
  buildings: 'M3 21V8l8-5v18M11 9h9v12M1 21h22M7 10v1m0 4v1m8-3h1m-1 4h1',
  roads: 'M3 21 8 3m8 0 5 18M12 4v3m0 4v3m0 4v3',
  water: 'M2 7q2.5-3 5 0t5 0 5 0 5 0M2 12q2.5-3 5 0t5 0 5 0 5 0M2 17q2.5-3 5 0t5 0 5 0 5 0',
  greenery: 'M5 18C1 5 14 7 21 3c0 12-5 18-15 15M3 21l12-11',
  traffic: 'M3 16v-5l3-6h12l3 6v6H3zm0-6h18M6 14h2m8 0h2M5 17v3m14-3v3',
  landmarks: 'M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 1 1 14 0M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  orbit: 'm2 9 10-6 10 6-10 6zM2 14l10 6 10-6',
  walk: 'M16 4a2 2 0 1 1-4 0 2 2 0 1 1 4 0M5 13l2-4 5-1 4 5h4m-8-5-2 6 5 3 2 5M10 14l-2 5-4 2',
  capture: 'M3 7h4l2-3h6l2 3h4v13H3zM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  back: 'M10 5l-7 7 7 7M3 12h18',
}

function icon(name: keyof typeof icons) {
  return `<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[name]}"/></svg>`
}

export function createSandboxPanel(host: HTMLElement, site: SandboxSite, actions: {
  view: (view: SandboxView) => void
  walk: (active: boolean) => void
  focus: (index: number) => void
  layer: (layer: SandboxLayer, active: boolean) => void
  environment: (value: SandboxWeather) => void
  capture: () => void
}) {
  const element = document.createElement('div')
  const isYuhang = site === yuhang
  element.className = 'hz-sandbox-panel'
  element.innerHTML = `
    <header class="hz-sandbox-heading">
      <svg aria-hidden="true" viewBox="0 0 44 44" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M5 29V15l8-4v16m5-1V6l8-3v24m5 0V13l8 4v11"/>
        <path stroke="#94e4d6" d="M2 33q9-5 20-1t20-1M2 39q9-5 20-1t20-1"/>
      </svg>
      <div><h1>${site.title}</h1><p>${site.subtitle}</p></div>
    </header>
    <div class="hz-sandbox-mode" role="group" aria-label="浏览模式">
      <button type="button" data-mode="orbit" aria-pressed="true">${icon('orbit')}沙盘</button>
      <button type="button" data-mode="walk" aria-pressed="false" disabled>${icon('walk')}漫游</button>
    </div>
    <aside class="hz-sandbox-controls" aria-label="场景设置">
      <a class="hz-switch" href="?scene=hangzhou&amp;mode=sandbox${isYuhang ? '' : '&amp;district=yuhang'}">${isYuhang ? '钱江新城' : '余杭 · 海创园'} <span aria-hidden="true">⇄</span></a>
      <label class="hz-sandbox-field" for="hz-sandbox-view">观察机位<select id="hz-sandbox-view" data-view></select></label>
      <details open><summary>图层</summary><div class="hz-sandbox-layers"></div></details>
      <label class="hz-sandbox-field" for="hz-sandbox-weather">天气<select id="hz-sandbox-weather" data-weather><option value="clear">晴</option><option value="overcast">阴</option><option value="rain">雨</option></select></label>
    </aside>
    ${isYuhang ? `<div class="hz-traffic-key"><strong>模拟路况</strong><span>畅通</span><span>缓行</span><span>拥堵</span></div>
    <a class="hz-map-source" target="_blank" rel="noopener" href="https://www.openstreetmap.org/copyright">© OpenStreetMap 贡献者 · ODbL · 绿地参考 Esri 影像</a>` : ''}
    <div class="hz-sandbox-labels"></div>
    <section class="hz-sandbox-detail" aria-label="地标详情" hidden>
      <button type="button" data-close aria-label="关闭地标详情">×</button>
      <h2></h2><p></p><button type="button" data-focus>查看位置</button>
    </section>
    <div class="hz-sandbox-actions"><button type="button" data-capture>${icon('capture')}截图</button><a href="?scene=hangzhou">${icon('back')}返回地图</a></div>
    <footer class="hz-sandbox-clock">
      <label for="hz-sandbox-time">北京时间<output for="hz-sandbox-time">15:55</output></label>
      <div class="hz-sandbox-dial">
        <input id="hz-sandbox-time" type="range" min="0" max="1440" step="1" value="${site.minutes}" />
        <div aria-hidden="true"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>
      </div>
    </footer>
    <p class="hz-sandbox-walk-help" hidden>WASD 或方向键移动 · 拖动环顾 · Esc 返回沙盘</p>
  `
  host.append(element)
  const get = <T extends HTMLElement>(selector: string) => element.querySelector<T>(selector)!
  const orbit = get<HTMLButtonElement>('[data-mode="orbit"]')
  const walk = get<HTMLButtonElement>('[data-mode="walk"]')
  const view = get<HTMLSelectElement>('[data-view]')
  const weather = get<HTMLSelectElement>('[data-weather]')
  const time = get<HTMLInputElement>('#hz-sandbox-time')
  const detail = get('.hz-sandbox-detail')
  const close = get<HTMLButtonElement>('[data-close]')
  const labels = get('.hz-sandbox-labels')
  const controls = get('.hz-sandbox-controls')
  if (isYuhang && matchMedia('(max-width: 680px)').matches) get<HTMLDetailsElement>('details').open = false
  const help = get('.hz-sandbox-walk-help')
  const readout = get<HTMLOutputElement>('output')
  let selected: number | undefined
  let showLabels = true
  let walking = false
  const projected = new Vector3()
  const cameraSpace = new Vector3()
  const placed: { x: number; y: number }[] = []
  const legend = element.querySelector<HTMLElement>('.hz-traffic-key')
  const hiddenLayers = new Set<SandboxLayer>()
  for (const [key, config] of Object.entries(site.views)) view.add(new Option(config.name, key))
  const layerOptions: [SandboxLayer, string][] = [
    ['buildings', '建筑'], ['roads', '道路'], ['water', '水系'],
    ['greenery', '城市绿化'], ['traffic', isYuhang ? '地面路况' : '模拟车流'], ['landmarks', '地标标注'],
  ]
  layerOptions.forEach(([key, text]) => {
    const label = document.createElement('label')
    const check = document.createElement('input')
    check.type = 'checkbox'
    check.checked = true
    check.addEventListener('change', () => {
      if (check.checked) hiddenLayers.delete(key)
      else hiddenLayers.add(key)
      if (legend) legend.hidden = hiddenLayers.has('traffic') || hiddenLayers.has('roads')
      if (key === 'landmarks') {
        showLabels = check.checked
        labels.hidden = !showLabels || walking
        if (!showLabels) closeDetail(false)
      }
      actions.layer(key, check.checked)
    })
    label.innerHTML = icon(key)
    label.append(text, check)
    get('.hz-sandbox-layers').append(label)
  })

  function closeDetail(restoreFocus: boolean) {
    if (selected === undefined) return
    const button = markers[selected].button
    button.removeAttribute('aria-current')
    detail.hidden = true
    selected = undefined
    if (restoreFocus) (button.hidden ? view : button).focus()
  }
  const markers = site.landmarks.map(({ id, name, description, anchor, regional }, index) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.innerHTML = icon(id === 'riverfront' ? 'greenery' : 'landmarks')
    button.append(id === 'park' ? '海创园' : name)
    button.hidden = true
    button.addEventListener('click', () => {
      closeDetail(false)
      selected = index
      button.setAttribute('aria-current', 'true')
      get('h2').textContent = name
      get('.hz-sandbox-detail p').textContent = description
      detail.hidden = false
      close.focus()
    })
    labels.append(button)
    return { button, anchor: new Vector3(...anchor), regional }
  })
  close.addEventListener('click', () => closeDetail(true))
  get('[data-focus]').addEventListener('click', () => { if (selected !== undefined) actions.focus(selected) })
  get('[data-capture]').addEventListener('click', actions.capture)
  orbit.addEventListener('click', () => actions.walk(false))
  walk.addEventListener('click', () => actions.walk(true))
  view.addEventListener('change', () => {
    if (isYuhang) closeDetail(false)
    actions.view(view.value as SandboxView)
  })

  function settings(): SandboxWeather {
    return { minutes: Number(time.value) % 1440, conditions: weather.value as SandboxWeather['conditions'] }
  }
  function updateClock() {
    const { minutes } = settings()
    readout.value = String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0')
    time.setAttribute('aria-valuetext', readout.value)
  }
  function syncEnvironment() {
    updateClock()
    actions.environment(settings())
  }
  time.addEventListener('input', syncEnvironment)
  weather.addEventListener('change', syncEnvironment)
  updateClock()
  return {
    settings,
    ready(active: boolean) { walk.disabled = !active },
    setWalking(active: boolean) {
      walking = active
      labels.hidden = active || !showLabels
      orbit.setAttribute('aria-pressed', String(!active))
      walk.setAttribute('aria-pressed', String(active))
      help.hidden = !active
      if (active) closeDetail(false)
    },
    focusOrbit() { orbit.focus() },
    update(camera: PerspectiveCamera, width: number, height: number) {
      placed.length = 0
      const panel = controls.getBoundingClientRect()
      markers.forEach(({ button, anchor, regional }) => {
        projected.copy(anchor).project(camera)
        cameraSpace.copy(anchor).applyMatrix4(camera.matrixWorldInverse)
        const x = (projected.x + 1) * width / 2
        const y = (1 - projected.y) * height / 2
        const besidePanel = y > panel.top && y < panel.bottom + 48 && x < panel.right + 80
        const shown = showLabels && !walking && (!regional || camera.position.y > 560) && cameraSpace.z < 0 && projected.z < 1
          && x > 70 && x < width - 70 && y > 107 && y < height - 22
          && !(besidePanel && (x < panel.right + 5 || x + 145 > width))
          && !(y > height - 85 && Math.abs(x - width / 2) < Math.min(310, width * .43))
          && !placed.some(point => Math.abs(point.x - x) < 150 && Math.abs(point.y - y) < 40)
        button.hidden = !shown
        if (!shown) return
        placed.push({ x, y })
        button.classList.toggle('hz-label-start', besidePanel)
        button.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(var(--offset, -50%), -105%)`
      })
    },
    dispose() { element.remove() },
  }
}
