import {
  BackSide,
  Color,
  Fog,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
  type Scene,
  type PerspectiveCamera,
  type HemisphereLight,
  type DirectionalLight,
  type WebGLRenderer,
} from "three";
import { appearance } from './appearance'

export type Weather = "day" | "sunset" | "night" | "rain";
export type SandboxWeather = { minutes: number; conditions: 'clear' | 'overcast' | 'rain' }
export type EnvironmentSetting = Weather | SandboxWeather
export const environments = {
  day: {
    sky: "#7fa8c5",
    horizon: "#c3d2da",
    light: "#fff3dc",
    ambient: 1.45,
    sun: 2.1,
    night: 0,
    rain: 0,
    clouds: 0.4,
  },
  sunset: {
    sky: "#525d82",
    horizon: "#dda17c",
    light: "#ffb976",
    ambient: 0.8,
    sun: 1.5,
    night: 0.15,
    rain: 0,
    clouds: 0.5,
  },
  night: {
    sky: "#050c20",
    horizon: "#203149",
    light: "#a7c7ef",
    ambient: 0.55,
    sun: 0.55,
    night: 1,
    rain: 0,
    clouds: 0.13,
  },
  rain: {
    sky: "#424f5a",
    horizon: "#7b8c97",
    light: "#d4e0e9",
    ambient: 0.85,
    sun: 0.55,
    night: 0,
    rain: 1,
    clouds: 0.92,
  },
};
export const weatherFunctions = [
  "float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}",
  "float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}",
  "vec3 weatherSky(vec3 r,vec3 sky,vec3 horizon,float night,float clouds,float seconds){vec3 c=mix(horizon,sky,smoothstep(0.,.8,max(r.y,0.)));vec2 u=r.xz/max(.15,r.y+.25)*2.;float n=noise(u+vec2(seconds*.005,0.))*.65+noise(u*3.)*.35;float cloud=smoothstep(1.-clouds,.98-clouds*.35,n)*smoothstep(0.,.22,r.y);c=mix(c,mix(vec3(.91,.94,.97),vec3(.2,.25,.32),night),cloud*.7);vec2 s=vec2(atan(r.z,r.x)*100.,asin(clamp(r.y,-1.,1.))*100.);float star=step(.992,hash(floor(s)))*pow(max(0.,1.-length(fract(s)-.5)*2.),8.);return c+star*night*(1.-cloud)*smoothstep(0.,.25,r.y)*vec3(.75,.86,1.);}",
  "float weatherRain(vec2 uv,float seconds){float column=floor((uv.x+uv.y*.17)/13.);float y=fract(uv.y/180.+seconds*(1.8+hash(vec2(column,2.))));float line=pow(max(0.,1.-abs(fract((uv.x+uv.y*.17)/13.)-.5)*2.),16.);return line*smoothstep(.75,1.,y)*step(.35,hash(vec2(column,3.)));}",
].join("\n");

type EnvironmentTarget = typeof environments.day & { direction?: [number, number, number] }

export function resolveEnvironment(setting: EnvironmentSetting): EnvironmentTarget {
  if (typeof setting === 'string') return environments[setting]
  const angle = (setting.minutes / 1440 - .5) * Math.PI * 2
  const altitude = Math.cos(angle)
  const midday = Math.min(1, Math.max(0, (altitude + .13) / .48))
  const daylight = midday * midday * (3 - 2 * midday)
  const twilight = Math.max(0, 1 - Math.abs(altitude - .10) / .24)
  const cloudCover = setting.conditions === 'clear' ? 0 : setting.conditions === 'overcast' ? .65 : 1
  function color(key: 'sky' | 'horizon' | 'light') {
    const dayColor = { sky: '#709abe', horizon: '#c2d5e1', light: '#fff4e5' }[key]
    return '#' + new Color(environments.night[key]).lerp(new Color(dayColor), daylight)
      .lerp(new Color(environments.sunset[key]), twilight * .65 * (1 - cloudCover))
      .lerp(new Color(environments.rain[key]), cloudCover * (.12 + daylight * .6)).getHexString()
  }
  return {
    sky: color('sky'), horizon: color('horizon'), light: color('light'),
    ambient: .45 + daylight * (1.02 - .35 * cloudCover),
    sun: .25 + daylight * (1.94 - 1.55 * cloudCover),
    night: 1 - daylight,
    rain: Number(setting.conditions === 'rain'),
    clouds: .22 + daylight * .12 + .60 * cloudCover,
    direction: [-Math.sin(angle), Math.max(.13, altitude), .55],
  }
}

