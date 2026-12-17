import {
  CanvasTexture, Color, CylinderGeometry, DoubleSide, Group, IcosahedronGeometry, InstancedMesh,
  Mesh, MeshStandardMaterial, Object3D, PlaneGeometry, SRGBColorSpace, Texture, Vector3,
} from 'three'
import { yuhang } from '../../scene/sandboxSite'
import type { Point } from '../geometry'

export const promenade: Point[] = yuhang.walk.map(([x, , z]) => [x, z])

function seededRandom() {
  let seed = 3859
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

// Crossed cutouts give the crowns a fine silhouette in street views and from above.
export function foliage() {
  const random = seededRandom()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 512
  const ctx = canvas.getContext('2d')!
  for (let i = 0; i < 180; i++) {
    const angle = random()*Math.PI*2
    const radius = Math.sqrt(random()) * (163+22*Math.sin(angle*7.))
    const x = 256 + Math.cos(angle)*radius
    const y = 256 + Math.sin(angle)*radius
    const brightness = 50 + random()*78 + (440-y)*.18
    ctx.strokeStyle = '#49423c'
    ctx.lineWidth = 2.5
    ctx.beginPath()
    ctx.moveTo(256,350)
    ctx.lineTo(x,y)
    ctx.stroke()
    for (let leaf = 0; leaf < 160; leaf++) {
      const offset = random()*6.28
      const length = random()*57
      const value = Math.round(brightness + random()*64 - Math.sin(offset)*20)
      ctx.fillStyle = 'rgb(' + [value,value,value].join(',') + ')'
      ctx.beginPath()
      ctx.ellipse(x+Math.cos(offset)*length, y+Math.sin(offset)*length, 6, 3, offset, 0, Math.PI*2)
      ctx.fill()
    }
  }
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  const leaves = new MeshStandardMaterial({ map: texture, alphaTest: .54, side: DoubleSide, roughness: 1 })
  // Bend the shading normal over the whole crown so crossing cards don't read as flat planes.
  leaves.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', /* glsl */ `
      #include <normal_fragment_begin>
      vec2 offset = vMapUv-.5;
      normal = normalize(mat3(viewMatrix)*vec3(offset.x*.27,.67,offset.y*.27));
    `)
  }
  const interior = new MeshStandardMaterial({ map: texture, roughness: 1 })
  interior.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 crown;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      crown = position;
      vec3 transformed = position * (1.+.11*sin(9.*position.x+2.*position.z)*cos(7.*position.y));
    `)
    shader.fragmentShader = 'varying vec3 crown;\n' + shader.fragmentShader.replace('#include <map_fragment>', `
      vec2 coord = fract((crown.xy + crown.z*vec2(.8,.4))*1.25)*.42+.29;
      vec3 leafColor = texture2D(map,coord).rgb;
      diffuseColor.rgb *= (.29+leafColor*1.22)*(.72+.31*crown.y);
    `)
  }
  return { leaves, interior, bark: new MeshStandardMaterial({ color: '#504438' }) }
}

export function groundPlane(texture: Texture, greens: Group, buildings: Group, roads: Group) {
  texture.anisotropy = 4
  const material = new MeshStandardMaterial({ map: texture, roughness: 1 })
  const coverage = new Vector3()
  material.onBeforeCompile = shader => {
    shader.uniforms.coverage = { value: coverage }
    shader.fragmentShader = 'uniform vec3 coverage;\n' + shader.fragmentShader.replace('#include <map_fragment>', /* glsl */ `
      vec3 mask = texture2D(map, vMapUv).rgb * coverage;
      float grass = smoothstep(.04,.67,mask.r);
      vec3 lawn = mix(vec3(.105,.169,.074),vec3(.052,.154,.069),mask.r);
      vec3 base = mix(vec3(.20,.215,.188),lawn,grass);
      diffuseColor.rgb = mix(base,vec3(.39,.392,.34),mask.b) * (1.-.78*mask.g);
    `)
  }
  const mesh = new Mesh(new PlaneGeometry(11400,11400),material)
  mesh.rotation.x = -Math.PI/2
  mesh.receiveShadow = true
  mesh.onBeforeRender = () => coverage.set(Number(greens.visible),Number(buildings.visible),Number(roads.visible))
  return mesh
}

export function grove(points: Point[], { leaves, interior, bark }: ReturnType<typeof foliage>) {
  const random = seededRandom()
  const group = new Group()
  const model = new Object3D()
  const trunk = new InstancedMesh(new CylinderGeometry(.12, .26, 1, 5), bark, points.length)
  const crowns = new InstancedMesh(new PlaneGeometry(1, 1), leaves, points.length * 3)
  const close = points.filter(([x,z]) => x*x+z*z < 480**2).length
  const core = close ? new InstancedMesh(new IcosahedronGeometry(1, 1), interior, close*4) : undefined
  let part = 0
  const leaf = new Color()
  points.forEach(([x, z], index) => {
    const height = 5.5 + random()*6.8
    model.position.set(x, height*.32, z)
    model.rotation.set(0,0,0)
    model.scale.set(1, height*.74, 1)
    model.updateMatrix()
    trunk.setMatrixAt(index, model.matrix)
    leaf.setHSL(.19 + random()*.094, .33 + random()*.14, .25 + random()*.12)
    if (index % 11 === 2) leaf.set('#c3944f')
    if (core && x*x+z*z < 480**2) {
      for (let lobe = 0; lobe < 4; lobe++) {
        const angle = index*1.8 + lobe*2.1
        const offset = height * (lobe === 3 ? 0 : .17)
        model.position.set(x+Math.sin(angle)*offset, height*(.59+.067*lobe), z+Math.cos(angle)*offset)
        model.rotation.set(0,angle,0)
        model.scale.set(.195*height,.22*height,.205*height)
        model.updateMatrix()
        core.setMatrixAt(part, model.matrix)
        core.setColorAt(part++, leaf.clone().multiplyScalar(.36+.095*lobe))
      }
    }
    for (let i = 0; i < 3; i++) {
      const angle = index * 1.75 + i * 2.094
      model.position.set(x+Math.sin(angle)*height*.11, height*.69, z+Math.cos(angle)*height*.11)
      model.rotation.set(-.34-random()*.7, angle, random()*1.6-.8, 'YXZ')
      model.scale.set(.99*height, .93*height, 1)
      model.updateMatrix()
      crowns.setMatrixAt(3*index+i, model.matrix)
      crowns.setColorAt(3*index+i, leaf.clone().multiplyScalar(.67+i*.32))
    }
  })
  crowns.castShadow = true
  group.add(trunk, crowns)
  if (core) group.add(core)
  return group
}
