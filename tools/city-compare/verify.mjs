import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'

const source = process.env.CITY_PLAYWRIGHT_MODULE
const { chromium } = await import(source ? pathToFileURL(resolve(source)).href : 'playwright')
const mode = process.argv[2] ?? 'views'
const output = resolve(process.argv[3] ?? 'dist/city-compare-evidence')
const base = process.env.CITY_BASE_URL ?? 'http://127.0.0.1:4176'
const browser = await chromium.launch({
  executablePath: process.env.CITY_CHROMIUM,
  args: process.env.CITY_HARDWARE === '1' ? ['--enable-gpu'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
const viewport = { width: 1280, height: 900 }
await mkdir(output, { recursive: true })

function entry(engine, example, delayed = false) {
  const params = new URLSearchParams({ engine, scene: example })
  if (delayed) params.set('delay', '1')
  if (example === 'tour') {
    params.set('panorama', '0')
    for (const name of ['hd', 'enhanced', 'reflection', 'pressure', 'adaptive', 'panorama']) {
      if (process.env[`CITY_${name.toUpperCase()}`] === '1') params.set(name, '1')
    }
    if (mode === 'arrivals') params.set('record', '1')
  }
  return `${base}/city-compare.html?${params}`
}

async function context() {
  return browser.newContext({ viewport, acceptDownloads: true })
}

async function open(page, engine, example, delayed = false) {
  await page.goto(entry(engine, example, delayed))
  await ready(page)
}

async function ready(page) {
  await page.locator('#capture:enabled').waitFor({ timeout: 25000 })
  assert.ok(await page.locator('#viewport canvas:visible').count() >= 1)
  assert.equal(await page.locator('#retry').isVisible(), false)
}

async function sample(page, name) {
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: '下载采样数据' }).click()
  const download = await downloading
  const stream = await download.createReadStream()
  let json = ''
  for await (const chunk of stream) json += chunk.toString()
  const data = JSON.parse(json)
  if (/(cold|warm|return|weak-network|detail-delay)/.test(name)) assert.equal(data.segments.length, data.pressure ? 19 : 6)
  await writeFile(join(output, `${name}.json`), JSON.stringify(data, null, 2) + '\n')
  return data
}

async function screenshot(page, name) {
  await page.locator('#viewport').screenshot({ path: join(output, `${name}.png`), animations: 'disabled' })
}

async function selectView(page, label) {
  await page.getByRole('combobox', { name: '观察机位' }).selectOption({ label })
  await page.waitForFunction(value => document.querySelector('#status').textContent === value, label)
}

async function recordRoute(page, filepath) {
  const url = new URL(page.url())
  url.searchParams.set('record', '1')
  await page.goto(url.href)
  await ready(page)
  await page.evaluate(() => {
    const stage = document.querySelector('#viewport')
    const canvas = document.createElement('canvas')
    const first = stage.querySelector('canvas')
    canvas.width = first.width
    canvas.height = first.height
    const pixels = canvas.getContext('2d')
    const copyFrame = () => {
      const current = [...stage.querySelectorAll('canvas')].find(item => getComputedStyle(item).visibility === 'visible')
      if (current) pixels.drawImage(current, 0, 0, canvas.width, canvas.height)
    }
    copyFrame()
    const timer = setInterval(copyFrame, 1000 / 24)
    const stream = canvas.captureStream(24)
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' })
    const chunks = []
    recorder.ondataavailable = ({ data }) => chunks.push(data)
    window.cityRouteRecording = { recorder, stream, chunks, timer }
    recorder.start()
  })
  await playRoute(page)
  const data = await page.evaluate(() => new Promise(resolve => {
    const { recorder, stream, chunks, timer } = window.cityRouteRecording
    clearInterval(timer)
    recorder.onstop = async () => {
      stream.getTracks().forEach(track => track.stop())
      const blob = new Blob(chunks, { type: 'video/webm' })
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result.split(',')[1])
      reader.readAsDataURL(blob)
    }
    recorder.stop()
  }))
  await writeFile(filepath, Buffer.from(data, 'base64'))
}

