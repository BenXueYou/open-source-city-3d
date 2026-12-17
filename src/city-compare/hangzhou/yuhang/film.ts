import {
  HalfFloatType, LinearMipmapLinearFilter, Mesh, OrthographicCamera, PlaneGeometry,
  Matrix4, Scene, ShaderMaterial, Vector3, WebGLRenderTarget, type PerspectiveCamera, type WebGLRenderer,
} from 'three'
import { weatherFunctions } from '../environment'
import type { CityUniforms } from './materials'
import { createAdaptiveResolution } from '../../comparison/adaptiveResolution'

// A single HDR target supplies the full-resolution image and the wider glow samples.
export function createFilm(renderer: WebGLRenderer, uniforms: CityUniforms) {
  const hdr = renderer.extensions.has('EXT_color_buffer_float')
  const buffer = new WebGLRenderTarget(1, 1, {
    type: hdr ? HalfFloatType : undefined, samples: 2,
    generateMipmaps: true, minFilter: LinearMipmapLinearFilter,
  })
  const screen = new Scene()
  const camera = new OrthographicCamera(-1,1,1,-1,0,1)
  const sun = new Vector3()
  const rays = new Matrix4()
  const eye = new Vector3()
  const quality = createAdaptiveResolution()
  const started = performance.now()
  let last = started
  let scale = 1
  quality.reset(started)
  const plane = new Mesh(new PlaneGeometry(2,2), new ShaderMaterial({
    uniforms: { ...uniforms, frame: { value: buffer.texture }, sunScreen: { value: sun },
      rays: { value: rays }, eye: { value: eye } },
    vertexShader: 'varying vec2 tex; void main(){tex=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: weatherFunctions + /* glsl */ `
      uniform sampler2D frame;
      uniform vec3 sunScreen;
      uniform mat4 rays;
      uniform vec3 eye;
      uniform float elapsed, wet, darkness, dusk;
      varying vec2 tex;
      void main(){
        vec3 c = texture2D(frame,tex).rgb;
        vec3 halo = textureLod(frame,tex,2.).rgb*.42 + textureLod(frame,tex,4.).rgb*.36 + textureLod(frame,tex,6.).rgb*.22;
        c += max(halo-.22,0.)*(.13+.19*darkness+.12*wet);
        c += halo * (.035+.07*wet);
        if (eye.y > 1750.) {
          vec3 ray = (rays * vec4(tex*2.-1.,.0,1.)).xyz;
          float radius = length(eye.xz - ray.xz*eye.y/min(ray.y,-.001));
          float blend = smoothstep(1750.,6400.,eye.y);
          vec3 outside = vec3(.014,.031,.047);
          c = mix(c*mix(1.,1.45,blend),outside,blend*smoothstep(5000.,5540.,radius));
          c += vec3(.11,.44,.4)*blend*(1.-smoothstep(4.,26.,abs(radius-5000.)));
        }
        if (dusk>.01 && sunScreen.z>0.) {
          vec2 offset = (tex-sunScreen.xy)*vec2(sunScreen.z,1.);
          float visibility = smoothstep(1.,3.,textureLod(frame,sunScreen.xy,3.).r);
          float shafts = 0.;
          for (int i=0; i<8; i++) {
            vec2 coord = mix(tex,sunScreen.xy,float(i)*.12);
            shafts += smoothstep(.38,1.2,textureLod(frame,coord,3.).r);
          }
          float glow = (.37 + shafts*.055) * exp(-length(offset)*5.8);
          c += vec3(1.,.35,.085) * glow * dusk * visibility;
        }
        float vignette = dot(tex-.5,tex-.5);
        c *= (1.-.74*vignette) * (1.12+.24*dusk+.18*darkness);
        c += vec3(.002,.005,.009);
        gl_FragColor = vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        if (wet>.005) {
          float rain = weatherRain(gl_FragCoord.xy,elapsed) + .54*weatherRain(gl_FragCoord.xy*1.67,elapsed*.81);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(.75,.85,.97),rain*wet*.32);
        }
        gl_FragColor.rgb += (hash(gl_FragCoord.xy)-.5)*.011;
      }
    `,
  }))
  screen.add(plane)
  return {
    render(scene: Scene, view: PerspectiveCamera, width: number, height: number) {
      sun.copy(uniforms.solar.value).multiplyScalar(2000).add(view.position).project(view)
      const visible = sun.z < 1 && Math.abs(sun.x) < 1 && Math.abs(sun.y) < 1
      sun.set(sun.x*.5+.5, sun.y*.5+.5, visible ? view.aspect : 0)
      eye.copy(view.position)
      rays.copy(view.matrixWorld).setPosition(0,0,0).multiply(view.projectionMatrixInverse)
      const now = performance.now()
      if (now-last < 1000 && now-started > 1800) scale = quality.observe(now, now-last, started) ?? scale
      last = now
      const resolution = Math.min(scale, 1800/width, 1250/height)
      buffer.setSize(Math.round(width*resolution), Math.round(height*resolution))
      renderer.setRenderTarget(buffer)
      renderer.render(scene, view)
      renderer.setRenderTarget(null)
      renderer.render(screen, camera)
    },
    dispose() { buffer.dispose(); plane.geometry.dispose(); plane.material.dispose() },
  }
}
