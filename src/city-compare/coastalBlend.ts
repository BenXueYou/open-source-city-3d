import { imageryTemplate, qingdao } from './geoScene'

export const apronSize = 1400

export function aerialProjection(height: number) {
  const progress = Math.min(1, Math.max(0, (height - 280) / 520))
  return progress * progress * (3 - 2 * progress) * 100 / Math.max(1, height)
}

// 把青岛锚点换算成影像瓦片索引和当地瓦片尺寸。
export function imageryGrid(level: number) {
  const latitude = qingdao[1] * Math.PI / 180
  const count = 2 ** level
  const tileSize = 40075016.69 * Math.cos(latitude) / count
  const centerX = (qingdao[0] + 180) / 360 * count
  const centerY = (1 - Math.asinh(Math.tan(latitude)) / Math.PI) / 2 * count
  const url = (column: number, row: number) =>
    imageryTemplate.replace('{z}', String(level)).replace('{y}', String(row)).replace('{x}', String(column))
  return {
    tileSize,
    centerX,
    centerY,
    url,
  }
}

// 把模型周边的卫星影像拼到一张画布，供海岸过渡层采样。
export function loadCoastalBlend(ready: (canvas: HTMLCanvasElement) => void) {
  const grid = imageryGrid(16)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1024
  const context = canvas.getContext('2d')!
  const scale = canvas.width / apronSize
  const left = grid.centerX - (apronSize / 2 - 50) / grid.tileSize
  const top = grid.centerY - apronSize / 2 / grid.tileSize
  const span = apronSize / grid.tileSize
  const request = new AbortController()
  const timeout = window.setTimeout(() => request.abort(), 12000)
  let disposed = false
  let painted = false
  const tasks = []
  async function paint(column: number, row: number) {
    const response = await fetch(grid.url(column, row), { signal: request.signal })
    if (!response.ok)
      return
    const tile = await createImageBitmap(await response.blob())
    const size = grid.tileSize * scale
    context.drawImage(tile, (column - left) * size, (row - top) * size, size + 1, size + 1)
    tile.close()
    painted = true
  }
  for (let column = Math.floor(left); column < left + span; column++) {
    for (let row = Math.floor(top); row < top + span; row++) {
      tasks.push(paint(column, row))
    }
  }
  void Promise.allSettled(tasks).then(() => {
    window.clearTimeout(timeout)
    if (!disposed && painted) ready(canvas)
  })
  return () => {
    disposed = true
    window.clearTimeout(timeout)
    request.abort()
  }
}

// 按城市边缘距离、高度和码头位置控制影像透明度。
export const blendShader = `
float coastOpacity(vec2 uv, float height) {
  vec2 point = (uv - .5) * ${apronSize.toFixed(1)};
  float side = 500. - abs(point.x);
  float inland = min(side, 500. - point.y);
  float offshore = point.y + 500.;
  float distanceToEdge = min(inland, offshore);
  float variation = sin(point.x * .048 + point.y * .036) * 8. + sin(point.y * .094 - point.x * .113) * 4.;
  float width = mix(85., 162., smoothstep(20., 900., height));
  width = mix(92., width, smoothstep(0., 60., offshore - inland));
  float interior = smoothstep(0., width, distanceToEdge + variation * smoothstep(0., 32., distanceToEdge));
  float exterior = smoothstep(-198., -14., distanceToEdge);
  float pier = smoothstep(-425., -398., point.y) * (1. - smoothstep(-320., -305., point.y));
  float preserve = pier * smoothstep(0., 36., side);
  return (1. - interior) * exterior * (1. - preserve) * smoothstep(1., 26., height + max(0., -distanceToEdge));
}`
