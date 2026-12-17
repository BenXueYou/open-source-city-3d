import { Shape, ShapeGeometry } from 'three'
import { Reflector } from 'three/addons/objects/Reflector.js'
import manifest from '../../../../public/city-compare/manifest.json'

const waterShader = {
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 reflectionUV;
    varying vec3 surfacePosition;

    void main() {
      vec4 localPosition = vec4(position, 1.0);
      surfacePosition = (modelMatrix * localPosition).xyz;
      reflectionUV = textureMatrix * localPosition;
      gl_Position = projectionMatrix * modelViewMatrix * localPosition;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    varying vec4 reflectionUV;
    varying vec3 surfacePosition;

    void main() {
      vec2 uv = reflectionUV.xy / reflectionUV.w;
      vec2 ripples = vec2(
        sin(surfacePosition.x * 46.0 + surfacePosition.z * 88.0),
        sin(surfacePosition.z * 72.0 - surfacePosition.x * 23.0)
      );
      vec3 reflectedLight = texture2D(tDiffuse, uv + ripples * 0.0011).rgb;
      float facing = clamp(normalize(cameraPosition - surfacePosition).y, 0.0, 1.0);
      float grazing = pow(1.0 - facing, 3.0);
      gl_FragColor = vec4(mix(color, reflectedLight, 0.36 + grazing * 0.61), 1.0);
      #include <colorspace_fragment>
    }
  `,
}

// 使用 Three.js 平面镜渲染街角水洼，并在材质里扰动倒影采样。
export function createPuddleReflection() {
  const { outline, height } = manifest.puddle
  const [east, north] = outline[0]
  const shape = new Shape()
  shape.moveTo(0, 0)
  for (const [x, y] of outline.slice(1)) shape.lineTo(x - east, y - north)
  shape.closePath()

  const mirror = new Reflector(new ShapeGeometry(shape), {
    color: '#263331',
    textureWidth: 768,
    textureHeight: 384,
    multisample: 0,
    shader: waterShader,
  })
  mirror.rotation.x = -Math.PI / 2
  mirror.position.set(east, height + 0.001, -north)
  return mirror
}