async function playRoute(page) {
  await page.getByRole('button', { name: '回放路线' }).click()
  const stop = page.getByRole('button', { name: '停止回放' })
  await stop.waitFor({ state: 'visible' })
  await stop.waitFor({ state: 'hidden', timeout: 105000 })
  await page.waitForFunction(() => document.querySelector('#status').textContent.startsWith('路线回放完成'))
}

async function verifyViews(engine) {
  const session = await context()
  try {
    const page = await session.newPage()
    const shaderErrors = []
    page.on('pageerror', error => console.error(page.url(), error))
    page.on('console', message => {
      if (message.type() !== 'error') return
      const detail = message.text()
      if (detail.includes('Shader Error')) shaderErrors.push(detail)
      console.error(page.url(), detail)
    })
    await open(page, engine, 'tour')
    assert.equal(await page.getByRole('button', { name: '街角材质' }).count(), 0)
    assert.equal(await page.getByRole('button', { name: '双街段模型' }).count(), 0)
    await screenshot(page, `${engine}-tour-overview`)
    await selectView(page, '水洼')
    await page.waitForFunction(() => document.querySelector('#viewport').dataset.content.includes('west.glb'))
    await page.getByRole('checkbox', { name: '傍晚光照' }).check()
    const tourDusk = await sample(page, `${engine}-tour-dusk`)
    assert.equal(tourDusk.lighting, 'dusk')
    if (engine === 'three') {
      await page.getByRole('checkbox', { name: '水洼反射' }).check()
      const tourReflection = await sample(page, 'three-tour-dusk-reflection')
      assert.equal(tourReflection.reflection, true)
      assert.ok(tourReflection.drawCalls > tourDusk.drawCalls)
      assert.deepEqual(shaderErrors, [])
    }
    await screenshot(page, `${engine}-tour-dusk`)
    await page.getByRole('button', { name: '步行', exact: true }).click()
    const before = await sample(page, `${engine}-manual-before`)
    await page.locator('#viewport').focus()
    await page.keyboard.down('ArrowUp')
    await page.waitForTimeout(500)
    await page.keyboard.up('ArrowUp')
    await page.keyboard.down('j')
    await page.waitForTimeout(300)
    await page.keyboard.up('j')
    const after = await sample(page, `${engine}-manual-after`)
    assert.notDeepEqual(after.pose.position, before.pose.position)
    assert.ok(Math.abs(after.pose.position[1] - before.pose.position[1]) < 6)
    assert.ok(after.pose.heading < before.pose.heading)
    await page.getByRole('button', { name: '退出步行' }).click()
    console.log(`${engine}: tour lighting, reflection and manual movement verified`)
  } finally {
    await session.close()
  }
}

async function verifyRoutes(engine, includeCache) {
  for (let iteration = 1; includeCache && iteration <= 3; iteration++) {
    const session = await context()
    try {
      const page = await session.newPage()
      await open(page, engine, 'tour')
      await playRoute(page)
      await sample(page, `${engine}-cold-${iteration}`)
      await page.reload()
      await ready(page)
      await playRoute(page)
      await sample(page, `${engine}-warm-${iteration}`)
      console.log(`${engine}: cold/warm pair ${iteration}`)
    } finally {
      await session.close()
    }
  }
  const session = await context()
  try {
    const page = await session.newPage()
    await open(page, engine, 'tour')
    for (let iteration = 1; iteration <= 3; iteration++) {
      await playRoute(page)
      await sample(page, `${engine}-return-${iteration}`)
      console.log(`${engine}: return ${iteration}`)
    }
    await recordRoute(page, join(output, `${engine}-route.webm`))
    const cdp = await session.newCDPSession(page)
    await cdp.send('Network.enable')
    await cdp.send('Network.clearBrowserCache')
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 80,
      downloadThroughput: 2500000,
      uploadThroughput: 2500000,
    })
    await open(page, engine, 'tour')
    await playRoute(page)
    await sample(page, `${engine}-weak-network`)
    await cdp.detach()
  } finally {
    await session.close()
  }
  await verifyDelayedRoute(engine)
}

