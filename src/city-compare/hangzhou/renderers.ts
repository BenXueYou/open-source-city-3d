import { PerspectiveCamera, Scene, Color, HemisphereLight, DirectionalLight, WebGLRenderer, Group, Mesh, Texture, Material, SRGBColorSpace, PlaneGeometry, MeshBasicMaterial, TextureLoader, ACESFilmicToneMapping, Fog } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { Axis, Cartesian3, CesiumWidget, Color as CesiumColor, Matrix4, Model, Transforms, ShadowMode, UrlTemplateImageryProvider, WebMercatorTilingScheme, Credit, DirectionalLight as CesiumLight, PostProcessStage } from 'cesium'
import { createEnvironment, environments, resolveEnvironment, weatherFunctions, type EnvironmentSetting } from './environment'
import { createTileLayer, tileImage, type MapPlacement } from './basemap'
import { assetUrl, center, type Layer } from './assets'
import { globeFrame } from './globe'
import { imageryTemplate } from '../geoScene'
import { appearance } from './appearance'
import { mapOpacity } from './mapVisibility'
import { createThreeWaterFlow, createCesiumWaterFlow } from './waterFlow'
import { createSandboxScenery } from './sandboxScenery'
import { attachSandboxLighting } from './sandboxLighting'
import 'cesium/Build/Cesium/Widgets/widgets.css'

// 仅 GLB 入口需要解码线程。独立包通过函数名生成 Worker 入口，兼容生产压缩。
async function loadDecoder() {
  const { MeshoptDecoder } = await import('meshoptimizer/meshopt_decoder.module.js')
  MeshoptDecoder.useWorkers(2)
  return MeshoptDecoder
}
let decoder: ReturnType<typeof loadDecoder> | undefined

export interface DirectRenderer {
  canvas: HTMLCanvasElement
  captureCanvas?: () => HTMLCanvasElement
  load(layer: Layer, url?: string): Promise<void>
  visible(layer: Layer, active: boolean): void
  stats(): { drawCalls: number | null; triangles: number | null }
  basemap(placement: MapPlacement | undefined): void
  environment(weather: EnvironmentSetting): void
  sceneryVisible?: (layer: 'greenery' | 'traffic', active: boolean) => void
  draw(camera: PerspectiveCamera): void
  dispose(): void
}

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

