import { Mesh, ShaderMaterial } from 'three'
import type { SandboxWeather } from '../../rendering/environment'
import { Surfaces, type Street } from '../geometry'
import { declarations, type CityUniforms } from '../materials'

// Two directional carriageways. The simulated queue extends back from the intersection at peak times.
export function createTraffic(streets: Street[], uniforms: CityUniforms) {
  const ribbons = new Surfaces()
  for (const [width, corridor, points] of streets) {
    if (!corridor) continue
    const [x, z] = points[0]
    const [endX, endZ] = points[points.length - 1]
    const length = Math.max(.01, Math.hypot(endX-x,endZ-z))
    ribbons.strip(points, .23, width * .58, [corridor, (endX-x)/length, (endZ-z)/length])
  }
  const rush = { value: 0 }
  const phase = { value: 0 }
  const material = new ShaderMaterial({
    uniforms: { ...uniforms, rush, phase },
    transparent: true, depthWrite: false,
    vertexShader: declarations + /* glsl */ `
      attribute vec3 info;
      void main() {
        world = position;
        vec2 side = vec2(info.z,-info.y);
        vec3 expanded = position;
        expanded.xz -= side * uv.x * smoothstep(900.,10000.,cameraPosition.y) * 11.;
        data = info;
        meters = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(expanded,1.);
      }
    `,
    fragmentShader: declarations + /* glsl */ `
      uniform float rush, phase;
      void main() {
        vec2 offset = world.xz - vec2(286.,177.);
        float d = dot(offset,data.yz);
        float inbound = 1.-smoothstep(-20.,20.,d);
        float busy = 1.-smoothstep(75.,470.,abs(d));
        float local = 1.-smoothstep(520.,940.,length(offset));
        float delay = rush*mix(.54+.21*sin(floor(d/275.)+data.x),.34+.29*busy+.31*inbound,local) + wet*.13;
        delay += .13*cos(floor(d / 112.)*1.8 + data.x*2.4) + .045 * data.y;
        float slow = step(.42,delay);
        float jam = step(.78,delay);
        vec3 color = mix(vec3(.024,1.,.62),vec3(1.6,.45,.022),slow);
        color = mix(color,vec3(1.9,.04,.021),jam);
        float velocity = mix(mix(16.,7.,slow),2.,jam);
        float arrow = fract((d-phase*velocity+abs(meters.x)*3.)/25.);
        float pulse = smoothstep(.78,.97,arrow);
        float lateral = abs(meters.x);
        float core = 1.-smoothstep(.33,.48,lateral);
        float fade = 1.-smoothstep(980.,2200.,distance(cameraPosition.xz,world.xz)-cameraPosition.y*1.55);
        fade *= 1.-smoothstep(4950.,5040.,length(world.xz));
        float opacity = (.19+.61*core)*(1.-smoothstep(.55,1.,lateral));
        gl_FragColor = vec4(color * (.44+1.25*pulse+.25*core),opacity*fade);
      }
    `,
  })
  const mesh = new Mesh(ribbons.geometry(), material)
  mesh.renderOrder = 5
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  return {
    mesh,
    set({ minutes }: SandboxWeather) {
      const peak = (center: number) => Math.exp(-(((minutes - center) / 88) ** 2))
      rush.value = .22 + .78 * Math.max(peak(495), peak(1065))
    },
    update(seconds: number) { phase.value = reducedMotion.matches ? 0 : seconds },
  }
}
