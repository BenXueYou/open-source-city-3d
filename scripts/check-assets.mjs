import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const required = [
  'src/city-compare/hangzhou/data/model-coverage.json',
  'src/city-compare/hangzhou/data/vegetation.json',
  'public/hangzhou-optimized/manifest.json',
  'public/hangzhou-optimized/buildings-0.glb',
  'public/hangzhou-optimized/roads-0.glb',
  'public/hangzhou-sandbox/yuhang.json',
  'public/hangzhou-sandbox/yuhang-ground.webp',
  'public/hangzhou-sandbox/vegetation.webp',
  'public/water/water_normal_4096.png',
]
const missing = required.filter(file => !existsSync(join(root, file)))
if (missing.length) {
  console.error('缺少城市沙盘运行资源，请解压资源包后重试：')
  for (const file of missing) console.error(`- ${file}`)
  process.exit(1)
}
const manifest = JSON.parse(readFileSync(join(root, 'public/hangzhou-optimized/manifest.json'), 'utf8'))
const chunks = manifest.layers?.flatMap(layer => layer.chunks ?? []) ?? []
const missingChunks = chunks.filter(chunk => !existsSync(join(root, 'public/hangzhou-optimized', chunk.file)))
if (missingChunks.length) {
  console.error(`资源清单中有 ${missingChunks.length} 个模型文件缺失。`)
  process.exit(1)
}
console.log(`城市沙盘资源检查通过：${required.length + chunks.length} 个文件。`)
