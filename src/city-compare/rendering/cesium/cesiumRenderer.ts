import {
  Cartesian2,
  Cartesian3,
  CesiumWidget,
  Color,
  CustomShader,
  DirectionalLight,
  Matrix3,
  Matrix4,
  PerspectiveFrustum,
  ShadowMode,
  Transforms,
  UniformType,
} from 'cesium'
import type { CityRenderer, Settings } from '../renderer'
import { streetLighting } from '../materials/streetLighting'
import { tourTiles } from '../../cityAssets'
import { loadTileModels } from './tileModels'
import { measureDrawCalls } from './measureDrawCalls'
import { direction, far, near, origin, verticalFov } from '../../route'
import { createCesiumPuddle } from './cesiumPuddle'
import { createWorld, globeCameraFrame } from './cesiumWorld'
import { inCity, qingdao } from '../../geoScene'
import { skyLighting } from '../skyLighting'
import { streetShader } from '../materials/streetShader'
import 'cesium/Build/Cesium/Widgets/widgets.css'

export async function createRenderer(host: HTMLElement, settings: Settings, signal: AbortSignal): Promise<CityRenderer> {
  const widget = new CesiumWidget(host, {
    baseLayer: false,
    globe: settings.world ? undefined : false,
    skyBox: settings.world ? undefined : false,
    skyAtmosphere: settings.world ? undefined : false,
    scene3DOnly: true,
    useDefaultRenderLoop: false,
    useBrowserRecommendedResolution: true,
    msaaSamples: 1,
    showRenderLoopErrors: false,
    contextOptions: { webgl: { preserveDrawingBuffer: settings.recording ?? false } },
  })
  const { scene, camera, canvas } = widget
  // 资源按原始地理锚点导出，地球模式用青岛局部坐标系安放城市和相机。
  const assetFrame = Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(...origin))
  const frame = settings.world ? Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(...qingdao)) : assetFrame
  const world = settings.world ? createWorld(widget, frame) : undefined
  let nightEnabled = false
  let lampLevel = 0
  const localRotation = Matrix3.transpose(Matrix4.getMatrix3(frame, new Matrix3()), new Matrix3())
  const windows = world ? new CustomShader({
    uniforms: {
      u_lamps: { type: UniformType.FLOAT, value: 1 },
      u_moon: { type: UniformType.FLOAT, value: 0 },
      u_street: { type: UniformType.FLOAT, value: 0 },
      u_viewer: { type: UniformType.VEC3, value: new Cartesian3() },
      u_local: { type: UniformType.MAT3, value: localRotation },
    },
    fragmentShaderText: `${streetShader}
    void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
      material.emissive *= u_lamps;
      material.emissive += material.diffuse * vec3(.038, .073, .15) * u_moon;
      if (u_street > 0.) {
        vec3 delta = u_local * czm_inverseViewRotation * fsInput.attributes.positionEC;
        material.emissive += u_street * streetRadiance(u_viewer + delta, normalize(-delta), material.diffuse);
      }
    }`,
  }) : undefined
  const up = Matrix4.multiplyByPointAsVector(frame, Cartesian3.UNIT_Z, new Cartesian3())
  scene.screenSpaceCameraController.enableInputs = false
  scene.highDynamicRange = false
  scene.postProcessStages.fxaa.enabled = true
  scene.fog.enabled = Boolean(world)
  const sun = new DirectionalLight({
    direction: Matrix4.multiplyByPointAsVector(frame, new Cartesian3(4, 8, -12), new Cartesian3()),
  })
  if (!world) scene.light = sun
  const drawCalls = measureDrawCalls(canvas)
  let renderFailure: Error | undefined
  let puddle: ReturnType<typeof createCesiumPuddle> | undefined
  let reflectionEnabled = false
  let evening = false
  let scale = 1

  // Cesium owns imagery/models after attachment. Abort during async creation must
  // dispose the late result separately before it can attach to a destroyed scene.
  const dispose = () => {
    world?.dispose()
    if (!widget.isDestroyed()) widget.destroy()
    if (windows && !windows.isDestroyed()) windows.destroy()
  }
  signal.addEventListener('abort', dispose, { once: true })
  scene.renderError.addEventListener((_scene, error: Error) => {
    renderFailure = error
  })
  let models: Awaited<ReturnType<typeof loadTileModels>>
  try {
    models = await loadTileModels(tourTiles(settings), signal, scene, {
      shader: windows,
      modelMatrix: world ? () => Matrix4.multiply(frame, Matrix4.inverseTransformation(assetFrame, new Matrix4()), new Matrix4()) : undefined,
    })
  } catch (error) {
    dispose()
    throw error
  }

  const { tiles } = models
  const frustum = camera.frustum as PerspectiveFrustum
  const fov = verticalFov * Math.PI / 180
  return {
    canvas,
    draw(pose) {
      widget.resolutionScale = (settings.hd ? 1920 / Math.max(1, host.clientWidth) : 1) * scale
      widget.resize()
      const aspect = canvas.width / Math.max(1, canvas.height)
      frustum.aspectRatio = aspect
      frustum.fov = aspect > 1 ? 2 * Math.atan(Math.tan(fov / 2) * aspect) : fov
      frustum.near = world ? Math.max(near, Math.min(1, pose.position[2] * 0.0002)) : near
      frustum.far = world ? 500000000 : far
      const cameraFrame = world ? globeCameraFrame(frame, pose.position) : frame
      world?.update(pose.position)
      camera.setView({
        destination: world ? Matrix4.getTranslation(cameraFrame, new Cartesian3()) : Matrix4.multiplyByPoint(frame, new Cartesian3(...pose.position), new Cartesian3()),
        orientation: {
          direction: Matrix4.multiplyByPointAsVector(cameraFrame, new Cartesian3(...direction(pose)), new Cartesian3()),
          up: world ? Matrix4.multiplyByPointAsVector(cameraFrame, new Cartesian3(...direction({ ...pose, pitch: pose.pitch + 90 })), new Cartesian3()) : up,
        },
      })
      const [east, north, altitude] = pose.position
      if (windows) {
        const strength = nightEnabled && inCity(pose.position) ? lampLevel * Math.min(1, Math.max(0, (850 - altitude) / 350)) : 0
        windows.setUniform('u_viewer', new Cartesian3(east, north, altitude))
        windows.setUniform('u_street', strength)
        const bloom = scene.postProcessStages.bloom
        bloom.enabled = strength > .05
        if (bloom.enabled) {
          bloom.uniforms.contrast = 85
          bloom.uniforms.brightness = -.68 + .18 * strength
          bloom.uniforms.sigma = 2.6
          bloom.uniforms.stepSize = 1.4
        }
      }
      puddle?.(pose, reflectionEnabled && altitude < 9 && Math.abs(east + 10) < 14 && Math.abs(north + 3) < 14, evening)
      models.beginFrame()
      widget.render()
      if (renderFailure) throw renderFailure
      return {
        globeVisible: Boolean(world && (altitude > 500 || !inCity(pose.position))),
        content: models.content,
        failures: models.failures,
        drawCalls: drawCalls(),
        memory: models.memory,
      }
    },
    reflection(active) {
      reflectionEnabled = active
      if (active && !puddle) puddle = createCesiumPuddle(scene, frame)
    },
    enhance(active) {
      scene.shadowMap.enabled = active
      const surface = tiles
      if (surface) surface.shadows = active ? ShadowMode.ENABLED : ShadowMode.DISABLED
      const ambientOcclusion = scene.postProcessStages.ambientOcclusion
      ambientOcclusion.enabled = active && scene.pickPositionSupported
    },
    scale(value) { scale = value },
    nightLights(active) { nightEnabled = active },
    dusk(active, minutes) {
      evening = active
      if (world && minutes !== undefined) {
        const state = skyLighting(minutes)
        lampLevel = state.lamps
        world.lighting(state)
        windows?.setUniform('u_lamps', .13 + 4.1 * state.lamps)
        windows?.setUniform('u_moon', state.night)
        scene.backgroundColor = Color.fromCssColorString('#020510')
        if (tiles) {
          tiles.imageBasedLighting.imageBasedLightingFactor = new Cartesian2(.11 + .44 * state.daylight, .12 + .3 * state.daylight)
          const tint = Color.lerp(Color.WHITE, Color.fromCssColorString('#ff9952'), state.sunset, new Color())
          Color.lerp(tint, Color.fromCssColorString('#a1c3ff'), state.night, tint)
          tiles.lightColor = Cartesian3.multiplyByScalar(new Cartesian3(tint.red, tint.green, tint.blue), state.intensity, new Cartesian3())
        }
        return
      }
      const light = active ? streetLighting.dusk : streetLighting.daylight
      scene.backgroundColor = Color.fromCssColorString(world ? '#020510' : light.background, scene.backgroundColor)
      sun.color = Color.fromCssColorString(light.sun, sun.color)
      sun.intensity = light.intensity
      const lighting = tiles?.imageBasedLighting
      if (lighting) lighting.imageBasedLightingFactor = active
        ? new Cartesian2(0.52, 0.38)
        : new Cartesian2(0.55, 0.42)
    },
    dispose() {
      signal.removeEventListener('abort', dispose)
      dispose()
    },
  }
}