async function verifyDelayedRoute(engine) {
  const delayed = await context()
  try {
    const page = await delayed.newPage()
    await open(page, engine, 'tour', true)
    await selectView(page, '门洞侧壁')
    await page.waitForFunction(() => document.querySelector('#viewport').dataset.content.includes('coarse.glb'))
    await screenshot(page, `${engine}-coarse-during-delay`)
    await page.waitForFunction(() => document.querySelector('#viewport').dataset.content.includes('west.glb'))
    await screenshot(page, `${engine}-detail-after-delay`)
    await page.reload()
    await ready(page)
    await page.getByRole('checkbox', { name: '傍晚光照' }).check()
    if (engine === 'three') await page.getByRole('checkbox', { name: '水洼反射' }).check()
    await playRoute(page)
    const data = await sample(page, `${engine}-detail-delay`)
    assert.equal(data.lighting, 'dusk')
    assert.equal(data.reflection, engine === 'three')
    assert.ok(data.visibleContent.includes('east.glb'))
    assert.ok(data.visibleContent.includes('coarse.glb'))
    assert.ok(data.visibleContent.includes('west.glb'))
    assert.ok(data.resources.some(item => item.url.includes('detailDelay=3000') && item.ms >= 2950))
    const overlap = data.transitions.filter(({ visible }) =>
      visible.includes('coarse.glb') && visible.some(name => /^(east|west)\.glb$/.test(name)))
    assert.equal(overlap.length, 0, `${engine} replaced the street without rendering both layers together`)
    console.log(`${engine}: demonstration delay and route evidence saved`)
  } finally {
    await delayed.close()
  }
}

async function arrival(page, label, region) {
  return page.evaluate(async ({ label, region }) => {
    const stage = document.querySelector('#viewport')
    const target = document.createElement('canvas')
    target.width = 96
    target.height = 64
    const pixels = target.getContext('2d', { willReadFrequently: true })
    const view = document.querySelector('#view')
    view.selectedIndex = Array.from(view.options).findIndex(option => option.textContent === label)
    const arrived = performance.now()
    view.dispatchEvent(new Event('change'))
    const frames = await new Promise(resolve => {
      const samples = []
      const timer = setInterval(() => {
        const now = performance.now()
        const source = [...stage.querySelectorAll('canvas')].find(canvas => getComputedStyle(canvas).visibility === 'visible')
        const [x, y, width, height] = region
        if (source) {
          pixels.drawImage(source, x * source.width, y * source.height, width * source.width, height * source.height, 0, 0, 96, 64)
          samples.push({
            ms: Math.round(now - arrived),
            hasDetail: stage.dataset.content.includes('west.glb'),
            rgba: pixels.getImageData(0, 0, 96, 64).data,
          })
        }
        if (now - arrived >= 4000) {
          clearInterval(timer)
          resolve(samples)
        }
      }, 1000 / 12)
    })
    if (frames.length < 3 || !frames.at(-1).hasDetail) return { label, clearMs: null, frames: frames.length }
    const reference = frames.at(-1).rgba
    const errors = frames.map(({ rgba }) => {
      let difference = 0
      for (let offset = 0; offset < rgba.length; offset += 4) {
        for (let channel = 0; channel < 3; channel++) {
          difference += Math.abs(rgba[offset + channel] - reference[offset + channel])
        }
      }
      return difference / (96 * 64 * 3)
    })
    const lastMismatch = errors.findLastIndex((error, index) => error > 2 || !frames[index].hasDetail)
    const clearMs = lastMismatch < frames.length - 2 ? frames[lastMismatch + 1].ms : null
    const frameGapMs = Math.max(...frames.slice(1).map((frame, index) => frame.ms - frames[index].ms))
    return { label, region, clearMs, frames: frames.length, frameGapMs }
  }, { label, region })
}

