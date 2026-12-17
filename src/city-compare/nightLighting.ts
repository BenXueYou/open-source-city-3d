export const lampOffsets = [18.075, 53.075, 84.075]

export function streetLamps() {
  const lights: { east: number; north: number }[] = []
  for (let east = -450; east < 550; east += 100) {
    for (let north = -300; north < 500; north += 100) {
      for (const offset of lampOffsets) {
        if (east === -50 && north === 0 && offset === lampOffsets[1]) continue
        lights.push({ east: east + offset, north: north - 3.55 })
      }
    }
  }
  return lights
}

