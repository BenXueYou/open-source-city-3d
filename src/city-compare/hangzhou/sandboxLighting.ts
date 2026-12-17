import type { Object3D } from 'three'
import { updateWindowMaterials } from '../rendering/three/windowMaterials'

// Use a fixed grid on each facade so individual lights stay put while orbiting.
const windows = `
  vec3 wall = abs(inverseTransformDirection(normal, viewMatrix));
  vec2 axis = wall.x > wall.z ? hzPosition.zx : hzPosition.xz;
  vec2 grid = vec2(axis.x / 3.1, hzPosition.y / 3.9);
  vec2 footprint = fwidth(grid);
  vec2 cell = floor(grid);
  float block = floor(axis.y / 15.0);
  float occupancy = hzHash(cell + block);
  float room = hzHash(floor(cell / vec2(4.0, 1.0)) + block);
  float illuminated = step(0.66, 0.65 * occupancy + 0.35 * room);
  vec2 edge = abs(fract(grid) - 0.5);
  vec2 aa = clamp(footprint * 0.5, 0.01, 0.25);
  vec2 pane = 1.0 - smoothstep(vec2(0.35, 0.27) - aa, vec2(0.35, 0.27) + aa, edge);
  float light = illuminated * pane.x * pane.y;
  float distant = smoothstep(0.6, 2.0, max(footprint.x, footprint.y));
  light = mix(light, 0.036, distant) * (1.0 - smoothstep(0.1, 0.37, wall.y));
  vec3 tint = mix(vec3(1.0, 0.62, 0.28), vec3(0.58, 0.81, 1.0), smoothstep(0.38, 0.7, room));
  outgoingLight += tint * light * hzNight * (0.32 + 0.32 * occupancy);
`

const landmark = `
  vec3 surface = inverseTransformDirection(normal, viewMatrix);
  float rim = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.0);
  float diffuse = max(0.0, dot(surface, normalize(vec3(-0.55,0.68,0.48))));
  vec3 gold = diffuseColor.rgb * vec3(1.1, 0.73, 0.33);
  outgoingLight += gold * hzNight * (0.32 + 0.66 * diffuse + 0.24 * rim);
`

export function attachSandboxLighting(root: Object3D, night: { value: number }) {
  updateWindowMaterials(root, 1, material => {
    const gold = /金铜玻璃|浅金反射玻璃|金色接缝/.test(material.name)
    if (!gold && !/Facade|M_HZ7_Business_|幕墙|反射玻璃|青灰玻璃/.test(material.name)) return
    material.customProgramCacheKey = () => gold ? 'hz-gold' : 'hz-windows'
    material.onBeforeCompile = shader => {
      shader.uniforms.hzNight = night
      shader.vertexShader = 'varying vec3 hzPosition;\n' + shader.vertexShader.replace(
        '#include <project_vertex>',
        'hzPosition = (modelMatrix * vec4(transformed, 1.)).xyz;\n#include <project_vertex>',
      )
      const lighting = gold ? landmark : windows
      shader.fragmentShader = `
        varying vec3 hzPosition;
        uniform float hzNight;
        float hzHash(vec2 p) {
          vec3 q = fract(p.xyx * vec3(.1031,.1030,.0973));
          q += dot(q, q.yzx + 33.33);
          return fract((q.x + q.y) * q.z);
        }
      ` + shader.fragmentShader.replace('#include <opaque_fragment>',
        'if (hzNight > 0.001) { ' + lighting + ' }\n#include <opaque_fragment>')
    }
  })
}