async function verifyArrivals(engine) {
  const result = { cold: [], warm: [] }
  for (const [label, name, region] of [
    ['门洞侧壁', 'entrance', [0.13, 0.09, 0.58, 0.78]],
    ['店招', 'sign', [0.24, 0.33, 0.53, 0.35]],
    ['路缘', 'curb', [0.33, 0.40, 0.61, 0.53]],
  ]) {
    const session = await context()
    try {
      const page = await session.newPage()
      await open(page, engine, 'tour')
      result.cold.push(await arrival(page, label, region))
      await page.waitForFunction(() => document.querySelector('#viewport').dataset.content.includes('west.glb'))
      await screenshot(page, `${engine}-arrival-${name}`)
      await page.reload()
      await ready(page)
      result.warm.push(await arrival(page, label, region))
    } finally {
      await session.close()
    }
  }
  for (const condition of ['cold', 'warm']) {
    const times = result[condition].map(item => item.clearMs)
    result[`${condition}WorstMs`] = times.includes(null) ? null : Math.max(...times)
  }
  await writeFile(join(output, `${engine}-arrivals.json`), JSON.stringify(result, null, 2) + '\n')
  console.log(`${engine}: visual arrival measurements saved`)
}

async function verifySharedCity(engine) {
  const session = await context()
  try {
    const page = await session.newPage()
    const errors = []
    const requests = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', request => requests.push(request.url()))
    await open(page, engine, 'tour')
    const viewport = page.locator('#viewport')
    const position = await viewport.boundingBox()
    assert.ok(position)
    assert.ok(requests.some(url => new URL(url).pathname.endsWith('/city.json')))
    await screenshot(page, `${engine}-city`)
    await page.locator('#view').selectOption({ label: '水洼' })
    await page.waitForFunction(expected => {
      const { content, engine: active } = document.querySelector('#viewport').dataset
      return content.includes('west.glb') && (expected !== 'hybrid' || active === 'three')
    }, engine, { timeout: 30000 })
    await screenshot(page, `${engine}-street`)
    const street = await sample(page, `${engine}-street`)
    assert.equal(street.engine, engine)
    await page.locator('#enhanced').check()
    await page.locator('#reflection').check()
    await screenshot(page, `${engine}-enhanced`)
    await page.getByRole('button', { name: '回放路线' }).click()
    await page.mouse.move(position.x + position.width / 2, position.y + position.height / 2)
    await page.mouse.wheel(0, -160)
    await page.waitForFunction(() => document.querySelector('#play').textContent === '回放路线')
    assert.equal(await viewport.getAttribute('data-manual'), 'true')
    await page.locator('#view').selectOption({ label: '城区鸟瞰' })
    if (engine === 'hybrid') {
      await page.waitForFunction(() => document.querySelector('#viewport').dataset.engine === 'cesium')
      await page.locator('#delay').check()
      await ready(page)
      const pending = page.waitForRequest(request => request.url().includes('detailDelay=3000'))
      await page.locator('#view').selectOption({ label: '水洼' })
      await pending
      await page.locator('#view').selectOption({ label: '城区鸟瞰' })
      await page.waitForTimeout(3200)
      assert.equal(await viewport.getAttribute('data-engine'), 'cesium')
      await page.locator('#delay').uncheck()
      await page.route('**/west.glb?detailDelay=3000', route => route.abort())
      await page.route('**/east.glb?detailDelay=3000', route => route.abort())
      await page.locator('#delay').check()
      await ready(page)
      await page.locator('#view').selectOption({ label: '水洼' })
      await page.locator('#retry:visible').waitFor({ timeout: 25000 })
      assert.equal(await viewport.getAttribute('data-engine'), 'cesium')
      await viewport.press('ArrowRight')
      await page.waitForFunction(() => document.querySelector('#viewport').dataset.manual === 'true')
      assert.ok(await viewport.getAttribute('data-content'))
      await sample(page, 'hybrid-fallback')
    }
    assert.deepEqual(errors, [])
    console.log(`${engine}: shared tiles, fixed views and manual takeover checked`)
  } finally {
    await session.close()
  }
}

