import {
  ACESFilmicToneMapping, Group, InstancedMesh, Material, Mesh, PCFSoftShadowMap, Points,
  MeshStandardMaterial, Scene, Texture, TextureLoader, WebGLRenderer,
} from 'three'
import type { SandboxWeather } from '../rendering/environment'
import type { DirectRenderer } from '../rendering/DirectRenderer'
import { atmosphere } from './effects/atmosphere'
import { createFilm } from './effects/film'
import { Surfaces, type District, type Point } from './geometry'
import { foliage, groundPlane, grove, promenade } from './scenery/landscape'
import { asphalt, canal, createUniforms, facade, surface } from './materials'
import { createTraffic } from './scenery/traffic'
import { streetLights } from './scenery/streetLights'
import { createReflection } from './effects/reflection'

function architecture(buildings: District['buildings'], material: MeshStandardMaterial) {
  const blocks = new Surfaces()
  buildings.forEach(([height, style, [ring, ...holes]], index) => {
    const seed = index * .618034 % 1
    const [x, z] = ring[0]
    const gateway = style === 2
    blocks.block(ring, 0, height, style, seed, holes)
    if (x*x + z*z > 900**2 || height < 10) return
    // Parapets, access enclosures and cooling equipment follow the orientation of the roof.
    ring.forEach(([a, b], i) => {
      const [u, v] = ring[(i+1) % ring.length]
      const length = Math.hypot(u-a, v-b)
      if (length < 2) return
      const dx = (u-a)/length
      const dz = (v-b)/length
      const point = (along: number, inset: number): Point => [a+dx*along-dz*inset, b+dz*along+dx*inset]
      function box(start: number, end: number, offset: number, depth: number, rise: number) {
        blocks.block([point(start,offset), point(end,offset), point(end,offset+depth), point(start,offset+depth)],
          height, height+rise, -1, seed)
      }
      box(0,length,0,.46,.88)
      if (style && height >= 24) {
        // Projecting stone blades and bronze sunshades cast real shadows on the curtain wall.
        for (let j = 1; j < length; j += gateway ? 4.2 : 8.4) {
          const width = gateway ? .64 : .35
          blocks.block([point(j,-.98), point(j+width,-.98), point(j+width,.08), point(j,.08)],
            0, height, -2, seed)
        }
        const ledge = [point(0,-1.2), point(length,-1.2), point(length,0), point(0,0)]
        for (let floor = 4; floor < height; floor += 12) blocks.block(ledge, floor, floor+.38, -2, seed)
      }
      if (length < 26) return
      box(6,14,4,5,3.2)
      for (let j = 16; j < Math.min(length-6,38); j += 4.2) box(j,j+3,5,2.3,1.4)
    })
  })
  const city = new Mesh(blocks.geometry(), material)
  city.castShadow = city.receiveShadow = true
  return city
}

function streets(data: District['streets'], material: MeshStandardMaterial) {
  const lanes = new Surfaces()
  for (const [width, , points] of data) {
    lanes.strip(points, .064 + width*.004, width, [width,0,0])
  }
  const mesh = new Mesh(lanes.geometry(), material)
  mesh.receiveShadow = true
  return mesh
}

// Spatial batches let Three cull whole blocks. Never split a polygon or its courtyard at a boundary.
function batches<T>(items: T[], locate: (item: T) => Point) {
  const grid = new Map<number, T[]>()
  for (const item of items) {
    const [x,z] = locate(item)
    const key = Math.round(x/1600) + 16*Math.round(z/1600)
    const batch = grid.get(key)
    if (batch) batch.push(item)
    else grid.set(key, [item])
  }
  return grid.values()
}

