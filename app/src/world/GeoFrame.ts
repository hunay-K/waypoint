import type { Quat, V3 } from '../domain/types'
import { add, cross, dot, length, multiply, normalize, scale, sub } from '../sim/math.ts'

// 도 단위는 이 파일의 lonDeg, latDeg에만 쓴다. 순서는 경도, 위도, 타원체고다.
const F = 1 / 298.257223563
export const WGS84 = { a: 6378137, e2: F * (2 - F) }
const DEG = Math.PI / 180

export interface Geodetic { lonDeg: number; latDeg: number; heightM: number }

export function ecef(lonDeg: number, latDeg: number, heightM: number): V3 {
  const [lon, lat] = [lonDeg * DEG, latDeg * DEG]
  const n = WGS84.a / Math.sqrt(1 - WGS84.e2 * Math.sin(lat) ** 2)
  return [(n + heightM) * Math.cos(lat) * Math.cos(lon), (n + heightM) * Math.cos(lat) * Math.sin(lon), (n * (1 - WGS84.e2) + heightM) * Math.sin(lat)]
}

export function geodetic([x, y, z]: V3): Geodetic {
  const p = Math.hypot(x, y)
  let lat = Math.atan2(z, p * (1 - WGS84.e2))
  let n = WGS84.a
  for (let i = 0; i < 4; i++) {
    n = WGS84.a / Math.sqrt(1 - WGS84.e2 * Math.sin(lat) ** 2)
    lat = Math.atan2(z + WGS84.e2 * n * Math.sin(lat), p)
  }
  // 극에서도 나누는 수가 0이 되지 않는 식을 쓴다.
  return { lonDeg: Math.atan2(y, x) / DEG, latDeg: lat / DEG, heightM: p * Math.cos(lat) + z * Math.sin(lat) - WGS84.a * Math.sqrt(1 - WGS84.e2 * Math.sin(lat) ** 2) }
}

export interface GeoFrame {
  originM: V3
  east: V3
  north: V3
  up: V3
  toEcef(localM: V3): V3
  toLocal(ecefM: V3): V3
  /** 위치가 아닌 방향만 바꾼다. */
  direction(local: V3): V3
}

/**
 * 원점의 동, 북, 상을 축으로 하는 지역 좌표.
 * 극점 둘레에서는 북쪽이 급히 돌아 축으로 쓸 수 없다. along을 주면 그 방향을 새 접평면에 내려 북쪽 대신 쓴다.
 */
export function frameAt(originM: V3, along: V3 | null = null): GeoFrame {
  const { lonDeg, latDeg } = geodetic(originM)
  const [sl, cl, sp, cp] = [Math.sin(lonDeg * DEG), Math.cos(lonDeg * DEG), Math.sin(latDeg * DEG), Math.cos(latDeg * DEG)]
  const up: V3 = [cp * cl, cp * sl, sp], side = along && cross(along, up), east: V3 = side ? scale(side, 1 / length(side)) : [-sl, cl, 0], north = cross(up, east)
  const direction = ([e, n, u]: V3): V3 => [
    east[0] * e + north[0] * n + up[0] * u, east[1] * e + north[1] * n + up[1] * u, east[2] * e + north[2] * n + up[2] * u,
  ]
  const toAxes = (v: V3): V3 => [dot(v, east), dot(v, north), dot(v, up)]
  return { originM, east, north, up, direction, toEcef: r => add(originM, direction(r)), toLocal: p => toAxes(sub(p, originM)) }
}

/** from 기준의 위치, 속도, 자세를 to 기준으로 바꾼다. 기체 축의 각속도는 바꾸지 않는다. */
export function relocate<T extends { posM: V3; velMps: V3; qBodyToLocal: Quat }>(body: T, from: GeoFrame, to: GeoFrame): T {
  const turn = (v: V3): V3 => { const w = from.direction(v); return [dot(w, to.east), dot(w, to.north), dot(w, to.up)] }
  const [x, y, z] = [turn([1, 0, 0]), turn([0, 1, 0]), turn([0, 0, 1])]
  // 극지의 축에서 진북으로 돌아올 때는 반 바퀴까지 돈다. 그때도 0으로 나누지 않게 가장 큰 성분을 먼저 구한다. 두 축의 위쪽은 거의 같으므로 z와 w만 견주면 된다.
  const flat = x[0] + y[1] < 0, k = Math.sqrt(1 + (flat ? z[2] - x[0] - y[1] : x[0] + y[1] + z[2])) * 2
  const spin: Quat = flat ? [(z[0] + x[2]) / k, (y[2] + z[1]) / k, k / 4, (x[1] - y[0]) / k] : [(y[2] - z[1]) / k, (z[0] - x[2]) / k, (x[1] - y[0]) / k, k / 4]
  return { ...body, posM: to.toLocal(from.toEcef(body.posM)), velMps: turn(body.velMps), qBodyToLocal: normalize(multiply(spin, body.qBodyToLocal)) }
}
