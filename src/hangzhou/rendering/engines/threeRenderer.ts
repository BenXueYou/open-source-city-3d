import { Scene, Color, HemisphereLight, DirectionalLight, WebGLRenderer, Group, Mesh, Texture, Material, SRGBColorSpace, PlaneGeometry, MeshBasicMaterial, TextureLoader, ACESFilmicToneMapping, Fog } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { DirectRenderer } from '../DirectRenderer'
import { createEnvironment } from '../environment'
import { createTileLayer, tileImage } from '../../api/basemap'
import { assetUrl, center } from '../../api/assets'
import { appearance } from '../appearance'
import { mapOpacity } from '../map/mapVisibility'
import { createThreeWaterFlow } from '../effects/waterFlow'
import { createSandboxScenery } from '../effects/sandboxScenery'
import { attachSandboxLighting } from '../effects/sandboxLighting'

// 仅 GLB 入口需要解码线程。独立包通过函数名生成 Worker 入口，兼容生产压缩。
async function loadDecoder() {
  const { MeshoptDecoder } = await import('meshoptimizer/meshopt_decoder.module.js')
  MeshoptDecoder.useWorkers(2)
  return MeshoptDecoder
}
let decoder: ReturnType<typeof loadDecoder> | undefined

function disposeObject(root: Group) {
  const textures = new Set<Texture>()
  const materials = new Set<Material>()
  root.traverse(object => {
    if (!(object instanceof Mesh)) return
    object.geometry.dispose()
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      materials.add(material)
      Object.values(material).forEach(value => { if (value instanceof Texture) textures.add(value) })
    }
  })
  textures.forEach(texture => texture.dispose())
  materials.forEach(material => material.dispose())
}

export function createThree(host: HTMLElement, signal: AbortSignal, transparent = false, sandbox = false): DirectRenderer {
  const renderer = new WebGLRenderer({ alpha: transparent, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true })
  renderer.outputColorSpace = SRGBColorSpace
  renderer.setPixelRatio(1)
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = appearance.exposure
  const scene = new Scene()
  scene.background = transparent ? null : new Color(appearance.background)
  const ambient = new HemisphereLight(appearance.ambientSky, appearance.ambientGround, appearance.ambientIntensity)
  scene.add(ambient)
  const sun = new DirectionalLight(appearance.sunColor, appearance.sunIntensity)
  sun.position.set(-1, 2, 1)
  scene.fog = new Fog(appearance.background, 15000, 100000)
  scene.add(sun)
  const environment = createEnvironment(scene, renderer, ambient, sun, transparent)
  const waterFlow = createThreeWaterFlow(sandbox)
  const scenery = sandbox ? createSandboxScenery(scene) : undefined
  const nightLights = { value: 0 }
  const started = performance.now()
  const models = { buildings: new Group(), roads: new Group(), water: new Group() }
  const mapSurface = new Group()
  scene.add(mapSurface)
  const map = createTileLayer(tile => {
    const patch = new Mesh(new PlaneGeometry(tile.size, tile.size), new MeshBasicMaterial({ color: '#9aa89a', toneMapped: false, transparent: true, depthWrite: false }))
    patch.rotation.x = -Math.PI / 2
    patch.position.set(tile.x, -30, tile.z)
    patch.userData.active = true
    mapSurface.add(patch)
    new TextureLoader().load(tile.url, texture => {
      if (!patch.userData.active) { texture.dispose(); return }
      texture.colorSpace = SRGBColorSpace
      texture.image = tileImage(texture.image, tile)
      texture.needsUpdate = true
      patch.material.map = texture
      patch.material.color.setScalar(appearance.imageryBrightness)
      patch.material.needsUpdate = true
      host.dataset.mapReady = 'true'
    }, undefined, () => { host.dataset.mapError = 'true' })
    return patch
  }, patch => {
    patch.userData.active = false
    mapSurface.remove(patch)
    patch.geometry.dispose()
    patch.material.map?.dispose()
    patch.material.dispose()
  })
  Object.values(models).forEach(group => {
    group.position.set(-center[0], -center[1], -center[2])
    scene.add(group)
  })
  // 每个 GLB 共享相同纹理时复用 GPU 纹理，原始入口也使用同一加载器。
  const textures = new Map<string, Promise<Texture>>()
  const loader = new GLTFLoader()
  loader.register(parser => ({
    name: 'HANGZHOU_shared_textures',
    loadTexture(index: number) {
      const definition = parser.json.textures[index]
      const source = parser.json.images[definition.source]
      const key = JSON.stringify([source.name, definition.sampler, parser.json.samplers?.[definition.sampler]])
      if (!source.name) return parser.loadTexture(index)
      if (!textures.has(key)) textures.set(key, parser.loadTexture(index))
      return textures.get(key) ?? null
    },
  }))
  let disposed = false
  host.append(renderer.domElement)
  return {
    canvas: renderer.domElement,
    environment: value => environment.set(value),
    sceneryVisible: scenery?.visible,
    basemap(placement) { delete host.dataset.mapReady; map.set(placement) },
    stats: () => ({ drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles }),
    visible(layer, active) {
      models[layer].visible = active
    },
    async load(layer, url = assetUrl(layer)) {
      if (url.endsWith('.glb')) {
        decoder ??= loadDecoder()
        loader.setMeshoptDecoder(await decoder)
        signal.throwIfAborted()
      }
      const gltf = await loader.loadAsync(url)
      if (disposed || signal.aborted) { disposeObject(gltf.scene); return }
      if (layer === 'water') waterFlow.attach(gltf.scene)
      if (sandbox && layer === 'buildings') attachSandboxLighting(gltf.scene, nightLights)
      gltf.scene.traverse(object => {
        if (object instanceof Mesh) {
          object.geometry.computeBoundingBox()
          object.geometry.computeBoundingSphere()
        }
      })
      models[layer].add(gltf.scene)
    },
    draw(camera) {
      const alpha = mapOpacity(camera.position.y, models.buildings.visible)
      const night = environment.update(camera, alpha < .01 || (sandbox && camera.position.y < 40))
      nightLights.value = night
      scenery?.update((performance.now() - started) / 1000, night, camera.position)
      waterFlow.update(performance.now() / 1000, night)
      mapSurface.visible = alpha > 0
      const look = camera.getWorldDirection(camera.position.clone())
      const distance = look.y < -0.01 ? Math.min(200000, (camera.position.y + 30) / -look.y) : 0
      if (alpha > 0) map.update(camera.position.x + look.x * distance, camera.position.z + look.z * distance, camera.position.y)
      mapSurface.children.forEach(patch => { (patch as Mesh<PlaneGeometry, MeshBasicMaterial>).material.opacity = alpha })
      host.dataset.mapOpacity = String(alpha)
      if (renderer.domElement.width !== host.clientWidth || renderer.domElement.height !== host.clientHeight) {
        renderer.setSize(host.clientWidth, host.clientHeight, false)
      }
      renderer.render(scene, camera)
    },
    dispose() {
      if (disposed) return
      disposed = true
      Object.values(models).forEach(disposeObject)
      map.dispose()
      environment.dispose()
      scenery?.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      renderer.domElement.remove()
    },
  }
}
