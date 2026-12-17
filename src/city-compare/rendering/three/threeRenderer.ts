import {
  BasicShadowMap,
  Color,
  DirectionalLight,
  HemisphereLight,
  Matrix4,
  NoToneMapping,
  PerspectiveCamera,
  Scene,
  SpotLight,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from 'three'
import { createTileModels } from './tileModels'
import { updateWindowMaterials } from './windowMaterials'
import { createPuddleReflection } from './puddleReflection'
import { createThreeWorld } from './threeWorld'
import { createThreeNight } from './threeNight'
import { skyLighting } from '../skyLighting'
import type { CityRenderer, Settings } from '../renderer'
import { streetLighting } from '../materials/streetLighting'
import { tourTiles } from '../../cityAssets'
import { hasStreetDetail } from '../../tileNavigation'
import {
  direction,
  far,
  near,
  verticalFov,
  type Position,
} from '../../route'

function vector([east, north, up]: Position) {
  return new Vector3(east, up, -north)
}

export async function createRenderer(host: HTMLElement, settings: Settings, signal: AbortSignal): Promise<CityRenderer> {
  const renderer = new WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: settings.recording })
  renderer.setPixelRatio(1)
  renderer.outputColorSpace = SRGBColorSpace
  renderer.toneMapping = NoToneMapping
  renderer.info.autoReset = false
  renderer.shadowMap.type = BasicShadowMap
  const scene = new Scene()
  const world = settings.world ? createThreeWorld(scene) : undefined
  let lighting = world ? skyLighting(765) : undefined
  const background = new Color()
  scene.background = background
  const ambient = new HemisphereLight('#e8f2ff', '#948072', 1.22)
  scene.add(ambient)
  const sun = new DirectionalLight()
  sun.position.copy(vector([-4, -8, 12]))
  sun.position.multiplyScalar(5)
  sun.target.position.copy(vector([-8, -3, 0]))
  Object.assign(sun.shadow.camera, { left: -28, right: 28, top: 24, bottom: -24, far: 125 })
  sun.shadow.mapSize.set(1024, 1024)
  sun.shadow.bias = -0.0003
  sun.shadow.normalBias = 0.025
  scene.add(sun)
  scene.add(sun.target)
  const storefrontWash = new SpotLight('#ffc187', 0, 9, 0.78, 0.62)
  storefrontWash.position.copy(vector([-8.28, -0.28, 3.45]))
  storefrontWash.target.position.copy(vector([-9.80, -2.82, 0]))
  scene.add(storefrontWash, storefrontWash.target)
  const camera = new PerspectiveCamera(verticalFov, 1, near, far)
  const night = world ? createThreeNight(renderer, scene, camera) : undefined
  let nightEnabled = false
  // 将瓦片的地心地固坐标换到 Three.js 场景，轴向为东、上、南。
  const ecefToScene = new Matrix4().set(
    0, 1, 0, 0,
    1, 0, 0, -6378137,
    0, 0, -1, 0,
    0, 0, 0, 1,
  )
  const models = createTileModels(tourTiles(settings), scene, camera, ecefToScene, object => {
    if (lighting) updateWindowMaterials(object, .13 + 4.1 * lighting.lamps, night?.patch)
  })
  const canvas = renderer.domElement
  host.append(canvas)
  let disposed = false
  let mirror: ReturnType<typeof createPuddleReflection> | undefined
  let reflectionEnabled = false
  let evening = false
  let enhanced = false
  let scale = 1

  function dispose() {
    if (disposed) return
    disposed = true
    models.dispose()
    night?.dispose()
    world?.dispose()
    sun.shadow.dispose()
    if (mirror) {
      mirror.geometry.dispose()
      mirror.dispose()
    }
    renderer.dispose()
    renderer.forceContextLoss()
    canvas.remove()
    signal.removeEventListener('abort', dispose)
  }
  signal.addEventListener('abort', dispose, { once: true })

  return {
    canvas,
    draw(pose) {
      const width = Math.max(1, Math.round((settings.hd ? 1920 : host.clientWidth) * scale))
      const height = Math.max(1, Math.round((settings.hd ? 1080 : host.clientHeight) * scale))
      if (canvas.width !== width || canvas.height !== height) {
        renderer.setSize(width, height, false)
        camera.aspect = width / height
        camera.updateProjectionMatrix()
      }
      camera.position.copy(vector(pose.position))
      world?.update(camera)
      camera.lookAt(camera.position.clone().add(vector(direction(pose))))
      camera.updateMatrixWorld()
      const tileNames = models.update(renderer)
      const storefrontVisible = hasStreetDetail(tileNames)
      if (mirror) mirror.visible = reflectionEnabled && storefrontVisible
      storefrontWash.intensity = lighting ? 54 * lighting.lamps * Number(storefrontVisible)
        : evening && storefrontVisible && enhanced ? 54 : 0
      sun.castShadow = enhanced && pose.position[2] < 55
      if (lighting) {
        const [east, north] = pose.position
        sun.target.position.set(east, 0, -north)
        const { key } = lighting
        sun.position.set(key.x, key.z, -key.y)
        sun.position.multiplyScalar(70).add(sun.target.position)
      } else if (sun.castShadow) {
        const [east, north] = pose.position
        sun.target.position.set(east, 0, -north)
        sun.position.set(east - 20, 60, 40 - north)
      }
      renderer.info.reset()
      if (night && lighting) night.draw(nightEnabled ? lighting.lamps : 0)
      else renderer.render(scene, camera)
      return {
        content: tileNames,
        failures: models.failures,
        drawCalls: renderer.info.render.calls,
        memory: models.memory,
      }
    },
    nightLights(active) { nightEnabled = active },
    dusk(active, minutes) {
      if (world && minutes !== undefined) {
        lighting = skyLighting(minutes)
        world.lighting(lighting)
        sun.color.set('#fff5e3').lerp(new Color('#ff9952'), lighting.sunset).lerp(new Color('#a1c3ff'), lighting.night)
        sun.intensity = lighting.intensity
        ambient.color.set('#91a9ef').lerp(new Color('#e1f0ff'), lighting.daylight)
        ambient.groundColor.set('#454b75').lerp(new Color('#b59982'), lighting.daylight)
        ambient.intensity = lighting.ambient
        models.refreshMaterials()
        return
      }
      const light = active ? streetLighting.dusk : streetLighting.daylight
      background.set(light.background)
      sun.color.set(light.sun)
      sun.intensity = light.intensity
      ambient.intensity = active ? 1.15 : 1.55
      evening = active
    },
    reflection(active) {
      reflectionEnabled = active
      if (!active && !mirror) return
      if (!mirror) {
        mirror = createPuddleReflection()
        scene.add(mirror)
      }
    },
    enhance(active) {
      enhanced = active
      renderer.shadowMap.enabled = active
    },
    scale(value) { scale = value },
    dispose,
  }
}
