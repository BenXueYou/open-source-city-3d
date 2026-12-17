import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute,
  Group, IcosahedronGeometry, InstancedMesh, Mesh, MeshStandardMaterial, Object3D, Scene,
  CanvasTexture, RepeatWrapping, Shape, ShapeGeometry, SRGBColorSpace, TextureLoader, Vector2, Vector3,
} from 'three'
import vegetation from '../../../public/hangzhou-sandbox/vegetation.json'
import { land, trafficRoutes, waterfrontWalk } from './sandboxSite'
import { walkGround } from './sandboxWalk'

const roadNorth = new Vector3(0, 0, 1)
const greeneryColor = 'rgb(' + vegetation.foliageColor.join(',') + ')'
const groundColor = 'rgb(' + vegetation.groundColor.join(',') + ')'
const groundY = -.55

// 一段 8.4 米见方的错缝石板，两侧用窄路缘收边。
function createPaving() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1024
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#657777'
  ctx.fillRect(0, 0, 1024, 1024)
  const stone = ['#a3b0ac', '#a9b5b1', '#a5b1af', '#abb6b1', '#a1afab']
  for (let row = 0; row < 16; row++) {
    for (let col = 0; col <= 8; col++) {
      ctx.fillStyle = stone[(row * 3 + col * 7 + row * col) % stone.length]
      ctx.fillRect(col * 128 - (row % 2) * 64 + 1, row * 64 + 1, 126, 62)
    }
    for (const edge of [0, 977]) {
      ctx.fillStyle = '#72817e'
      ctx.fillRect(edge, row * 64, 47, 64)
      ctx.fillStyle = '#c5cdca'
      ctx.fillRect(edge + 6, row * 64 + 1, 34, 62)
    }
  }
  const texture = new CanvasTexture(canvas)
  texture.wrapT = RepeatWrapping
  texture.anisotropy = 4
  texture.colorSpace = SRGBColorSpace
  return texture
}

// Flatten the underside and break up the silhouette of the nearby crowns.
function promenadeCrown() {
  const geometry = new IcosahedronGeometry(1, 2)
  const position = geometry.getAttribute('position')
  const shades: number[] = []
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i)
    const y = position.getY(i)
    const z = position.getZ(i)
    const variation = Math.sin(7 * x + 3 * z) * Math.cos(5 * y - 4 * x) + .6 * Math.cos(z * 10 + 2 * y)
    const radius = 1 + .13 * variation
    position.setXYZ(i, x * radius, y * radius * (y < 0 ? .72 : 1), z * radius)
    const light = .87 + .24 * y + .09 * variation
    shades.push(light, light, light)
  }
  geometry.setAttribute('color', new Float32BufferAttribute(shades, 3))
  return geometry
}

function onLand(x: number, z: number) {
  let inside = false
  for (let i = 0, j = land.length - 1; i < land.length; j = i++) {
    const [ax, az] = land[i]
    const [bx, bz] = land[j]
    if ((az > z) !== (bz > z) && x < ax + (bx - ax) * (z - az) / (bz - az)) inside = !inside
  }
  return inside
}

