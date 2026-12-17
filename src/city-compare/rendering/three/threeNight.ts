import {
  HalfFloatType,
  MeshStandardMaterial,
  SpotLight,
  Vector2,
  WebGLRenderTarget,
  type PerspectiveCamera,
  type Scene,
  type WebGLRenderer,
} from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { streetLamps } from '../../nightLighting'
import { streetShader } from '../materials/streetShader'

function createBloom(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera) {
  const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType })
  const composer = new EffectComposer(renderer, target)
  const bloom = new UnrealBloomPass(new Vector2(1, 1), .3, .25, .56)
  const output = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, amount: { value: 0 } },
    vertexShader: `varying vec2 coords;
      void main() {
        coords = uv;
        gl_Position = vec4(position.xy, 0., 1.);
      }`,
    fragmentShader: `uniform sampler2D tDiffuse;
      uniform float amount;
      varying vec2 coords;
      void main() {
        vec3 color = texture2D(tDiffuse, coords).rgb;
        vec2 pixel = .65 / vec2(textureSize(tDiffuse, 0));
        vec3 neighbors = .25 * (texture2D(tDiffuse, coords + pixel.xy).rgb + texture2D(tDiffuse, coords - pixel.xy).rgb
          + texture2D(tDiffuse, coords + vec2(pixel.x, -pixel.y)).rgb + texture2D(tDiffuse, coords + vec2(-pixel.x, pixel.y)).rgb);
        float edge = smoothstep(.025, .24, length(color - neighbors));
        color = mix(color, neighbors, .26 * edge) * (1. + .1 * amount);
        float peak = max(max(color.r, color.g), color.b);
        float shoulder = max(peak - .64, 0.);
        float mapped = min(peak, .64) + .36 * shoulder / (.36 + shoulder);
        color *= mix(1., mapped / max(.0001, peak), amount);
        gl_FragColor = vec4(color, 1.);
        #include <colorspace_fragment>
      }`,
  })
  composer.addPass(new RenderPass(scene, camera))
  composer.addPass(bloom)
  composer.addPass(output)
  return {
    draw(amount: number) {
      const { width, height } = renderer.domElement
      if (target.width !== width || target.height !== height) composer.setSize(width, height)
      bloom.strength = .3 * amount
      output.uniforms.amount.value = amount
      composer.render()
    },
    dispose() {
      bloom.materialHighPassFilter.dispose()
      bloom.dispose()
      output.dispose()
      composer.dispose()
    },
  }
}

export function createThreeNight(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera) {
  const lamps = streetLamps()
  const amount = { value: 0 }
  const patched = new WeakSet<MeshStandardMaterial>()
  const supported = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float')
  let bloom: ReturnType<typeof createBloom> | undefined
  // 复用三个聚光灯，按相机位置分配给最近的路灯。
  const spots = Array.from({ length: 3 }, () => {
    const spot = new SpotLight('#ffcb8d', 0, 14, 1.02, .78, 2)
    scene.add(spot, spot.target)
    return spot
  })
  function illuminate() {
    const { x, y, z } = camera.position
    for (const spot of spots) spot.intensity = 0
    if (!amount.value || y > 36)
      return
    const nearby = []
    for (const lamp of lamps) {
      const distance = Math.hypot(lamp.east - x, lamp.north + z, y - 5.6)
      if (distance < 36) nearby.push({ lamp, distance })
    }
    nearby.sort((first, second) =>
      first.distance - second.distance)
    for (const [index, { lamp, distance }] of nearby.slice(0, spots.length).entries()) {
      const spot = spots[index]
      spot.position.set(lamp.east, 5.55, -lamp.north)
      spot.target.position.set(lamp.east, 0, -lamp.north + 1.9)
      spot.intensity = 82 * amount.value * Math.min(1, (36 - distance) / 14)
    }
  }
  return {
    patch(material: MeshStandardMaterial) {
      // 瓦片可反复进入视野，每个材质只安装一次着色器编译回调。
      if (patched.has(material))
        return
      patched.add(material)
      material.onBeforeCompile = shader => {
        shader.uniforms.uNightAmount = amount
        shader.vertexShader = `varying vec3 streetPoint;\n${shader.vertexShader}`.replace('#include <project_vertex>', `
          #include <project_vertex>
          vec3 streetWorld = (modelMatrix * vec4(transformed, 1.)).xyz;
          streetPoint = vec3(streetWorld.x, -streetWorld.z, streetWorld.y);`)
        shader.fragmentShader = `uniform float uNightAmount; varying vec3 streetPoint;\n${streetShader}\n${shader.fragmentShader}`
          .replace('#include <emissivemap_fragment>', `
            #include <emissivemap_fragment>
            if (uNightAmount > 0.) {
              vec3 eye = normalize(vec3(cameraPosition.x, -cameraPosition.z, cameraPosition.y) - streetPoint);
              totalEmissiveRadiance += uNightAmount * streetRadiance(streetPoint, eye, diffuseColor.rgb);
            }`)
      }
      material.needsUpdate = true
    },
    draw(strength: number) {
      amount.value = strength
      illuminate()
      // 夜景需要泛光且显卡支持浮点缓冲时才创建后处理，其他帧直接绘制。
      if (supported && strength > .001) {
        bloom ??= createBloom(renderer, scene, camera)
        bloom.draw(strength)
      } else {
        bloom?.dispose()
        bloom = undefined
        renderer.render(scene, camera)
      }
    },
    dispose() {
      bloom?.dispose()
      for (const spot of spots) spot.dispose()
    },
  }
}
