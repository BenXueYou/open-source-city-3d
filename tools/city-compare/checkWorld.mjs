import { pathToFileURL } from 'node:url'
import { strict as assert } from 'node:assert'

const source = process.env.CITY_PLAYWRIGHT_MODULE
const { chromium } = await import(source ? pathToFileURL(source).href : 'playwright')
const browser = await chromium.launch({
  executablePath: process.env.CITY_CHROMIUM,
  args: ['--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage({ viewport: { width: 1080, height: 740 } })
  const errors = []
  const resources = new Set()
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) {
      console.log(message.text().slice(0, 650))
      errors.push(message.text())
    }
  })
  page.on('response', response => {
    if (response.ok() && response.url().includes('/tile/')) resources.add(new URL(response.url()).hostname)
  })
  const base = process.env.CITY_BASE_URL ?? 'http://127.0.0.1:4317'
  await page.goto(`${base}/city-compare.html?world=1&engine=hybrid&daylight=1`, { waitUntil: 'domcontentloaded', timeout: 90000 })
  const viewport = page.locator('#viewport')
  async function inspect(name, engine) {
    await page.waitForSelector(`#viewport[data-engine="${engine}"]`, { timeout: 45000 })
    await page.waitForTimeout(name === 'aerial' ? 14000 : 2300)
    console.log(name, (await viewport.getAttribute('data-content'))?.slice(0, 80), [...resources])
    if (process.env.CITY_OUTPUT) await viewport.screenshot({ path: `${process.env.CITY_OUTPUT}/${name}.png` })
    assert.deepEqual(errors, [])
  }
  await inspect('coast', 'three')
  await page.selectOption('#view', { label: '地球 · 东亚' })
  await inspect('earth', 'cesium')
  await viewport.hover()
  for (let step = 0; step < 14; step++) {
    await page.mouse.wheel(0, -200)
    await page.waitForTimeout(110)
  }
  await inspect('descent', 'three')
  for (let step = 0; step < 6; step++) {
    await page.mouse.wheel(0, 240)
    await page.waitForTimeout(110)
  }
  await inspect('ascent', 'cesium')
  await page.selectOption('#view', { label: '奥帆中心 · 滨海上空' })
  await inspect('aerial', 'cesium')
  await page.selectOption('#view', { label: '海上回望 · 滨水倒影' })
  await inspect('waterfront', 'three')
  await page.getByRole('button', { name: '日落', exact: true }).click()
  await inspect('sunset', 'three')
  await page.selectOption('#view', { label: '西望 · 落日航道' })
  await inspect('sun-disc', 'three')
  await page.getByRole('slider', { name: '北京时间' }).press('ArrowLeft')
  assert.equal(await page.locator('#sky-readout').innerText(), '17:35')
  await page.getByRole('button', { name: '蓝调', exact: true }).click()
  await inspect('blue-hour', 'three')
  await page.selectOption('#view', { label: '东望 · 海上明月' })
  await page.getByRole('button', { name: '晨曦', exact: true }).click()
  await inspect('dawn', 'three')
  await page.getByRole('button', { name: '月升', exact: true }).click()
  await inspect('moon', 'three')
  await page.selectOption('#view', { label: '海上回望 · 滨水倒影' })
  await page.getByRole('button', { name: '深夜', exact: true }).click()
  await inspect('night', 'three')
  await page.selectOption('#view', { label: '夜街 · 灯下橱窗' })
  const lights = page.getByRole('checkbox', { name: '夜景照明与泛光' })
  assert.ok(await lights.isChecked())
  await inspect('street-lit', 'three')
  await lights.uncheck()
  await inspect('street-base', 'three')
  await lights.check()
  await page.check('[value="cesium"]')
  await inspect('street-cesium', 'cesium')
  assert.ok(await lights.isChecked())
  await page.check('[value="hybrid"]')
  await inspect('street-return', 'three')
  await page.selectOption('#view', { label: '南岸 · 游艇码头' })
  await inspect('marina', 'three')
  await page.check('[value="cesium"]')
  await inspect('harbor', 'cesium')
  assert.equal(await page.locator('#sky-readout').innerText(), '22:00')
  await page.check('[value="three"]')
  await inspect('local', 'three')
  assert.equal(await page.locator('#sky-readout').innerText(), '22:00')
  assert.equal(await page.locator('#view').inputValue(), '6')
  assert.ok(resources.has('server.arcgisonline.com'))
  assert.ok(resources.has('elevation3d.arcgis.com'))
  await page.uncheck('#world')
  await page.waitForSelector('#viewport[data-content*="city-coast.glb"]')
  assert.equal(await page.getByRole('option', { name: '地球 · 东亚' }).count(), 0)
  await page.route('https://**/*', route => route.abort())
  await page.check('#world')
  await page.check('[value="hybrid"]')
  await page.selectOption('#view', { label: '南岸 · 游艇码头' })
  await page.waitForSelector('#viewport[data-engine="three"][data-content*="city-coast.glb"]')
  await inspect('offline', 'three')
} finally {
  await browser.close()
}
