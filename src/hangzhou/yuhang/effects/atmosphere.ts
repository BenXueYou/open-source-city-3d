import {
  BackSide, Color, DirectionalLight, Fog, HemisphereLight, Mesh, ShaderMaterial, SphereGeometry,
  type PerspectiveCamera, type Scene, type WebGLRenderer,
} from 'three'
import { resolveEnvironment, weatherFunctions, type SandboxWeather } from '../../rendering/environment'
import type { CityUniforms } from '../materials'

const skyFragment = /* glsl */ `
  varying vec3 ray;
  uniform vec3 solar, zenith, skylight;
  uniform float elapsed, darkness, dusk, clouds;
  float cloudField(vec2 p) {
    return noise(p)*.44 + noise(p*2.16)*.25 + noise(p*5.)*.15 + noise(p*11.)*.09 + noise(p*28.)*.07;
  }
  void main() {
    vec3 r = normalize(ray);
    float sun = max(0.,dot(r,solar));
    vec3 amber = vec3(1.,.47,.16);
    vec3 sky = mix(skylight,zenith,smoothstep(.0,.22,r.y));
    vec2 p = r.xz / max(.075, r.y+.09) * vec2(.54,1.2) + elapsed*.005;
    float mist = cloudField(p);
    float density = smoothstep(.42-.18*clouds,.68-.21*clouds,mist)*smoothstep(.015,.11,r.y);
    vec3 cloud = mix(vec3(.92,.99,1.05),vec3(.19,.26,.36),mist) * (1.-darkness*.92);
    cloud += amber*dusk*(.35 + pow(sun,6.)*1.2);
    sky = mix(sky,cloud,density);
    sky += amber * dusk * (.45*pow(sun,9.) + 1.8*pow(sun,130.));
    sky += vec3(1.,.69,.31) * (1.-darkness) * (1.-clouds) * (8.*smoothstep(.99982,.99994,sun)+ .22*pow(sun,35.));
    float angle = atan(r.x,r.z);
    for (int i=0; i<3; i++) {
      float layer = float(i);
      float ridge = .004 + .077*cloudField(vec2(angle*6.,layer*7.)) - layer*.015;
      vec3 mountain = mix(skylight,zenith,.28 + layer*.1) * (.77-layer*.09);
      mountain += amber * dusk * .28 * pow(sun,15.);
      sky = mix(sky,mountain,1.-smoothstep(ridge-.002,ridge+.003,r.y));
    }
    gl_FragColor = vec4(mix(skylight*.83,sky,smoothstep(-.018,.028,r.y)),1.);
  }
`

export function atmosphere(scene: Scene, renderer: WebGLRenderer, uniforms: CityUniforms) {
  const sun = new DirectionalLight()
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  Object.assign(sun.shadow.camera, { left: -570, right: 570, top: 570, bottom: -570, near: 1, far: 2600 })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.normalBias = .36
  sun.shadow.bias = -.00018
  renderer.shadowMap.enabled = true
  renderer.shadowMap.autoUpdate = false
  const skyLight = new HemisphereLight('#c9dfff', '#a69983')
  const fog = new Fog('#dfc5ac', 190, 1920)
  scene.fog = fog
  const zenith = { value: new Color() }
  const clouds = { value: 0 }
  const sky = new Mesh(new SphereGeometry(41000, 32, 16), new ShaderMaterial({
    uniforms: { ...uniforms, zenith, clouds }, side: BackSide, depthWrite: false,
    vertexShader: 'varying vec3 ray; void main(){ray=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: weatherFunctions + skyFragment,
  }))
  sky.renderOrder = -1
  scene.add(sun, skyLight, sky)
  let target = resolveEnvironment('sunset')
  let cover = 0
  let initial = true
  let last = 0
  const day = new Color('#9ac7ea')
  const night = new Color('#122538')
  const sunset = new Color('#ffae73')
  const storm = new Color('#798fa4')
  const warm = new Color('#ffac62')
  const moon = new Color('#789ed3')
  let shadowX = NaN
  let shadowZ = NaN
  return {
    range: () => fog.far,
    set(weather: SandboxWeather) {
      target = resolveEnvironment(weather)
      cover = weather.conditions === 'clear' ? 0 : weather.conditions === 'rain' ? 1 : .78
      const [x, y] = target.direction!
      uniforms.solar.value.set(x, y * .48, -.24).normalize()
      renderer.shadowMap.needsUpdate = true
    },
    update(camera: PerspectiveCamera, seconds: number) {
      const blend = initial ? 1 : 1 - Math.exp(-Math.min(.25, seconds - last)*3.8)
      initial = false
      last = seconds
      sky.position.copy(camera.position)
      // Cache shadows while orbiting inside one neighbourhood.
      const aim = camera.getWorldDirection(sun.target.position)
      aim.multiplyScalar(Math.min(560, camera.position.y / Math.max(.1,-aim.y))).add(camera.position)
      aim.set(Math.round(aim.x/320)*320, 0, Math.round(aim.z/320)*320)
      if (aim.x !== shadowX || aim.z !== shadowZ) {
        renderer.shadowMap.needsUpdate = true
        shadowX = aim.x
        shadowZ = aim.z
      }
      sun.target.updateMatrixWorld()
      sun.position.copy(aim).addScaledVector(uniforms.solar.value,1250)
      uniforms.elapsed.value = seconds
      clouds.value += (cover-clouds.value)*blend
      uniforms.darkness.value += (target.night-uniforms.darkness.value)*blend
      uniforms.wet.value += (target.rain-uniforms.wet.value)*blend
      const dark = uniforms.darkness.value
      const cloud = clouds.value
      const twilight = Math.max(0, 1-Math.abs(uniforms.solar.value.y-.08)*3.5) * (1-dark) * (1-cloud)
      uniforms.dusk.value = twilight
      zenith.value.set(target.sky).lerp(night, dark).multiplyScalar(.65)
      const horizon = uniforms.skylight.value.copy(day).lerp(storm, cloud).lerp(night, dark).lerp(sunset, twilight)
      fog.color.copy(horizon).multiplyScalar(.83)
      fog.near = Math.max(160, camera.position.y*1.04)
      fog.far = Math.max(2160 - 1080*uniforms.wet.value, camera.position.y * 2.8)
      sun.color.set('#fff1db').lerp(warm, twilight).lerp(day, dark)
      sun.intensity = (3.35 + twilight*2.6) * (1-dark*.93) * (1-cloud*.94)
      skyLight.intensity = (1.36 - .31*cloud) * (1-dark*.76)
      skyLight.color.set('#c2deff').lerp(moon,dark)
    },
    dispose() { sun.shadow.dispose() },
  }
}
