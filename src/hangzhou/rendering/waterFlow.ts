import { Mesh, MeshStandardMaterial, type Object3D } from 'three'
import { CustomShader, TextureUniform, UniformType } from 'cesium'

// 两组低速法线采样，保留底色、粗糙度、clearcoat 和几何岸线。
const flowA = [0.004, 0.0015] as const
const flowB = [-0.0015, 0.0025] as const

export function createThreeWaterFlow(sandbox: boolean) {
  const seconds = { value: 0 }
  const darkness = { value: 0 }
  return {
    attach(root: Object3D) {
      root.traverse(object => {
        if (!(object instanceof Mesh)) return
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
          if (!(material instanceof MeshStandardMaterial) || !material.normalMap) continue
          material.onBeforeCompile = shader => {
            if (sandbox) {
              shader.uniforms.uDarkness = darkness
              shader.fragmentShader = 'uniform float uDarkness;\n' + shader.fragmentShader.replace(
                '#include <opaque_fragment>',
                [
                  'float grazing = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);',
                  'vec3 skyTint = mix(vec3(0.19,0.37,0.46), vec3(0.013,0.032,0.057), uDarkness);',
                  'float sheen = 0.19 + 0.54 * grazing * grazing;',
                  'outgoingLight = mix(outgoingLight, skyTint, sheen);',
                  '#include <opaque_fragment>',
                ].join('\n'),
              )
            }
            shader.uniforms.uWaterSeconds = seconds
            shader.fragmentShader = 'uniform float uWaterSeconds;\n' + shader.fragmentShader
            shader.fragmentShader = shader.fragmentShader.replace(
              '#include <normal_fragment_maps>',
              [
                '#ifdef USE_NORMALMAP_TANGENTSPACE',
                'vec3 riverA = texture2D(normalMap, vNormalMapUv + uWaterSeconds * vec2(0.004, 0.0015)).xyz * 2.0 - 1.0;',
                'vec3 riverB = texture2D(normalMap, vNormalMapUv + uWaterSeconds * vec2(-0.0015, 0.0025)).xyz * 2.0 - 1.0;',
                'vec3 riverN = normalize(mix(riverA, riverB, 0.4));',
                sandbox ? 'riverN.xy *= normalScale * 0.35;' : 'riverN.xy *= normalScale;',
                'normal = normalize(tbn * riverN);',
                '#endif',
              ].join('\n'),
            )
          }
          material.customProgramCacheKey = () => sandbox ? 'hangzhou-sandbox-river' : 'hangzhou-calm-river-v1'
          material.needsUpdate = true
        }
      })
    },
    update(time: number, night: number) { seconds.value = time; darkness.value = night },
  }
}

export function createCesiumWaterFlow() {
  return new CustomShader({
    uniforms: {
      uWaterSeconds: { type: UniformType.FLOAT, value: 0 },
      uRiverNormal: { type: UniformType.SAMPLER_2D, value: new TextureUniform({
        url: new URL(import.meta.env.BASE_URL + 'water/water_normal_4096.png', location.href).href,
        repeat: true,
      }) },
    },
    fragmentShaderText: [
      'void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {',
      'vec2 uv = fsInput.attributes.texCoord_0;',
      'vec3 a = texture(uRiverNormal, uv + uWaterSeconds * vec2(' + flowA.join(',') + ')).xyz * 2.0 - 1.0;',
      'vec3 b = texture(uRiverNormal, uv + uWaterSeconds * vec2(' + flowB.join(',') + ')).xyz * 2.0 - 1.0;',
      'vec3 wave = normalize(mix(a, b, 0.4));',
      'vec3 n = normalize(fsInput.attributes.normalEC);',
      'vec3 dx = dFdx(fsInput.attributes.positionEC);',
      'vec3 dy = dFdy(fsInput.attributes.positionEC);',
      'vec2 ux = dFdx(uv); vec2 uy = dFdy(uv);',
      'vec3 t = cross(dy, n) * ux.x + cross(n, dx) * uy.x;',
      'vec3 q = cross(dy, n) * ux.y + cross(n, dx) * uy.y;',
      'float lengthSquared = max(dot(t,t),dot(q,q));',
      'if (lengthSquared > 1e-12) {',
      'float inverseLength = inversesqrt(lengthSquared);',
      'material.normalEC = normalize(mat3(t * inverseLength, q * inverseLength, n) * vec3(wave.xy * 1.25, wave.z));',
      '}',
      '}',
    ].join('\n'),
  })
}