export function createCesium(host: HTMLElement, signal: AbortSignal, weatherOverlay = true): DirectRenderer {
  const widget = new CesiumWidget(host, {
    baseLayer: false, skyBox: false, skyAtmosphere: false,
    useDefaultRenderLoop: false, scene3DOnly: true,
    contextOptions: { webgl: { preserveDrawingBuffer: true } },
  })
  widget.scene.screenSpaceCameraController.enableInputs = false
  widget.scene.highDynamicRange = false
  widget.scene.backgroundColor = CesiumColor.fromCssColorString(appearance.background)
  widget.scene.light = new CesiumLight({ direction: new Cartesian3(1, -1, -2), color: CesiumColor.fromCssColorString(appearance.sunColor), intensity: 1.6 })
  // 中性地理锚点仅用于局部模型浏览，尚未推断杭州模型的真实地理配准。
  let frame = Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(0, 0, 0))
  // 显式将源模型 Y-up 转为 ENU，关闭加载器的额外轴向修正。
  const local = new Matrix4(1, 0, 0, -center[0], 0, 0, -1, center[2], 0, 1, 0, -center[1], 0, 0, 0, 1)
  let modelMatrix = Matrix4.multiply(frame, local, new Matrix4())
  const models: Record<Layer, Model[]> = { buildings: [], roads: [], water: [] }
  let waterFlow: ReturnType<typeof createCesiumWaterFlow> | undefined
  widget.scene.globe.show = false
  widget.scene.globe.depthTestAgainstTerrain = false
  widget.scene.globe.enableLighting = false
  widget.scene.globe.tileCacheSize = 256
  widget.scene.globe.baseColor = CesiumColor.fromCssColorString(appearance.background)
  let imagery: ReturnType<typeof widget.scene.imageryLayers.addImageryProvider> | undefined
  let removeError: (() => void) | undefined
  let mapEnabled = false
  function basemap(placement: MapPlacement | undefined) {
    mapEnabled = Boolean(placement)
    removeError?.()
    removeError = undefined
    if (imagery) widget.scene.imageryLayers.remove(imagery, true)
    imagery = undefined
    widget.scene.globe.show = Boolean(placement)
    if (placement) {
      frame = globeFrame(placement)
      const options = {
        url: placement.key ? 'https://t0.tianditu.gov.cn/img_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=img&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=' + encodeURIComponent(placement.key) : imageryTemplate,
        tilingScheme: new WebMercatorTilingScheme(),
        maximumLevel: 18,
        credit: new Credit(placement.key ? '影像 © 天地图' : 'Imagery © Esri, Maxar, Earthstar Geographics, GIS User Community', true),
      }
      const provider = new UrlTemplateImageryProvider(options)
      removeError = provider.errorEvent.addEventListener(() => { host.dataset.mapError = 'true' })
      imagery = widget.scene.imageryLayers.addImageryProvider(provider)
      imagery.brightness = appearance.imageryBrightness
      imagery.saturation = appearance.imagerySaturation
      imagery.contrast = 1.04
    } else {
      frame = Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(0, 0, 0))
    }
    modelMatrix = Matrix4.multiply(frame, local, new Matrix4())
    Object.values(models).flat().forEach(model => { model.modelMatrix = Matrix4.clone(modelMatrix) })
    host.dataset.globe = String(Boolean(placement))
  }
  widget.scene.globe.tileLoadProgressEvent.addEventListener(count => {
    if (imagery && count === 0 && widget.scene.globe.tilesLoaded) host.dataset.mapReady = 'true'
  })
  const visibility = { buildings: true, roads: false, water: true }
  let preset = resolveEnvironment('day')
  let previousWeatherTime = performance.now()
  let night = 0
  let rainfall = 0
  let clouds = .4
  const sky = CesiumColor.fromCssColorString(environments.day.sky)
  const horizon = CesiumColor.fromCssColorString(environments.day.horizon)
  let near = true
  const weatherStage = widget.scene.postProcessStages.add(new PostProcessStage({
    name: 'hangzhou-weather',
    uniforms: {
      zenith: () => sky, horizon: () => horizon, night: () => night,
      rainfall: () => rainfall, clouds: () => clouds, seconds: () => performance.now()/1000,
      nearModel: () => near ? 1 : 0,
    },
    fragmentShader: 'uniform sampler2D colorTexture; uniform sampler2D depthTexture; in vec2 v_textureCoordinates; uniform vec4 zenith,horizon; uniform float night,rainfall,clouds,seconds,nearModel;' + weatherFunctions +
      'void main(){vec2 uv=v_textureCoordinates;vec4 color=texture(colorTexture,uv);float depth=czm_readDepth(depthTexture,uv);if(depth>=1. && nearModel>0.){vec3 ray=normalize(vec3((uv.x-.5)*2.,(uv.y-.4)*2.,.6));color.rgb=mix(vec3(.1765,.2196,.1882),weatherSky(ray,zenith.rgb,horizon.rgb,night,clouds,seconds),smoothstep(.45,.55,uv.y));}color.rgb=mix(color.rgb,vec3(.73,.83,.9),weatherRain(gl_FragCoord.xy,seconds)*rainfall*.42*nearModel);out_FragColor=color;}',
  }))
  weatherStage.enabled = weatherOverlay
  return {
    canvas: widget.canvas,
    environment(value) { preset = resolveEnvironment(value) },
    basemap,
    stats: () => ({ drawCalls: null, triangles: null }),
    visible(layer, active) {
      visibility[layer] = active
      models[layer].forEach(model => { model.show = active })
    },
    async load(layer, url = assetUrl(layer)) {
      if (layer === 'water' && !waterFlow) waterFlow = createCesiumWaterFlow()
      const model = await Model.fromGltfAsync({
        url, modelMatrix, upAxis: Axis.Z, forwardAxis: Axis.X,
        shadows: ShadowMode.DISABLED,
        customShader: layer === 'water' ? waterFlow : undefined,
      })
      if (signal.aborted || widget.isDestroyed()) { model.destroy(); return }
      model.modelMatrix = Matrix4.clone(modelMatrix)
      widget.scene.primitives.add(model)
      // 加载完成前保持参与更新，ready 后再同步用户的图层选择。
      await new Promise<void>((resolve, reject) => {
        if (model.ready) { resolve(); return }
        const cleanup = () => { removeReady(); removeError(); signal.removeEventListener('abort', abort) }
        const removeReady = model.readyEvent.addEventListener(() => { cleanup(); resolve() })
        const removeError = model.errorEvent.addEventListener(error => { cleanup(); reject(error) })
        const abort = () => { cleanup(); reject(signal.reason) }
        signal.addEventListener('abort', abort, { once: true })
      })
      models[layer].push(model)
      model.show = visibility[layer]
    },
    draw(camera) {
      const now = performance.now()
      waterFlow?.setUniform('uWaterSeconds', now / 1000)
      const blend = 1 - Math.exp(-Math.min(.1,(now-previousWeatherTime)/1000)*3)
      previousWeatherTime = now
      night += (preset.night-night)*blend
      rainfall += (preset.rain-rainfall)*blend
      clouds += (preset.clouds-clouds)*blend
      CesiumColor.lerp(sky,CesiumColor.fromCssColorString(preset.sky),blend,sky)
      CesiumColor.lerp(horizon,CesiumColor.fromCssColorString(preset.horizon),blend,horizon)
      widget.scene.backgroundColor = CesiumColor.fromCssColorString(appearance.background)
      widget.scene.light.intensity += (preset.sun-widget.scene.light.intensity)*blend
      widget.scene.light.color = CesiumColor.fromCssColorString(preset.light)
      if(imagery) imagery.brightness = appearance.imageryBrightness*(1-night*.75-rainfall*.18)
      near = camera.position.y < 10000
      const alpha = mapOpacity(camera.position.y, visibility.buildings)
      widget.scene.globe.show = mapEnabled && alpha > 0
      widget.scene.globe.translucency.enabled = alpha > 0 && alpha < 1
      widget.scene.globe.translucency.frontFaceAlpha = alpha
      widget.scene.globe.translucency.backFaceAlpha = alpha
      host.dataset.mapOpacity = String(alpha)
      const convert = (x: number, y: number, z: number) => new Cartesian3(x, -z, y)
      const direction = camera.getWorldDirection(camera.position.clone())
      const up = camera.position.clone().set(0, 1, 0).applyQuaternion(camera.quaternion)
      widget.resize()
      const verticalFov = camera.fov * Math.PI / 180
      Object.assign(widget.camera.frustum, {
        fov: camera.aspect > 1 ? 2 * Math.atan(Math.tan(verticalFov / 2) * camera.aspect) : verticalFov,
        near: camera.near, far: camera.far,
      })
      widget.camera.setView({
        destination: Matrix4.multiplyByPoint(frame, convert(camera.position.x, camera.position.y, camera.position.z), new Cartesian3()),
        orientation: {
          direction: Cartesian3.normalize(Matrix4.multiplyByPointAsVector(frame, convert(direction.x, direction.y, direction.z), new Cartesian3()), new Cartesian3()),
          up: Cartesian3.normalize(Matrix4.multiplyByPointAsVector(frame, convert(up.x, up.y, up.z), new Cartesian3()), new Cartesian3()),
        },
      })
      widget.render()
      host.dataset.globeVisible = String(widget.scene.globe.show)
    },
    dispose() {
      removeError?.()
      if (!widget.isDestroyed()) widget.destroy()
      if (waterFlow && !waterFlow.isDestroyed()) waterFlow.destroy()
    },
  }
}
