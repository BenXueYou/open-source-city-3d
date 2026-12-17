import {
  ArcGISTiledElevationTerrainProvider,
  Cartesian3,
  ClippingPlane,
  ClippingPlaneCollection,
  Color,
  Credit,
  EllipsoidTerrainProvider,
  GeometryInstance,
  Material,
  MaterialAppearance,
  Matrix4,
  PlaneGeometry,
  Primitive,
  Transforms,
  UrlTemplateImageryProvider,
  type CesiumWidget,
  type TerrainProvider,
} from 'cesium'
import { imageryTemplate, qingdao } from '../../geoScene'
import { harborShader } from '../materials/harborWater'
import type { SkyLighting } from '../skyLighting'
import {
  aerialProjection,
  apronSize,
  blendShader,
  loadCoastalBlend,
} from '../../coastalBlend'
import type { Position } from '../../route'

// 将共享相机的局部东、北、上位置换算到地球表面对应位置的坐标系。
export function globeCameraFrame(frame: Matrix4, [east, north, height]: Position) {
  const distance = Math.max(Math.abs(east - 50), Math.abs(north))
  if (distance < 500)
    return Matrix4.multiplyByTranslation(frame, new Cartesian3(east, north, height), new Matrix4())
  const degree = 111320
  const longitude = qingdao[0] + east / (degree * Math.cos(qingdao[1] * Math.PI / 180))
  const latitude = Math.max(-89.9, Math.min(89.9, qingdao[1] + north / 110960))
  const clearance = Math.min(500, (distance - 500) * .5)
  return Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(longitude, latitude, Math.max(clearance, height) + qingdao[2]))
}

export function createWorld(widget: CesiumWidget, frame: Matrix4) {
  const { scene, clock } = widget
  const globe = scene.globe
  globe.baseColor = Color.fromCssColorString('#244865')
  globe.enableLighting = true
  globe.depthTestAgainstTerrain = true
  globe.clippingPlanes = new ClippingPlaneCollection({
    modelMatrix: frame,
    planes: [
      new ClippingPlane(Cartesian3.UNIT_X, -549),
      new ClippingPlane(new Cartesian3(-1, 0, 0), -449),
      new ClippingPlane(Cartesian3.UNIT_Y, -499),
      new ClippingPlane(new Cartesian3(0, -1, 0), -499),
      new ClippingPlane(new Cartesian3(0, 0, -1), -100),
    ],
  })
  const imagery = new UrlTemplateImageryProvider({
    url: imageryTemplate,
    maximumLevel: 18,
    credit: new Credit('Imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community', true),
  })
  const layer = scene.imageryLayers.addImageryProvider(imagery)
  const ellipsoid = new EllipsoidTerrainProvider()
  let terrain: TerrainProvider | undefined
  void ArcGISTiledElevationTerrainProvider.fromUrl('https://elevation3d.arcgis.com/arcgis/rest/services/WorldElevation3D/Terrain3D/ImageServer').then(provider => {
    if (!widget.isDestroyed()) terrain = provider as unknown as TerrainProvider
  }).catch(() => {
    if (!widget.isDestroyed()) console.warn('在线地形不可用，保留椭球地面')
  })
  clock.shouldAnimate = false
  const material = new Material({
    translucent: false,
    fabric: {
      type: 'QingdaoHarbor',
      uniforms: {
        seconds: 0,
        sunset: 0,
        night: 0,
        keyRay: new Cartesian3(),
        observer: new Cartesian3(),
      },
      source: `${harborShader}
        czm_material czm_getMaterial(czm_materialInput inputData) {
          czm_material result = czm_getDefaultMaterial(inputData);
          vec2 uv = inputData.st;
          vec3 point = vec3(uv * vec2(1000., 182.) - vec2(450., 500.), -.46);
          vec2 offset;
          result.diffuse = harborColor(uv, normalize(observer - point), seconds, sunset, night, keyRay, offset);
          result.alpha = 1.;
          return result;
        }`,
    },
  })
  function plane(center: Cartesian3, dimensions: Cartesian3, surfaceMaterial: Material, translucent: boolean): Primitive {
    const placement = Matrix4.fromTranslation(center)
    return scene.primitives.add(new Primitive({
      modelMatrix: Matrix4.multiply(frame, Matrix4.multiplyByScale(placement, dimensions, placement), new Matrix4()),
      geometryInstances: new GeometryInstance({
        geometry: new PlaneGeometry({ vertexFormat: MaterialAppearance.MaterialSupport.TEXTURED.vertexFormat }),
      }),
      asynchronous: false,
      appearance: new MaterialAppearance({ material: surfaceMaterial, flat: true, translucent }),
    }))
  }
  const surface = plane(new Cartesian3(50, -409, -.46), new Cartesian3(1000, 182, 1), material, false)
  let apron: Material | undefined
  let blendPlane: Primitive | undefined
  const projection = new Matrix4()
  const shift = new Cartesian3()
  const dispose = loadCoastalBlend(canvas => {
    if (widget.isDestroyed())
      return
    apron = new Material({
      translucent: true,
      fabric: {
        type: 'QingdaoCoastalBlend',
        uniforms: { satellite: Material.DefaultImageId, altitude: 0, brightness: 1 },
        source: `${blendShader}
          czm_material czm_getMaterial(czm_materialInput surfaceInput) {
            czm_material result = czm_getDefaultMaterial(surfaceInput);
            vec4 pixel = texture(satellite, surfaceInput.st);
            result.diffuse = pixel.rgb * brightness;
            result.alpha = pixel.a * coastOpacity(surfaceInput.st, altitude);
            return result;
          }`,
      },
    })
    apron.uniforms.satellite = canvas
    blendPlane = plane(new Cartesian3(50, 0, .065), new Cartesian3(apronSize, apronSize, 1), apron, true)
  })
  return {
    dispose,
    update(position: Position) {
      if (apron && blendPlane) {
        const [east, north, height] = position
        apron.uniforms.altitude = height
        apron.uniforms.brightness = layer.brightness
        const fraction = aerialProjection(height)
        const scale = 1 - fraction
        Cartesian3.fromElements(50 * scale + east * fraction, north * fraction, .065 * scale + height * fraction, shift)
        Matrix4.fromUniformScale(apronSize * scale, projection)
        Matrix4.setTranslation(projection, shift, projection)
        Matrix4.multiply(frame, projection, blendPlane.modelMatrix)
        blendPlane.show = height < 30000
      }
      const provider = terrain && position[2] < 1000000 ? terrain : ellipsoid
      if (globe.terrainProvider !== provider) globe.terrainProvider = provider
      surface.show = position[2] < 30000
      material.uniforms.observer = Cartesian3.fromArray(position, 0, material.uniforms.observer)
      material.uniforms.seconds = performance.now() / 1000
    },
    lighting(state: SkyLighting) {
      clock.currentTime = state.time
      layer.brightness = state.mapBrightness
      material.uniforms.sunset = state.sunset
      material.uniforms.night = state.night
      material.uniforms.keyRay = state.key
    },
  }
}
