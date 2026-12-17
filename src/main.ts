import { createHangzhou } from './city-compare/hangzhou/main'
import './city-compare/style.css'

const query = new URLSearchParams(location.search)
const yuhang = query.get('district') === 'yuhang'
const status = document.querySelector<HTMLOutputElement>('#status')!
const views = document.querySelector<HTMLSelectElement>('#view')!
const retry = document.querySelector<HTMLButtonElement>('#retry')!
const capture = document.querySelector<HTMLButtonElement>('#capture')!
const exportButton = document.querySelector<HTMLButtonElement>('#export')!
const viewport = document.querySelector<HTMLElement>('#viewport')!

document.title = yuhang ? '杭州城市三维沙盘 · 余杭海创园' : '杭州城市三维沙盘 · 钱江新城'

const scene = createHangzhou(viewport, status, views, retry, () => 'hybrid', true)
capture.disabled = false
exportButton.disabled = false
capture.addEventListener('click', scene.capture)
exportButton.addEventListener('click', scene.exportData)
retry.addEventListener('click', () => void scene.load())
views.addEventListener('change', () => scene.preset())
addEventListener('pagehide', () => scene.dispose(), { once: true })
void scene.load()
