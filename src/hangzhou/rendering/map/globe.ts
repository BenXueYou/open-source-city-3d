import { Cartesian3, Matrix4, Transforms } from 'cesium'
import { reference, type MapPlacement } from '../../api/basemap'

// 输入仍为网页局部 ENU。以金球为地理锚点，把投影米换为锚点附近地面米。
export function globeFrame(placement: MapPlacement) {
  const frame = Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(placement.longitude, placement.latitude, 0))
  const scale = Math.cos(placement.latitude * Math.PI / 180)
  Matrix4.multiplyByUniformScale(frame, scale, frame)
  return Matrix4.multiplyByTranslation(frame, new Cartesian3(-reference[0], reference[1], 0), frame)
}