export function createYuhang(host: HTMLElement, signal: AbortSignal): DirectRenderer {
  const renderer = new WebGLRenderer({ preserveDrawingBuffer: true, powerPreference: 'high-performance' })
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.shadowMap.type = PCFSoftShadowMap
  renderer.info.autoReset = false
  const scene = new Scene()
  const uniforms = createUniforms()
  const lighting = atmosphere(scene, renderer, uniforms)
  scene.children.forEach(object => object.layers.enable(1))
  const reflection = createReflection(renderer, scene, uniforms)
  const film = createFilm(renderer, uniforms)
  const groups = {
    buildings: new Group(), roads: new Group(), water: new Group(), greenery: new Group(), traffic: new Group(),
  }
  scene.add(...Object.values(groups))
  let traffic: ReturnType<typeof createTraffic> | undefined
  let weather: SandboxWeather
  const base = import.meta.env.BASE_URL + 'hangzhou-sandbox/'
  const dataset = fetch(base + 'yuhang.json', { signal }).then(async response => {
    if (!response.ok) throw new Error('Unable to load Haichuang Park')
    return await response.json() as District
  })
  const terrain = fetch(base + 'yuhang-ground.webp', { signal }).then(async response => {
    if (!response.ok) throw new Error('Unable to load Haichuang Park terrain')
    const url = URL.createObjectURL(await response.blob())
    const texture = await new TextureLoader().loadAsync(url).finally(() => URL.revokeObjectURL(url))
    if (signal.aborted) { texture.dispose(); return }
    scene.add(groundPlane(texture, groups.greenery, groups.buildings, groups.roads))
  })
  const ready = Promise.all([dataset, terrain]).then(([data]) => {
    signal.throwIfAborted()
    const trees = foliage()
    for (const batch of batches(data.plants, point => point)) {
      groups.greenery.add(grove(batch, trees))
    }
    groups.greenery.traverse(object => object.layers.enable(1))
    return data
  })
  const scenery: Mesh[] = []
  function add(group: Group, mesh: Mesh) {
    mesh.geometry.computeBoundingSphere()
    if (group === groups.buildings) mesh.layers.enable(1)
    scenery.push(mesh)
    group.add(mesh)
  }
  function visible(layer: keyof typeof groups, active: boolean) {
    groups[layer].visible = active
    if (layer === 'greenery' || layer === 'buildings') renderer.shadowMap.needsUpdate = true
  }
  host.append(renderer.domElement)
  return {
    canvas: renderer.domElement,
    basemap() {},
    stats: () => ({ drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles }),
    visible,
    sceneryVisible: visible,
    environment(value) {
      if (typeof value === 'string') return
      weather = value
      lighting.set(value)
      traffic?.set(value)
    },
    async load(layer) {
      const data = await ready
      signal.throwIfAborted()
      if (layer === 'buildings') {
        const walls = surface(uniforms, 'buildings', '#d2cbbf', facade)
        for (const batch of batches(data.buildings, item => item[2][0][0])) {
          add(groups.buildings, architecture(batch, walls))
        }
      }
      if (layer === 'roads') {
        const paving = surface(uniforms, 'roads', '#555b60', asphalt)
        for (const batch of batches(data.streets, item => item[2][0])) {
          add(groups.roads, streets(batch, paving))
        }
        const walk = new Surfaces()
        walk.strip(promenade, .14, 8, [8,0,1])
        const path = new Mesh(walk.geometry(), paving)
        path.receiveShadow = true
        groups.roads.add(path, streetLights(data.streets, uniforms))
        traffic = createTraffic(data.streets, uniforms)
        traffic.set(weather)
        groups.traffic.add(traffic.mesh)
      }
      if (layer === 'water') {
        const water = surface(uniforms, 'water', '#325664', canal)
        for (const batch of batches(data.water, rings => rings[0][0])) {
          const rivers = new Surfaces()
          for (const [ring, ...holes] of batch) rivers.polygon(ring, .035, undefined, holes)
          const mesh = new Mesh(rivers.geometry(), water)
          mesh.receiveShadow = true
          add(groups.water, mesh)
        }
      }
      renderer.shadowMap.needsUpdate = true
    },
    draw(camera) {
      const seconds = performance.now() / 1000
      lighting.update(camera, seconds)
      traffic?.update(seconds)
      for (const mesh of scenery) {
        const bounds = mesh.geometry.boundingSphere!
        mesh.visible = bounds.distanceToPoint(camera.position) < lighting.range()
      }
      for (const group of groups.greenery.children) {
        const [trunks, crowns, cores] = group.children as InstancedMesh[]
        if (!crowns.boundingSphere) crowns.computeBoundingSphere()
        const distance = crowns.boundingSphere!.distanceToPoint(camera.position)
        group.visible = distance < 1600 && camera.position.y < 1900
        trunks.visible = distance < 440 && camera.position.y < 530
        if (cores) cores.visible = camera.position.lengthSq() < 950**2
      }
      const width = host.clientWidth
      const height = host.clientHeight
      if (!width || !height) return
      if (renderer.domElement.width !== width || renderer.domElement.height !== height) renderer.setSize(width,height,false)
      renderer.info.reset()
      camera.updateMatrixWorld()
      reflection.update(camera, groups.water, seconds)
      film.render(scene, camera, width, height)
    },
    dispose() {
      lighting.dispose()
      reflection.dispose()
      film.dispose()
      const materials = new Set<Material>()
      scene.traverse(node => {
        if (!(node instanceof Mesh || node instanceof Points)) return
        if (node instanceof InstancedMesh) node.dispose()
        node.geometry.dispose()
        materials.add(node.material)
      })
      for (const material of materials) {
        if ('map' in material && material.map instanceof Texture) material.map.dispose()
        material.dispose()
      }
      renderer.dispose()
      renderer.forceContextLoss()
      renderer.domElement.remove()
    },
  }
}
