import type { V3 } from '../domain/types'
import { dot } from '../sim/math'
import type { Environment, RunwayView, SimState } from '../sim/state'
import { onRunway, pavedAt, runwayAltitude, runwayPoint, type Port, type RunwayEnd, type XY } from './airport/port'
import { ecef, frameAt, geodetic, relocate, type GeoFrame } from './GeoFrame'
import { geoidAt } from './geoid'
import type { SurfaceProvider } from './SurfaceProvider'

// 실제 지구 위를 나는 의뢰 비행과 자유비행이 함께 쓰는 계산
export const G = 9.80665
/** 원점에서 이만큼 멀어지면 기체 아래로 원점을 옮긴다. */
export const RECENTER_M = 10_000
/** 이 거리 안이면 그 공항에 있는 것으로 본다. */
export const NEAR_PORT_M = 6000
const ROUGH_GRIP = 0.55

export const located = (frame: GeoFrame, posM: V3) => {
  const at = geodetic(frame.toEcef(posM))
  return { ...at, altitudeM: at.heightM - geoidAt(at.lonDeg, at.latDeg) }
}
export const nearestPort = (ports: readonly Port[], ecefM: V3) =>
  ports.map(port => { const p = port.frame.toLocal(ecefM); return { port, xy: [p[0], p[1]] as XY, distanceM: Math.hypot(p[0], p[1]) } }).sort((a, b) => a.distanceM - b.distanceM).at(0)

/** 지면과 위쪽을 묻는 부분. ports는 포장면을 확인할 공항이다. */
export const earthSurface = (frame: GeoFrame, ground: SurfaceProvider | null, ports: readonly Port[]): Pick<Environment, 'gravityMps2' | 'at' | 'surface' | 'tileId' | 'mayTouch'> => ({
  gravityMps2: G,
  at(posM) {
    const p = located(frame, posM), [lon, lat] = [p.lonDeg * Math.PI / 180, p.latDeg * Math.PI / 180]
    const normal: V3 = [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)]
    return { up: [dot(normal, frame.east), dot(normal, frame.north), dot(normal, frame.up)], altitudeM: p.altitudeM }
  },
  surface(posM) {
    const ecefM = frame.toEcef(posM), { lonDeg, latDeg } = geodetic(ecefM)
    const found = ground?.sample(lonDeg, latDeg)
    if (!found || 'missing' in found) return null
    const near = nearestPort(ports, ecefM), here = !!near && near.distanceM < NEAR_PORT_M
    const runway = here && onRunway(near.port, near.xy), paved = runway || (here && pavedAt(near.port, lonDeg, latDeg))
    return { id: runway ? 'runway' : paved ? 'paved' : found.water ? 'water' : 'ground', altitudeM: found.altitudeM, friction: paved ? 1 : ROUGH_GRIP, water: found.water && !paved }
  },
  tileId(posM) {
    const { lonDeg, latDeg } = geodetic(frame.toEcef(posM)), found = ground?.sample(lonDeg, latDeg)
    return found && 'missing' in found ? found.missing : 'none'
  },
  mayTouch(posM, at) {
    const { lonDeg, latDeg } = geodetic(frame.toEcef(posM))
    return at < (ground?.peakM(lonDeg, latDeg) ?? Infinity) + 60
  },
})

/** 지금 원점의 지역 좌표로 옮긴 활주로 */
export interface LocalRunway { at: V3; dir: XY; end: RunwayEnd }
export function localRunway(frame: GeoFrame, port: Port, end: RunwayEnd): LocalRunway {
  const at = inPort(frame, port, end.start), far = inPort(frame, port, runwayPoint(end, end.lengthM)), n = Math.hypot(far[0] - at[0], far[1] - at[1])
  return { at, dir: [(far[0] - at[0]) / n, (far[1] - at[1]) / n], end }
}
export const inPort = (frame: GeoFrame, port: Port, [x, y]: XY) => frame.toLocal(port.frame.toEcef([x, y, 0]))
export function runwayView({ at, dir, end }: LocalRunway, posM: V3): RunwayView {
  const [e, n] = [posM[0] - at[0], posM[1] - at[1]], along = e * dir[0] + n * dir[1]
  return { along, right: e * dir[1] - n * dir[0], headingRad: Math.atan2(dir[0], dir[1]), lengthM: end.lengthM, altitudeM: runwayAltitude(end, along) }
}
/** 공항 좌표의 자리를 지금 원점의 지역 좌표와 방향으로 바꾼다. */
export function placingAt(frame: GeoFrame, port: Port, at: XY, headingRad: number, wheelM: number) {
  const up = port.data.referenceHeightM + wheelM, posM = frame.toLocal(port.frame.toEcef([at[0], at[1], up]))
  const ahead = frame.toLocal(port.frame.toEcef([at[0] + 100 * Math.sin(headingRad), at[1] + 100 * Math.cos(headingRad), up]))
  return { posM, headingRad: Math.atan2(ahead[0] - posM[0], ahead[1] - posM[1]) }
}

/** 기체 바로 아래 평균 해면으로 원점을 옮긴다. 위치, 속도, 자세와 돌풍을 함께 돌린다. axisM이 있으면 진북 대신 그 방향을 축으로 쓴다. */
export function recenter(s: SimState, frame: GeoFrame, here: { lonDeg: number; latDeg: number }, axisM: V3 | null = null): SimState {
  const next = frameAt(ecef(here.lonDeg, here.latDeg, geoidAt(here.lonDeg, here.latDeg)), axisM)
  const gust = relocate({ posM: [0, 0, 0] as V3, velMps: s.gustEnuMps, qBodyToLocal: s.qBodyToLocal }, frame, next).velMps
  return { ...relocate(s, frame, next), originM: next.originM, axisM, gustEnuMps: gust }
}