export function createSandboxScenery(scene: Scene) {
  const root = new Group()
  const greens = new Group()
  const infrastructure = new Group()
  const vehicles = new Group()
  root.add(greens, infrastructure, vehicles)
  scene.add(root)

  const shape = new Shape(land.map(([x, z]) => new Vector2(x, -z)))
  const ground = new ShapeGeometry(shape)
  const groundPositions = ground.getAttribute('position')
  const uvs = ground.getAttribute('uv')
  const [west, north, east, south] = vegetation.bounds
  for (let i = 0; i < groundPositions.count; i++) {
    uvs.setXY(i, (groundPositions.getX(i) - west) / (east - west), (south + groundPositions.getY(i)) / (south - north))
  }
  ground.rotateX(-Math.PI / 2)
  const groundMaterial = new MeshStandardMaterial({ color: groundColor, roughness: 1 })
  const terrain = new Mesh(ground, groundMaterial)
  terrain.position.y = groundY
  root.add(terrain)
  let textureReady = false
  let disposed = false
  function syncGround() {
    const textured = textureReady && greens.visible
    groundMaterial.map = textured ? vegetationTexture : null
    groundMaterial.color.set(textured ? '#ffffff' : groundColor)
    groundMaterial.needsUpdate = true
  }
  const vegetationTexture = new TextureLoader().load(
    import.meta.env.BASE_URL + 'hangzhou-sandbox/vegetation.webp',
    () => {
      if (disposed) return
      textureReady = true
      syncGround()
    },
  )
  vegetationTexture.colorSpace = SRGBColorSpace
  vegetationTexture.anisotropy = 4

  const route = waterfrontWalk.map(point => new Vector3(...point))
  const tangent = new Vector3()
  const positions: number[] = []
  const pathUvs: number[] = []
  const shoulders: number[] = []
  const indices: number[] = []
  const halfWidth = 4.2
  let pathLength = 0
  route.forEach((point, index) => {
    tangent.subVectors(route[Math.min(index + 1, route.length - 1)], route[Math.max(0, index - 1)])
    const length = Math.hypot(tangent.x, tangent.z)
    const dx = tangent.z / length * halfWidth
    const dz = -tangent.x / length * halfWidth
    positions.push(point.x + dx, point.y, point.z + dz, point.x - dx, point.y, point.z - dz)
    if (index) pathLength += point.distanceTo(route[index - 1])
    const repeat = pathLength / (halfWidth * 2)
    pathUvs.push(0, repeat, 1, repeat)
    shoulders.push(point.x + dx * 3.5, groundY, point.z + dz * 3.5, point.x + dx, point.y, point.z + dz,
      point.x - dx, point.y, point.z - dz, point.x - dx * 3.5, groundY, point.z - dz * 3.5)
    const a = index * 2
    if (index) indices.push(a - 2, a, a - 1, a - 1, a, a + 1)
  })
  const path = new BufferGeometry()
  path.setAttribute('position', new Float32BufferAttribute(positions, 3))
  path.setAttribute('uv', new Float32BufferAttribute(pathUvs, 2))
  path.setIndex(indices)
  path.computeVertexNormals()
  const paving = createPaving()
  const pathMaterial = new MeshStandardMaterial({ map: paving, roughness: 1, side: DoubleSide })
  infrastructure.add(new Mesh(path, pathMaterial))
  const slopes = new BufferGeometry()
  slopes.setAttribute('position', new Float32BufferAttribute(shoulders, 3))
  const slopeIndices = []
  for (let i = 1; i < route.length; i++) {
    for (const side of [0, 2]) {
      const a = (i - 1) * 4 + side
      slopeIndices.push(a, a + 4, a + 1, a + 1, a + 4, a + 5)
    }
  }
  slopes.setIndex(slopeIndices)
  slopes.computeVertexNormals()
  const shouldersMesh = new Mesh(slopes, new MeshStandardMaterial({ color: greeneryColor, roughness: 1, side: DoubleSide }))
  infrastructure.add(shouldersMesh)

  const treePoints: { x: number; y: number; z: number; bloom: boolean }[] = []
  const lamps: Vector3[] = []
  // A narrow emissive strip gives every lamp a pool of light in one draw call.
  const lightMap = document.createElement('canvas')
  lightMap.width = 64
  lightMap.height = Math.ceil(pathLength * lightMap.width / (halfWidth * 2))
  const pools = lightMap.getContext('2d')!
  const poolScale = lightMap.height / pathLength
  route.slice(1).forEach((end, index) => {
    const start = route[index]
    tangent.subVectors(end, start).normalize()
    const count = Math.floor(start.distanceTo(end) / 9)
    for (let i = 0; i < count; i++) {
      const point = start.clone().lerp(end, (i + .5) / count)
      for (const side of [1, -1]) {
        const x = point.x - tangent.z * 9 * side
        const z = point.z + tangent.x * 9 * side
        const y = point.y + (groundY - point.y) * (9 - halfWidth) / (2.5 * halfWidth)
        treePoints.push({ x, y: y - .16, z, bloom: side === 1 && (index + i) % 5 !== 0 })
      }
      if (i % 3 === 1) {
        const u = (halfWidth + 3.8) * poolScale
        const v = lightMap.height - (pathUvs[index * 4 + 1] * halfWidth * 2 + start.distanceTo(point)) * poolScale
        const radius = 8.5 * poolScale
        const pool = pools.createRadialGradient(u, v, 0, u, v, radius)
        pool.addColorStop(0, '#ffffff')
        pool.addColorStop(.55, '#575757')
        pool.addColorStop(1, '#000000')
        pools.fillStyle = pool
        pools.fillRect(0, v - radius, lightMap.width, 2 * radius)
        lamps.push(point.addScaledVector(new Vector3(-tangent.z, 0, tangent.x), 3.8))
      }
    }
  })
  const lampTexture = new CanvasTexture(lightMap)
  lampTexture.repeat.y = 2 * halfWidth / pathLength
  pathMaterial.emissive.set('#ffd397')
  pathMaterial.emissiveMap = lampTexture
  const dummy = new Object3D()
  const automatic = vegetation.plants.filter(([x, z]) => onLand(x, z) && walkGround(x, z) === undefined
    && !treePoints.some(tree => (tree.x - x) ** 2 + (tree.z - z) ** 2 < 13 ** 2))
  const shrubs = automatic.filter(([, , height]) => height < 3)
  const trees = automatic.filter(([, , height]) => height >= 3)
  const shrubCrowns = new InstancedMesh(new IcosahedronGeometry(1, 0), new MeshStandardMaterial({ color: greeneryColor, roughness: .9 }), shrubs.length)
  const treeCrowns = new InstancedMesh(new IcosahedronGeometry(1, 1), new MeshStandardMaterial({ roughness: .9 }), trees.length)
  const leafColor = new Color(greeneryColor)
  const bloomColors = ['#df9cb8', '#cb82a5', '#edb5c8'].map(color => new Color(color))
  const crownColor = new Color()
  const stems = new InstancedMesh(new CylinderGeometry(.13, .25, 1, 5), new MeshStandardMaterial({ color: '#58463b' }), trees.length)
  shrubs.forEach(([x, z, height], index) => {
    dummy.position.set(x, groundY + height * .44, z)
    dummy.scale.set(height * 1.5, height * .55, height * 1.2)
    dummy.rotation.set(0, index * 2.4, 0)
    dummy.updateMatrix()
    shrubCrowns.setMatrixAt(index, dummy.matrix)
  })
  trees.forEach(([x, z, height], index) => {
    dummy.position.set(x, groundY + height * .28, z)
    dummy.scale.set(1, height * .56, 1)
    dummy.rotation.set(0, index * 2.4, 0)
    dummy.updateMatrix()
    stems.setMatrixAt(index, dummy.matrix)
    dummy.position.y = groundY + height * .71
    dummy.scale.set(height * .57, height * .38, height * .49)
    dummy.updateMatrix()
    treeCrowns.setMatrixAt(index, dummy.matrix)
    const alongBank = x > -14900 && x < -14200 && z > -15900 && z < -15100
    const flowerGroup = alongBank && Math.sin(x / 46 + z / 33) > .52
    crownColor.copy(flowerGroup ? bloomColors[index % 3] : leafColor)
    treeCrowns.setColorAt(index, crownColor.multiplyScalar(.94 - .29 * (height - 6) / 6.5))
  })
  greens.add(shrubCrowns, treeCrowns, stems)
  const trunk = new InstancedMesh(new CylinderGeometry(.20, .36, 1, 6), new MeshStandardMaterial({ color: '#58463b' }), treePoints.length)
  const lobes = 6
  const canopy = new InstancedMesh(promenadeCrown(), new MeshStandardMaterial({ roughness: .92, vertexColors: true }), treePoints.length * lobes)
  const branches = new InstancedMesh(new CylinderGeometry(.09, .18, 1, 5), trunk.material, treePoints.length * 3)
  const branch = new Vector3()
  const vertical = new Vector3(0, 1, 0)
  treePoints.forEach(({ x, y, z, bloom }, index) => {
    const size = 1 + Math.sin(index * 17) * .18
    dummy.rotation.set(0, index * 2, 0)
    dummy.position.set(x, y + 3 * size, z)
    dummy.scale.set(size, 6 * size, size)
    dummy.updateMatrix()
    trunk.setMatrixAt(index, dummy.matrix)
    for (let lobe = 0; lobe < lobes; lobe++) {
      const angle = index * 1.7 + lobe * 2.4
      const reach = (lobe === lobes - 1 ? .4 : 2.1) * size
      const dx = Math.cos(angle) * reach
      const dz = Math.sin(angle) * reach
      if (lobe < 3) {
        branch.set(dx, 2.25 * size, dz)
        dummy.position.set(x + dx / 2, y + 4.25 * size, z + dz / 2)
        dummy.scale.set(1, branch.length(), 1)
        dummy.quaternion.setFromUnitVectors(vertical, branch.normalize())
        dummy.updateMatrix()
        branches.setMatrixAt(index * 3 + lobe, dummy.matrix)
      }
      dummy.rotation.set(0, angle, 0)
      dummy.position.set(x + dx, y + (5.45 + lobe * .54) * size, z + dz)
      dummy.scale.set(2.55 * size, 2.2 * size, 2.15 * size)
      dummy.updateMatrix()
      const part = index * lobes + lobe
      canopy.setMatrixAt(part, dummy.matrix)
      crownColor.copy(bloom ? bloomColors[(lobe + index) % 3] : leafColor)
      canopy.setColorAt(part, crownColor.multiplyScalar(.69 + lobe * .095))
    }
  })
  greens.add(trunk, branches, canopy)

  const poles = new InstancedMesh(new CylinderGeometry(.10, .14, 5.2, 6), new MeshStandardMaterial({ color: '#3a4850' }), lamps.length)
  const bulbs = new MeshStandardMaterial({ color: '#ffdfb2', emissive: '#ffc27a', emissiveIntensity: 0 })
  const lampHeads = new InstancedMesh(new BoxGeometry(.73, .24, .56), bulbs, lamps.length)
  dummy.scale.setScalar(1)
  lamps.forEach((point, index) => {
    dummy.position.copy(point).y += 2.6
    dummy.updateMatrix()
    poles.setMatrixAt(index, dummy.matrix)
    dummy.position.y += 2.63
    dummy.updateMatrix()
    lampHeads.setMatrixAt(index, dummy.matrix)
  })
  infrastructure.add(poles, lampHeads)

  const perLane = 11
  const count = trafficRoutes.length * perLane
  const bodies = new InstancedMesh(new BoxGeometry(2.0, .78, 4.45), new MeshStandardMaterial({ roughness: .38 }), count)
  const roofs = new InstancedMesh(new BoxGeometry(1.72, .60, 2.25), new MeshStandardMaterial({ color: '#2b4149', roughness: .3 }), count)
  const bodyColors = ['#f3f6f7', '#8b3c43', '#b5cad1', '#273641', '#cbb486']
  for (let i = 0; i < count; i++) bodies.setColorAt(i, new Color(bodyColors[i % bodyColors.length]))
  vehicles.add(bodies, roofs)
  const lanes = trafficRoutes.map(points => {
    const vertices = points.map(point => new Vector3(...point))
    const lengths = vertices.slice(1).map((point, i) => point.distanceTo(vertices[i]))
    return { vertices, lengths, length: lengths.reduce((a, b) => a + b, 0) }
  })

  return {
    visible(layer: 'greenery' | 'traffic', active: boolean) {
      if (layer === 'greenery') {
        greens.visible = active
        shouldersMesh.material.color.set(active ? greeneryColor : groundColor)
        syncGround()
      } else vehicles.visible = active
    },
    update(seconds: number, night: number, camera: Vector3) {
      bulbs.emissiveIntensity = night * 4
      pathMaterial.emissiveIntensity = night * .27
      if (!vehicles.visible || camera.distanceToSquared(route[0]) > 2700 ** 2) {
        bodies.visible = roofs.visible = false
        return
      }
      bodies.visible = roofs.visible = true
      lanes.forEach(({ vertices, lengths, length }, lane) => {
        for (let i = 0; i < perLane; i++) {
          let meters = (seconds * (9.5 + lane) + (i + lane * .37) * length / perLane) % length
          const scale = Math.min(1, meters / 6, (length - meters) / 6)
          let segment = 0
          while (segment < lengths.length - 1 && meters > lengths[segment]) meters -= lengths[segment++]
          const a = vertices[segment]
          const b = vertices[segment + 1]
          tangent.subVectors(b, a).normalize()
          dummy.quaternion.setFromUnitVectors(roadNorth, tangent)
          dummy.scale.setScalar(scale)
          dummy.position.copy(a).lerp(b, meters / lengths[segment])
          dummy.position.y += .56
          dummy.updateMatrix()
          bodies.setMatrixAt(lane * perLane + i, dummy.matrix)
          dummy.position.y += .62
          dummy.updateMatrix()
          roofs.setMatrixAt(lane * perLane + i, dummy.matrix)
        }
      })
      bodies.instanceMatrix.needsUpdate = roofs.instanceMatrix.needsUpdate = true
    },
    dispose() {
      disposed = true
      vegetationTexture.dispose()
      paving.dispose()
      lampTexture.dispose()
      const materials = new Set<MeshStandardMaterial>()
      root.traverse(object => {
        if (!(object instanceof Mesh)) return
        if (object instanceof InstancedMesh) object.dispose()
        object.geometry.dispose()
        materials.add(object.material as MeshStandardMaterial)
      })
      materials.forEach(material => material.dispose())
      scene.remove(root)
    },
  }
}
