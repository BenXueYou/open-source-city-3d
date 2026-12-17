import { Cartesian2, Cesium3DTileset, ShadowMode, type CustomShader, type Matrix4, type Scene } from 'cesium'

export async function loadTileModels(
  url: string,
  signal: AbortSignal,
  scene: Scene,
  options: { shader?: CustomShader; modelMatrix?: () => Matrix4 },
) {
  const content: string[] = []
  const failures = new Set<string>()
  const tiles = await Cesium3DTileset.fromUrl(url, {
    maximumScreenSpaceError: 16,
    dynamicScreenSpaceError: false,
    foveatedScreenSpaceError: false,
    cullRequestsWhileMoving: false,
    cacheBytes: 128 * 1024 * 1024,
    maximumCacheOverflowBytes: 128 * 1024 * 1024,
    environmentMapOptions: { enabled: false },
    shadows: ShadowMode.DISABLED,
  })
  // 瓦片集可能在切换场景后才创建完成，此时由加载方直接销毁。
  if (signal.aborted) {
    tiles.destroy()
    signal.throwIfAborted()
  }
  tiles.imageBasedLighting.imageBasedLightingFactor = new Cartesian2(0.55, 0.42)
  if (options.shader) tiles.customShader = options.shader
  if (options.modelMatrix) tiles.modelMatrix = options.modelMatrix()
  tiles.tileVisible.addEventListener(tile => {
    const url = new URL(tile.content.url, location.href)
    content.push(url.pathname.split('/').pop() ?? url.pathname)
  })
  tiles.tileFailed.addEventListener(({ url }) => {
    failures.add(url)
  })
  // 挂入 primitives 后，瓦片集随 Cesium 场景一起销毁。
  scene.primitives.add(tiles)
  return {
    tiles,
    // 每次绘制前清空名单，由本次 tileVisible 事件重新填充。
    beginFrame() { content.length = 0 },
    get content() { return [...content] },
    get failures() { return [...failures] },
    get memory() { return { bytes: tiles.totalMemoryUsageInBytes, scope: 'Cesium 瓦片几何、纹理和批表估算' } },
  }
}