export function createEnvironment(
  scene: Scene,
  renderer: WebGLRenderer,
  ambient: HemisphereLight,
  sun: DirectionalLight,
  transparent: boolean,
) {
  let target: EnvironmentSetting = "day";
  let preset = resolveEnvironment(target);
  let previous = performance.now();
  const skyColor = new Color(environments.day.sky);
  const horizon = new Color(environments.day.horizon);
  const state = { ambient: 1.45, sun: 2.1, night: 0, rain: 0, clouds: 0.4 };
  const uniforms = {
    zenith: { value: skyColor },
    horizon: { value: horizon },
    night: { value: 0 },
    rain: { value: 0 },
    clouds: { value: 0.4 },
    seconds: { value: 0 },
    sandbox: { value: false },
  };
  const sky = new Mesh(
    new SphereGeometry(1, 24, 12),
    new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      depthTest: false,
      uniforms,
      vertexShader:
        "varying vec3 ray;void main(){ray=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader:
        "varying vec3 ray;uniform vec3 zenith,horizon;uniform float night,clouds,seconds;uniform bool sandbox;" +
        weatherFunctions +
        `void main(){
          vec3 r = normalize(ray);
          vec3 c = weatherSky(r,zenith,horizon,night,clouds,seconds);
          vec3 base = vec3(.0262,.0395,.0296);
          if (sandbox) {
            base = mix(vec3(.06,.098,.095),vec3(.006,.013,.024),night);
            c = mix(base,c,smoothstep(-.13,-.035,r.y));
          } else {
            c = mix(base,c,smoothstep(-.015,.025,r.y));
          }
          gl_FragColor = vec4(c,1.);
          #include <colorspace_fragment>
        }`,
    }),
  );
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  scene.add(sky);
  const rain = new Mesh(
    new SphereGeometry(1, 16, 8),
    new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      depthTest: false,
      transparent: true,
      uniforms,
      vertexShader:
        "void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader:
        "uniform float rain,seconds;" +
        weatherFunctions +
        "void main(){gl_FragColor=vec4(.73,.83,.9,weatherRain(gl_FragCoord.xy,seconds)*rain*.42);}",
    }),
  );
  rain.frustumCulled = false;
  rain.renderOrder = 1000;
  scene.add(rain);
  return {
    set(value: EnvironmentSetting) {
      target = value;
      uniforms.sandbox.value = typeof value !== 'string';
      preset = resolveEnvironment(value);
    },
    update(camera: PerspectiveCamera, showSky: boolean) {
      const now = performance.now();
      const blend = 1 - Math.exp(-Math.min(0.1, (now - previous) / 1000) * 3);
      previous = now;
      skyColor.lerp(new Color(preset.sky), blend);
      horizon.lerp(new Color(preset.horizon), blend);
      for (const key of Object.keys(state) as (keyof typeof state)[])
        state[key] += (preset[key] - state[key]) * blend;
      ambient.intensity = state.ambient;
      ambient.color.lerp(
        new Color(typeof target === 'string' ? target === 'night' ? '#90aaca' : '#dce7ef' : '#c3d9ef'),
        blend,
      );
      sun.color.lerp(new Color(preset.light), blend);
      sun.intensity = state.sun;
      if (preset.direction) {
        const [x, y, z] = preset.direction;
        sun.position.set(sun.position.x + (x - sun.position.x) * blend,
          sun.position.y + (y - sun.position.y) * blend,
          sun.position.z + (z - sun.position.z) * blend);
      }
      renderer.toneMappingExposure = preset.rain ? 0.95 : 1.05;
      uniforms.night.value = state.night;
      uniforms.clouds.value = state.clouds;
      uniforms.rain.value = state.rain;
      uniforms.seconds.value = now / 1000;
      sky.visible = showSky;
      sky.position.copy(camera.position);
      sky.scale.setScalar(Math.max(10, camera.far * 0.5));
      rain.visible = state.rain > 0.005 && camera.position.y < 10000;
      rain.position.copy(camera.position);
      rain.scale.setScalar(Math.max(5, camera.near * 3));
      if (scene.fog instanceof Fog) {
        scene.fog.color.copy(horizon);
        // 低空用空气透视拉开前后楼群，拉高相机后逐渐放远雾界。
        const sandbox = typeof target !== 'string';
        const near = sandbox ? Math.max(350, camera.position.y * 1.4) : 15000;
        const far = sandbox ? Math.max(5100, camera.position.y * 5.5) : 100000;
        scene.fog.near = near * (1 - state.rain) + 250 * state.rain;
        scene.fog.far = far * (1 - state.rain) + (sandbox ? 3300 : 6000) * state.rain;
      }
      if (!transparent) scene.background = new Color(appearance.background);
      return state.night;
    },
    dispose() {
      scene.remove(sky, rain);
      sky.geometry.dispose();
      sky.material.dispose();
      rain.geometry.dispose();
      rain.material.dispose();
    },
  };
}