async function verifyCityDistricts(engine) {
  const session = await context()
  try {
    const page = await session.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('response', response => {
      if (response.status() >= 400 && response.url().includes('/city-compare/')) errors.push(response.url())
    })
    await page.goto(`${base}/city-compare.html?engine=${engine}`)
    await ready(page)
    const select = page.getByRole('combobox', { name: '观察机位' })
    for (const [label, name, sector] of [
      ['城区鸟瞰', 'overview', null], ['滨海天际线', 'coast', null], ['西街 · 沿街商铺', 'shops', 10],
      ['东岸商务区', 'towers', null], ['中央公园', 'park', 6], ['南岸 · 游艇码头', 'marina', null],
      ['北区 · 林荫大道', 'avenue', 12], ['东区 · 街道路口', 'crossing', 13],
    ]) {
      await select.selectOption({ label })
      await page.waitForFunction(index => {
        const content = document.querySelector('#viewport').dataset.content
        return index === null ? /city-\d+-/.test(content) : content.includes(`city-${index}-street.glb`)
      }, sector, { timeout: 15000 })
      await page.waitForLoadState('networkidle')
      await screenshot(page, `${engine}-${name}`)
    }
    await page.getByRole('button', { name: '步行', exact: true }).click()
    if (engine === 'hybrid')
      await page.waitForFunction(() => document.querySelector('#viewport').dataset.engine === 'three')
    const current = await sample(page, `${engine}-east-walk`)
    assert.ok(current.pose.position[0] > 240 && current.pose.position[1] > 80)
    await page.getByRole('button', { name: '退出步行' }).click()
    assert.deepEqual(errors, [])
    console.log(`${engine}: eight city viewpoints and local walk verified`)
  } finally {
    await session.close()
  }
}

try {
  const requestedEngine = process.env.CITY_ENGINE
  const engines = requestedEngine ? [requestedEngine] : ['study', 'study-route', 'districts'].includes(mode) ? ['cesium', 'three', 'hybrid'] : ['cesium', 'three']
  for (const engine of engines) {
    if (mode === 'districts') await verifyCityDistricts(engine)
    else if (mode === 'study') await verifySharedCity(engine)
    else if (mode === 'study-route') {
      const session = await context()
      try {
        const page = await session.newPage()
        await open(page, engine, 'tour')
        if (process.env.CITY_VIDEO === '1') await recordRoute(page, join(output, `${engine}-route.webm`))
        else await playRoute(page)
        const data = await sample(page, `${engine}-route`)
        assert.ok(data.segments.length > 0)
        if (process.env.CITY_PANORAMA === '1') {
          assert.equal(data.segments.length, 14)
          assert.ok(data.visibleContent.includes('city-coast.glb'))
          assert.ok(data.visibleContent.filter(name => name.endsWith('-street.glb')).length >= 4)
          assert.deepEqual(data.failures, [])
        } else if (engine === 'hybrid' && process.env.CITY_PRESSURE !== '1') {
          assert.ok(data.handoffs.some(({ handoff }) => handoff.engine === 'three'))
          assert.equal(data.activeEngine, 'cesium')
        }
        console.log(`${engine}: ${data.segments.length} route segments sampled (${data.gpu ?? 'unknown GPU'})`)
      } finally {
        await session.close()
      }
    }
    else if (mode === 'views') await verifyViews(engine)
    else if (mode === 'route-delay') await verifyDelayedRoute(engine)
    else if (mode === 'routes' || mode === 'route-followups') await verifyRoutes(engine, mode === 'routes')
    else if (mode === 'arrivals') await verifyArrivals(engine)
    else throw new Error('Use study, study-route, views, routes, route-followups, route-delay or arrivals')
  }
} finally {
  await browser.close()
}
