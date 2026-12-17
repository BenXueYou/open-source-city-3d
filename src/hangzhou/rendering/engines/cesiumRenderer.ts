import { Axis, Cartesian3, CesiumWidget, Color as CesiumColor, Matrix4, Model, Transforms, ShadowMode, UrlTemplateImageryProvider, WebMercatorTilingScheme, Credit, DirectionalLight as CesiumLight, PostProcessStage } from 'cesium'
import type { DirectRenderer } from '../DirectRenderer'
import { environments, resolveEnvironment, weatherFunctions } from '../environment'
import { imageryTemplate, type MapPlacement } from '../../api/basemap'
import { assetUrl, center, type Layer } from '../../api/assets'
import { globeFrame } from '../map/globe'
import { appearance } from '../appearance'
import { mapOpacity } from '../map/mapVisibility'
import { createCesiumWaterFlow } from '../effects/waterFlow'
import 'cesium/Build/Cesium/Widgets/widgets.css'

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
