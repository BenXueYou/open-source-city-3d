import {
  BackSide,
  CanvasTexture,
  Color,
  FogExp2,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  TextureLoader,
  Vector3,
  type PerspectiveCamera,
  type Scene,
} from 'three'
import {
  aerialProjection,
  apronSize,
  blendShader,
  imageryGrid,
  loadCoastalBlend,
} from '../../coastalBlend'
import { createHarborReflector } from './harborReflector'
import { skyShader } from '../materials/skyShader'
import type { SkyLighting } from '../skyLighting'

const vertexShader = `
  varying vec2 surfaceUV;
  varying vec3 localPoint;
  void main() {
    surfaceUV = uv;
    localPoint = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  }`

// 为 Three.js 城市场景组装天空、光照、海面和城市边缘的影像过渡。
export function createThreeWorld(scene: Scene) {
  const uniforms = {
    seconds: { value: 0 },
    sunset: { value: 0 },
    night: { value: 0 },
    daylight: { value: 1 },
    sunRay: { value: new Vector3() },
    moonRay: { value: new Vector3() },
  }
  function shader(source: string) {
    return new ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader: `uniform float seconds, sunset;
        varying vec2 surfaceUV;
        varying vec3 localPoint;
        ${source}`,
    })
  }
  const sky = new Mesh(new SphereGeometry(5600, 48, 24), shader(skyShader))
  sky.material.side = BackSide
  sky.material.depthWrite = false
  sky.renderOrder = -2
  sky.material.depthTest = false
  const harbor = createHarborReflector()
  scene.add(sky, harbor.water)
  const apron = new Mesh(new PlaneGeometry(apronSize, apronSize), new ShaderMaterial({
    uniforms: { satellite: { value: null }, brightness: { value: 1 } },
    vertexShader,
    fragmentShader: `${blendShader}
      varying vec2 surfaceUV;
      varying vec3 localPoint;
      uniform sampler2D satellite;
      uniform float brightness;
      void main() {
        vec4 pixel = texture2D(satellite, surfaceUV);
        float nearSea = 1. - smoothstep(-465., -400., localPoint.y);
        float opacity = mix(1. - nearSea, 1., smoothstep(14.,48.,cameraPosition.y));
        gl_FragColor = vec4(pow(pixel.rgb * brightness, vec3(2.2)), opacity * pixel.a * coastOpacity(surfaceUV, cameraPosition.y));
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
  }))
  apron.rotation.x = -Math.PI / 2
  apron.position.set(50, .065, 0)
  const abortBlend = loadCoastalBlend(canvas => {
    apron.material.uniforms.satellite.value = new CanvasTexture(canvas)
    scene.add(apron)
  })
  const fog = new FogExp2('#c7e0f2', 0.00046)
  scene.fog = fog
  const loader = new TextureLoader()
  const grid = imageryGrid(13)
  const { tileSize, centerX, centerY } = grid
  const ground = new PlaneGeometry(tileSize, tileSize)
  const maps: MeshBasicMaterial[] = []
  let disposed = false
  for (let column = Math.floor(centerX) - 1; column <= Math.floor(centerX) + 1; column++) {
    for (let row = Math.floor(centerY) - 1; row <= Math.floor(centerY) + 1; row++) {
      const material = new MeshBasicMaterial({ color: '#39586e' })
      maps.push(material)
      const patch = new Mesh(ground, material)
      patch.rotation.x = -Math.PI / 2
      patch.position.set((column + .5 - centerX) * tileSize, -2, (row + .5 - centerY) * tileSize)
      scene.add(patch)
      const url = grid.url(column, row)
      loader.load(url, texture => {
        if (disposed) {
          texture.dispose()
          return
        }
        texture.colorSpace = SRGBColorSpace
        material.map = texture
        material.color.setScalar(apron.material.uniforms.brightness.value ** 2.2)
        material.needsUpdate = true
      })
    }
  }
  return {
    lighting(state: SkyLighting) {
      const { sun, moon, mapBrightness } = state
      uniforms.sunRay.value.set(sun.x, sun.z, -sun.y)
      uniforms.moonRay.value.set(moon.x, moon.z, -moon.y)
      uniforms.sunset.value = state.sunset
      uniforms.daylight.value = state.daylight
      uniforms.night.value = state.night
      fog.color.setRGB(.36 + .47 * state.daylight, .47 + .44 * state.daylight, .66 + .30 * state.daylight, SRGBColorSpace)
      fog.color.lerp(new Color('#182943'), state.night).lerp(new Color('#ffb57e'), state.sunset * .65)
      apron.material.uniforms.brightness.value = mapBrightness
      for (const material of maps) {
        if (material.map) material.color.setScalar(mapBrightness ** 2.2)
        else material.color.set('#39586e').multiplyScalar(mapBrightness ** 2.2)
      }
      harbor.lighting(state)
    },
    update(camera: PerspectiveCamera) {
      sky.position.copy(camera.position)
      const fraction = aerialProjection(camera.position.y)
      apron.scale.setScalar(1 - fraction)
      apron.position.set(50, .065, 0).lerp(camera.position, fraction)
      harbor.update(camera)
      uniforms.seconds.value = performance.now() / 1000
    },
    dispose() {
      disposed = true
      abortBlend()
      apron.material.uniforms.satellite.value?.dispose()
      harbor.water.geometry.dispose()
      harbor.water.dispose()
      ground.dispose()
      for (const material of maps) {
        material.map?.dispose()
        material.dispose()
      }
      for (const mesh of [sky, apron]) {
        mesh.geometry.dispose()
        mesh.material.dispose()
      }
    },
  }
}
