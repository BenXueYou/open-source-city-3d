import {
  AdditiveBlending, BoxGeometry, BufferGeometry, Float32BufferAttribute, Group,
  InstancedMesh, MeshStandardMaterial, Object3D, Points, ShaderMaterial, Vector3,
} from 'three'
import type { Street } from '../geometry'
import { promenade } from './landscape'
import type { CityUniforms } from '../materials'

// Match the 32 m spacing of the warm pools in the road material.
export function streetLights(streets: Street[], uniforms: CityUniforms) {
  const lamps: Vector3[] = []
  const walk: Street = [8, 0, promenade]
  for (const [width, corridor, line] of [...streets.filter(([, id]) => id === 1 || id === 2), walk]) {
    let next = corridor ? 0 : 32
    for (let i = 1; i < line.length; i++) {
      const [x, z] = line[i - 1]
      const dx = line[i][0]-x
      const dz = line[i][1]-z
      const length = Math.hypot(dx, dz)
      const side = corridor ? width*.5 + .45 : 3.88
      for (; next < length; next += 32) {
        const a = x + (dx*next - dz*side)/length
        const b = z + (dz*next + dx*side)/length
        if (a*a+b*b < 1100**2 && Math.hypot(a-286,b-177) > 24) {
          lamps.push(new Vector3(a, corridor ? 8.4 : 4.8, b))
        }
      }
      next -= length
    }
  }
  const group = new Group()
  const fixture = new MeshStandardMaterial({ color: '#394249', metalness: .45 })
  const posts = new InstancedMesh(new BoxGeometry(.14,1,.14), fixture, lamps.length)
  const heads = new InstancedMesh(new BoxGeometry(.56,.52,.56), fixture, lamps.length)
  const model = new Object3D()
  lamps.forEach((lamp,i) => {
    model.position.copy(lamp).y *= .5
    model.scale.y = lamp.y
    model.updateMatrix()
    posts.setMatrixAt(i, model.matrix)
    model.position.copy(lamp)
    model.scale.y = 1
    model.updateMatrix()
    heads.setMatrixAt(i, model.matrix)
  })
  const positions = new BufferGeometry()
  positions.setAttribute('position', new Float32BufferAttribute(lamps.flatMap(lamp => lamp.toArray()), 3))
  const glow = new Points(positions, new ShaderMaterial({
    uniforms, transparent: true, blending: AdditiveBlending, depthWrite: false,
    vertexShader: /* glsl */ `
      varying float fade;
      void main() {
        vec4 p = modelViewMatrix * vec4(position,1.);
        fade = 1.-smoothstep(520.,1350.,-p.z);
        p.z += .48;
        gl_PointSize = clamp(8800./-p.z,7.,180.);
        gl_Position = projectionMatrix*p;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float darkness, dusk, wet;
      varying float fade;
      void main() {
        float r = length(gl_PointCoord-.5)*2.;
        float bulb = 4.*(1.-smoothstep(.04,.14,r));
        float halo = max(0.,exp(-r*4.)-.019)*(.62+.35*wet);
        gl_FragColor = vec4(1.,.48,.15,1.) * vec4(vec3((bulb+halo)*fade*(darkness+.6*dusk+.2*wet)),1.);
      }
    `,
  }))
  glow.renderOrder = 6
  group.add(posts,heads,glow)
  return group
}
