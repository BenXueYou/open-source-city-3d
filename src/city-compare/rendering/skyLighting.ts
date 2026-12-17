import {
  Cartesian3,
  JulianDate,
  Matrix3,
  Matrix4,
  Simon1994PlanetaryPositions,
  Transforms,
} from 'cesium'
import { qingdao } from '../geoScene'

const frame = Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(...qingdao))
const local = Matrix4.inverseTransformation(frame, new Matrix4())

function smooth(low: number, high: number, value: number) {
  const progress = Math.min(1, Math.max(0, (value - low) / (high - low)))
  return progress * progress * (3 - 2 * progress)
}

// 把固定日期的本地时刻换算成太阳、月亮方向和光照强度，供地球模式的两套引擎使用。
export function skyLighting(minutes: number) {
  const time = JulianDate.fromDate(new Date(Date.UTC(2026, 8, 26, -8, minutes)))
  const rotation = Transforms.computeIcrfToCentralBodyFixedMatrix(time) ?? Transforms.computeTemeToPseudoFixedMatrix(time)
  function direction(position: Cartesian3) {
    const fixed = Matrix3.multiplyByVector(rotation, position, new Cartesian3())
    const vector = Matrix4.multiplyByPoint(local, fixed, new Cartesian3())
    return Cartesian3.normalize(vector, vector)
  }
  const sun = direction(Simon1994PlanetaryPositions.computeSunPositionInEarthInertialFrame(time))
  const moon = direction(Simon1994PlanetaryPositions.computeMoonPositionInEarthInertialFrame(time))
  const altitude = Math.asin(sun.z) * 180 / Math.PI
  const daylight = smooth(-10, 9, altitude)
  const sunset = smooth(-8, .5, altitude) * (1 - smooth(1, 19, altitude))
  const night = 1 - smooth(-10, -1, altitude)
  const lamps = 1 - smooth(-5, 6, altitude)
  const moonlight = night * smooth(0, .32, moon.z)
  const key = altitude > -4 ? sun : moon
  const intensity = smooth(-4, 5, altitude) * (1.45 + .86 * Math.max(0, sun.z)) + .48 * moonlight
  return {
    time,
    sun,
    moon,
    key,
    daylight,
    sunset,
    night,
    lamps,
    intensity,
    ambient: .47 + 1.1 * daylight + .13 * moonlight,
    mapBrightness: .22 + .78 * daylight,
  }
}

export type SkyLighting = ReturnType<typeof skyLighting>
