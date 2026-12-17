import {
  BoundingSphere,
  Cartesian3,
  Cartesian4,
  ComponentDatatype,
  Geometry,
  GeometryAttribute,
  GeometryAttributes,
  GeometryInstance,
  Material,
  MaterialAppearance,
  Matrix4,
  Primitive,
  PrimitiveType,
  type Scene,
} from 'cesium'
import manifest from '../../../../public/city-compare/manifest.json'
import { asset } from '../../cityAssets'
import type { Pose } from '../../route'

// 根据观察方向计算反射射线，用它在店铺立面上的交点采样招牌。
export function createCesiumPuddle(scene: Scene, frame: Matrix4) {
  const { height, outline } = manifest.puddle
  const east = Math.min(...outline.map(point => point[0]))
  const north = Math.min(...outline.map(point => point[1]))
  const width = Math.max(...outline.map(point => point[0])) - east
  const depth = Math.max(...outline.map(point => point[1])) - north
  const positions = new Float64Array(outline.flatMap(([x, y]) => [x, y, height + 0.002]))
  const normal = new Float32Array(outline.flatMap(() => [0, 0, 1]))
  const uv = new Float32Array(outline.flatMap(([x, y]) => [(x - east) / width, (y - north) / depth]))
  const indices = new Uint16Array(outline.slice(2).flatMap((_, index) => [0, index + 1, index + 2]))
  const attributes = new GeometryAttributes()
  attributes.position = new GeometryAttribute({ componentDatatype: ComponentDatatype.DOUBLE, componentsPerAttribute: 3, values: positions })
  attributes.normal = new GeometryAttribute({ componentDatatype: ComponentDatatype.FLOAT, componentsPerAttribute: 3, values: normal })
  attributes.st = new GeometryAttribute({ componentDatatype: ComponentDatatype.FLOAT, componentsPerAttribute: 2, values: uv })
  const view = new Cartesian3()
  const material = new Material({
    fabric: {
      uniforms: {
        observer: view,
        sourceImage: asset('storefront-sign.png'),
        bounds: new Cartesian4(east, north, width, depth),
        waterHeight: height,
        evening: 0,
      },
      source: `
        czm_material czm_getMaterial(czm_materialInput materialInput) {
          czm_material surface = czm_getDefaultMaterial(materialInput);
          vec3 point = vec3(bounds.xy + materialInput.st * bounds.zw, waterHeight);
          vec3 reflected = reflect(normalize(point - observer), vec3(0.0, 0.0, 1.0));
          reflected.x += sin(point.x * 43.0 + point.y * 71.0) * 0.002;
          float facadeDepth = (-0.23 - point.y) / max(reflected.y, 0.001);
          vec3 hit = point + reflected * facadeDepth;
          vec2 signUV = (hit.xz - vec2(-11.21, 3.04)) / vec2(4.43, 0.82);
          float onSign = step(0.004, reflected.y) * step(0.0, signUV.x) * step(signUV.x, 1.0)
              * step(0.0, signUV.y) * step(signUV.y, 1.0);
          float onWindow = step(-8.8, hit.x) * step(hit.x, -6.4) * step(0.52, hit.z) * step(hit.z, 2.9)
              * step(0.004, reflected.y);
          vec3 tint = vec3(0.035, 0.053, 0.053);
          vec3 glass = mix(vec3(0.13, 0.20, 0.21), vec3(0.46, 0.28, 0.11), evening);
          vec3 sceneColor = mix(tint, glass, onWindow);
          sceneColor = mix(sceneColor, texture(sourceImage, clamp(signUV, 0.0, 1.0)).rgb, onSign);
          float grazing = pow(1.0 - clamp(reflected.z, 0.0, 1.0), 2.0);
          surface.diffuse = vec3(0.0);
          surface.emission = mix(tint, sceneColor, 0.30 + grazing * 0.56);
          surface.alpha = 1.0;
          return surface;
        }`,
    },
    translucent: false,
  })
  const primitive = scene.primitives.add(new Primitive({
    geometryInstances: new GeometryInstance({
      geometry: new Geometry({
        attributes,
        indices,
        primitiveType: PrimitiveType.TRIANGLES,
        boundingSphere: BoundingSphere.fromVertices(Array.from(positions)),
      }),
      modelMatrix: frame,
    }),
    appearance: new MaterialAppearance({ material, translucent: false, faceForward: true }),
    asynchronous: false,
    show: false,
  }))
  return (pose: Pose, enabled: boolean, dusk: boolean) => {
    primitive.show = enabled
    Cartesian3.fromElements(...pose.position, view)
    material.uniforms.evening = dusk ? 1 : 0
  }
}
