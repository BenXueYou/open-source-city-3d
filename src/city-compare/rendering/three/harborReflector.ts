import {
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
  type PerspectiveCamera,
} from 'three'
import { Reflector } from 'three/addons/objects/Reflector.js'
import { harborShader } from '../materials/harborWater'
import type { SkyLighting } from '../skyLighting'

// 为港湾水面配置平面倒影，并随相机更新反射强度。
export function createHarborReflector() {
  const water = new Reflector(new PlaneGeometry(1000, 182), {
    textureWidth: 768,
    textureHeight: 432,
    multisample: 0,
    shader: {
      uniforms: {
        color: { value: null },
        tDiffuse: { value: null },
        textureMatrix: { value: null },
        observer: { value: new Vector3() },
        seconds: { value: 0 },
        sunset: { value: 0 },
        night: { value: 0 },
        keyRay: { value: new Vector3() },
        strength: { value: 0 },
      },
      vertexShader: `
        uniform mat4 textureMatrix;
        varying vec4 mirrorCoords;
        varying vec2 surfaceUV;
        void main() {
          vec3 world = (modelMatrix * vec4(position, 1.)).xyz;
          surfaceUV = (vec2(world.x, -world.z) + vec2(450., 500.)) / vec2(1000., 182.);
          mirrorCoords = textureMatrix * vec4(position, 1.);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform float seconds, sunset, strength, night;
        uniform vec3 keyRay;
        uniform vec3 observer;
        varying vec4 mirrorCoords;
        varying vec2 surfaceUV;
        ${harborShader}
        void main() {
          vec3 point = vec3(surfaceUV * vec2(1000.,182.) - vec2(450.,500.), -.46);
          vec3 eye = normalize(observer - point);
          vec2 distortion;
          vec3 water = harborColor(surfaceUV, eye, seconds, sunset, night, keyRay, distortion);
          if (strength > 0.) {
            vec2 projected = mirrorCoords.xy / mirrorCoords.w;
            vec2 margin = min(projected, 1. - projected);
            vec2 warp = distortion * (.55 + .45 * eye.z);
            vec2 uv = projected + warp * smoothstep(vec2(0.), vec2(.018), margin);
            vec3 image = texture2D(tDiffuse, uv).rgb;
            image = pow(max(image, vec3(0.)), vec3(.4545));
            float facing = pow(1. - clamp(eye.z, 0., 1.), 2.);
            water = mix(water, image * vec3(.83,.94,.98), strength * (.18 + .62 * facing));
          }
          gl_FragColor = vec4(pow(max(water, vec3(0.)), vec3(2.2)), 1.);
          #include <colorspace_fragment>
        }`,
    },
  })
  water.rotation.x = -Math.PI / 2
  water.position.set(50, -.46, 409)
  const uniforms = (water.material as ShaderMaterial).uniforms
  const reflect = water.onBeforeRender
  let primary: PerspectiveCamera
  water.onBeforeRender = function (...args) {
    if (args[2] === primary && uniforms.strength.value > 0) reflect.apply(this, args)
  }
  return {
    water,
    lighting(state: SkyLighting) {
      const { key } = state
      uniforms.keyRay.value.set(key.x, key.y, key.z)
      uniforms.sunset.value = state.sunset
      uniforms.night.value = state.night
    },
    update(camera: PerspectiveCamera) {
      primary = camera
      const position = camera.position
      const reach = Math.min(1, Math.max(0, (48 - position.y) / 34)) * Math.min(1, Math.max(0, (position.z - 230) / 88))
      water.scale.set(1 + 7 * reach, 1 + 24 * reach, 1)
      water.position.z = 318 + 91 * water.scale.y
      const distance = Math.hypot(position.y, Math.max(0, 318 - position.z, position.z - 500))
      uniforms.strength.value = Math.min(1, Math.max(0, (135 - distance) / 65))
      uniforms.observer.value.set(position.x, -position.z, position.y)
      uniforms.seconds.value = performance.now() / 1000
    },
  }
}
