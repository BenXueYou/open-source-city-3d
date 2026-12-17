import { Mesh, MeshStandardMaterial, type Object3D } from 'three'

// 遍历瓦片中的标准材质，更新带自发光贴图的窗灯强度，也允许调用方注入夜景着色。
export function updateWindowMaterials(object: Object3D, intensity: number, patch?: (material: MeshStandardMaterial) => void) {
  object.traverse(child => {
    if (!(child instanceof Mesh))
      return
    for (const material of Array.isArray(child.material) ? child.material : [child.material]) {
      if (!(material instanceof MeshStandardMaterial)) continue
      patch?.(material)
      if (material.emissiveMap) material.emissiveIntensity = intensity
    }
  })
}
