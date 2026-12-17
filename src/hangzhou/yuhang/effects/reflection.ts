import { HalfFloatType, Matrix4, PerspectiveCamera, Vector3, WebGLRenderTarget,
  type Group, type Scene, type WebGLRenderer } from 'three'
import type { CityUniforms } from '../materials'

// Share one mirrored view across the garden pools. Only above-ground geometry is visible to it.
export function createReflection(renderer: WebGLRenderer, scene: Scene, uniforms: CityUniforms) {
  const target = new WebGLRenderTarget(640, 384, {
    type: renderer.extensions.has('EXT_color_buffer_float') ? HalfFloatType : undefined,
  })
  const mirror = new PerspectiveCamera()
  mirror.layers.set(1)
  const previous = new Matrix4()
  const direction = new Vector3()
  let last = -Infinity
  uniforms.reflectionMap.value = target.texture
  return {
    update(camera: PerspectiveCamera, water: Group, seconds: number) {
      const eye = camera.position
      const distance = Math.hypot(eye.x, eye.y, eye.z)
      const weight = Math.min(1, Math.max(0, (360-distance)/150))
      uniforms.reflectionStrength.value = weight
      if (!water.visible || !water.children.length || !weight) return
      if (seconds-last < .18 && previous.equals(camera.matrixWorld) && mirror.aspect === camera.aspect) return
      last = seconds
      previous.copy(camera.matrixWorld)
      mirror.position.copy(eye).y = .07-eye.y
      mirror.up.set(0,1,0).applyQuaternion(camera.quaternion)
      mirror.up.y *= -1
      camera.getWorldDirection(direction)
      direction.y *= -1
      mirror.lookAt(direction.add(mirror.position))
      mirror.aspect = camera.aspect
      mirror.projectionMatrix.copy(camera.projectionMatrix)
      mirror.updateMatrixWorld()
      uniforms.mirrorProjection.value.multiplyMatrices(mirror.projectionMatrix,mirror.matrixWorldInverse)
      renderer.setRenderTarget(target)
      renderer.render(scene,mirror)
      renderer.setRenderTarget(null)
    },
    dispose() { target.dispose() },
  }
}
