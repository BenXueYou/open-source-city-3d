import { NodeIO, Format, Logger } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions'
import { dedup, prune, weld, simplifyPrimitive, join, reorder } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'
import { mkdtemp, mkdir, readFile, writeFile, rm, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'

const temporary = await mkdtemp(path.join(tmpdir(), 'hangzhou-'))
const output = path.resolve('public/hangzhou-optimized')
await mkdir(output, { recursive: true })
await mkdir(path.join(output, 'textures'), { recursive: true })
try {
  const split = spawnSync('python', ['tools/city-compare/split_hangzhou.py', temporary], { stdio: 'inherit' })
  if (split.status !== 0) throw new Error('Hangzhou geometry splitting failed')
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready])
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder,
  })
  const manifest = JSON.parse(await readFile(path.join(temporary, 'source.json'), 'utf8'))
  for (const layer of manifest.layers) {
    for (const chunk of layer.chunks) {
      const document = await io.read(path.join(temporary, chunk.file))
      document.setLogger(new Logger(Logger.Verbosity.ERROR))
      await document.transform(prune(), dedup(), weld())
      for (const mesh of document.getRoot().listMeshes()) {
        for (const primitive of mesh.listPrimitives()) {
          const position = primitive.getAttribute('POSITION')
          const min = position.getMin([])
          const max = position.getMax([])
          const extent = Math.max(...max.map((value, index) => value - min[index]), 1)
          simplifyPrimitive(primitive, { simplifier: MeshoptSimplifier, ratio: 0.35, error: Math.min(0.001, 0.1 / extent) })
        }
      }
      await document.transform(join(), prune(), reorder({ encoder: MeshoptEncoder, target: 'size' }))
      // 保留浮点位置，避免全域量化造成米级偏移。
      document.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
      chunk.triangles = document.getRoot().listMeshes().reduce((sum, mesh) => sum + mesh.listPrimitives().reduce((total, primitive) => total + primitive.getIndices().getCount() / 3, 0), 0)
      chunk.primitives = document.getRoot().listMeshes().reduce((sum, mesh) => sum + mesh.listPrimitives().length, 0)
      chunk.file = chunk.file.replace('.gltf', '.glb')
      const { json, resources } = await io.writeJSON(document, { format: Format.GLTF })
      for (const image of json.images ?? []) {
        const bytes = resources[image.uri]
        const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 24)
        image.name = hash
        image.uri = 'textures/' + hash + '.webp'
        await writeFile(path.join(output, image.uri), bytes)
      }
      // GLB 保存几何，贴图以内容哈希共享，避免每个分包重复传输。
      const binary = resources[json.buffers[0].uri]
      delete json.buffers[0].uri
      const jsonBytes = Buffer.from(JSON.stringify(json))
      const jsonSize = Math.ceil(jsonBytes.length / 4) * 4
      const binarySize = Math.ceil(binary.length / 4) * 4
      const bytes = Buffer.alloc(28 + jsonSize + binarySize)
      bytes.writeUInt32LE(0x46546c67, 0)
      bytes.writeUInt32LE(2, 4)
      bytes.writeUInt32LE(bytes.length, 8)
      bytes.writeUInt32LE(jsonSize, 12)
      bytes.writeUInt32LE(0x4e4f534a, 16)
      bytes.fill(32, 20, 20 + jsonSize)
      jsonBytes.copy(bytes, 20)
      bytes.writeUInt32LE(binarySize, 20 + jsonSize)
      bytes.writeUInt32LE(0x004e4942, 24 + jsonSize)
      bytes.set(binary, 28 + jsonSize)
      await writeFile(path.join(output, chunk.file), bytes)
      chunk.bytes = bytes.byteLength
      console.log(chunk.file, chunk.bytes, chunk.triangles, chunk.primitives)
    }
  }
  manifest.optimization = { ratio: 0.35, relativeError: 0.001, absoluteErrorTargetMeters: 0.1, textureMaxSize: 1024, webpQuality: 85, floatingPointPositions: true }
  manifest.transferBytes = manifest.layers.reduce((sum, layer) => sum + layer.chunks.reduce((total, chunk) => total + chunk.bytes, 0), 0)
  await writeFile(path.join(output, 'manifest.json'), JSON.stringify(manifest, null, 2))
  const retained = new Set(manifest.layers.flatMap(layer => layer.chunks.map(chunk => chunk.file)))
  for (const file of await readdir(output)) {
    if (/^(buildings|roads)-[0-9]+[.]glb$/.test(file) && !retained.has(file)) await rm(path.join(output, file))
  }
} finally {
  if (!temporary.startsWith(path.join(tmpdir(), 'hangzhou-'))) throw new Error('Unexpected temporary directory')
  await rm(temporary, { recursive: true, force: true })
}
