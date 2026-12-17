import { BufferGeometry, Float32BufferAttribute, ShapeUtils, Vector2 } from 'three'

export type Point = [x: number, z: number]
export type Street = [width: number, corridor: number, points: Point[]]
export type District = {
  buildings: [height: number, style: number, rings: Point[][]][]
  streets: Street[]
  water: Point[][][]
  plants: Point[]
}

// Batch all faces of a layer together. Wall UVs measure metres along an edge and above the street.
export class Surfaces {
  private positions: number[] = []
  private uvs: number[] = []
  private properties: number[] = []
  private indices: number[] = []

  polygon(points: Point[], y: number, info = [0, 0, 0], holes: Point[][] = []) {
    const start = this.positions.length / 3
    const ring = points.map(([x, z]) => new Vector2(x, z))
    const courtyards = holes.map(hole => hole.map(([x,z]) => new Vector2(x,z)))
    const faces = ShapeUtils.triangulateShape(ring, courtyards)
    for (const point of ring.concat(...courtyards)) {
      this.positions.push(point.x, y, point.y)
      this.uvs.push(point.x, point.y)
      this.properties.push(...info)
    }
    for (const [a, b, c] of faces) this.indices.push(start + a, start + c, start + b)
  }

  block(ring: Point[], bottom: number, top: number, style: number, seed: number, holes: Point[][] = []) {
    this.polygon(ring, top, [top, -1, seed], holes)
    this.wall(ring, bottom, top, style, seed)
    for (const hole of holes) this.wall(hole, bottom, top, style, seed)
  }

  private wall(ring: Point[], bottom: number, top: number, style: number, seed: number) {
    ring.forEach(([x, z], i) => {
      const [u, v] = ring[(i + 1) % ring.length]
      const width = Math.hypot(u - x, v - z)
      const start = this.positions.length / 3
      this.positions.push(x, bottom, z, x, top, z, u, bottom, v, u, top, v)
      this.uvs.push(0, bottom, 0, top, width, bottom, width, top)
      for (let j = 0; j < 4; j++) this.properties.push(top, style, seed)
      this.indices.push(start, start + 1, start + 2, start + 2, start + 1, start + 3)
    })
  }

  // Joined strips share a cross-section at each bend, keeping the traffic overlay on the asphalt.
  strip(points: Point[], y: number, width: number, info = [0, 0, 0]) {
    let distance = 0
    points.forEach(([x, z], i) => {
      const [ax, az] = points[Math.max(i - 1, 0)]
      const [bx, bz] = points[Math.min(i + 1, points.length - 1)]
      const scale = width / (2 * Math.max(.01, Math.hypot(bx - ax, bz - az)))
      const dx = (bz - az) * scale
      const dz = (ax - bx) * scale
      const start = this.positions.length / 3
      distance += Math.hypot(x - ax, z - az)
      this.positions.push(x + dx, y, z + dz, x - dx, y, z - dz)
      this.uvs.push(-1, distance, 1, distance)
      this.properties.push(...info, ...info)
      if (i) this.indices.push(start - 2, start - 1, start, start - 1, start + 1, start)
    })
  }

  geometry() {
    const result = new BufferGeometry()
    result.setAttribute('position', new Float32BufferAttribute(this.positions, 3))
    result.setAttribute('uv', new Float32BufferAttribute(this.uvs, 2))
    result.setAttribute('info', new Float32BufferAttribute(this.properties, 3))
    result.setIndex(this.indices)
    result.computeVertexNormals()
    return result
  }
}
