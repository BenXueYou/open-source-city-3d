import { Mesh, type Matrix4, type Object3D, type PerspectiveCamera, type Scene, type WebGLRenderer } from 'three'
import { TilesRenderer } from '3d-tiles-renderer'
import type { Tile } from '3d-tiles-renderer/core'

export function createTileModels(
  url: string,
  scene: Scene,
  camera: PerspectiveCamera,
  ecefToScene: Matrix4,
  updateMaterials: (object: Object3D) => void,
) {
  const failures = new Set<string>()
  const visibleTiles = new Map<Tile, string>()
  const tiles = new TilesRenderer(url)
  function enableShadows(object: Object3D) {
    object.traverse(child => {
      if (child instanceof Mesh) {
        child.castShadow = true
        child.receiveShadow = true
      }
    })
  }
  tiles.group.matrix.copy(ecefToScene)
  tiles.group.matrixAutoUpdate = false
  scene.add(tiles.group)
  tiles.setCamera(camera)
  tiles.errorTarget = 16
  tiles.lruCache.minBytesSize = 128 * 1024 * 1024
  tiles.lruCache.maxBytesSize = 256 * 1024 * 1024
  tiles.addEventListener('load-error', ({ url }) => failures.add(String(url)))
  // 模型首次加载时配置阴影和当前材质。重新可见时还会按最新光照更新。
  tiles.addEventListener('load-model', ({ scene: model }) => {
    enableShadows(model)
    updateMaterials(model)
  })
  // 按可见性事件维护瓦片名单，供页面统计和混合引擎判断覆盖。
  tiles.addEventListener('tile-visibility-change', ({ tile, visible, scene: model }) => {
    if (!visible) { visibleTiles.delete(tile); return }
    if (model) updateMaterials(model)
    const uri = tile.content?.uri
    if (uri) visibleTiles.set(tile, new URL(uri, location.href).pathname.split('/').at(-1) ?? uri)
  })

  return {
    update(renderer: WebGLRenderer) {
      // 瓦片细节选择使用当前相机和实际渲染分辨率。
      tiles.setResolutionFromRenderer(camera, renderer)
      tiles.update()
      return [...new Set(visibleTiles.values())]
    },
    get failures() { return [...failures] },
    get memory() {
      return 'cachedBytes' in tiles.lruCache && typeof tiles.lruCache.cachedBytes === 'number'
        ? { bytes: tiles.lruCache.cachedBytes, scope: '3DTilesRendererJS 瓦片缓存估算' } : null
    },
    refreshMaterials() { updateMaterials(tiles.group) },
    dispose() { tiles.dispose() },
  }
}
