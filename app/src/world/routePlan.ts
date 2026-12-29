import type { AircraftSpec } from '../aircraft/hani12'
import type { TrafficLevel } from '../atc/traffic'
import type { V3 } from '../domain/types'
import { densityAt } from '../sim/aero'
import { DESCENT } from '../sim/control'
import type { RouteWeather } from '../weather/weather'
import { ecef, geodetic } from './GeoFrame'
import { alongRunway, endFor, portOf, runwayPoint, type Port, type RunwayEnd } from './airport/port'
import type { LonLat } from './airport/graph'
import { airportOf, regionOf, REGIONS } from './regions'
import { APPROACH, CLIMB_OUT, ONE_WAY, ROUTES } from './routes'

/** 실지형 한 구간의 비행 계획 */
export interface RoutePlan {
  fromId: string
  toId: string
  /** 없으면 여객이다. M3까지의 비행 저장에는 적혀 있지 않다. */
  kind?: 'pax' | 'freight'
  /** 긴급 화물편의 납기 */
  dueSec?: number
  goalIds: readonly string[]
  weather: RouteWeather
  traffic: TrafficLevel
  fuelKg: number
  payloadKg: number
}

/** 지형, 지상 이동, 도착까지 확인한 두 공항 사이이면 참이다. 자료를 받기 전에도 답한다. */
export const hasRealRoute = (fromId: string, toId: string, regions = REGIONS) =>
  fromId !== toId && !!regionOf(fromId, regions) && regionOf(fromId, regions) === regionOf(toId, regions) && [fromId, toId].every(id => airportOf(id, regions)!.check !== 'pending')

export interface Waypoint { name: string; at: LonLat; altitudeM: number; speedMps: number; radiusM: number }

/** 최종 접근을 시작하는 거리. 3도 활강로의 높이와 맞춘다. */
const FINAL_M = 10_000
const GLIDE = Math.tan(3 * Math.PI / 180)

const beside = (port: Port, end: RunwayEnd, alongM: number): LonLat => {
  const [x, y] = runwayPoint(end, alongM), { lonDeg, latDeg } = geodetic(port.frame.toEcef([x, y, 0]))
  return [lonDeg, latDeg]
}

export interface Route { from: Port; to: Port; departure: RunwayEnd; arrival: RunwayEnd; waypoints: readonly Waypoint[]; lengthM: number }

/** 바람을 안는 방향을 고른다. 산에 막혀 한쪽으로만 쓰는 공항은 정해진 방향을 쓴다. */
export const endOf = (port: Port, use: 'departure' | 'arrival', wind: V3) => port.ends.find(e => e.name === ONE_WAY[port.id]?.[use]) ?? endFor(port, wind)

/** 활주로 방향은 출발할 때의 바람으로 정하고 비행 중에는 바꾸지 않는다. */
export function planRoute(plan: Pick<RoutePlan, 'fromId' | 'toId' | 'weather'>, spec: AircraftSpec): Route {
  const from = portOf(plan.fromId), to = portOf(plan.toId)
  if (!from || !to) throw new Error('실지형 자료가 없는 공항입니다.')
  const departure = endOf(from, 'departure', plan.weather.from.windEnuMps), arrival = endOf(to, 'arrival', plan.weather.to.windEnuMps)
  const region = regionOf(from.id)!, { cruiseM, via } = ROUTES[region.id], { cruiseMps, patternMps } = spec.autopilot
  const forward = region.airports[0].id === from.id
  // 접근 속도는 해면 공기로 환산한 값이므로 그 높이의 실제 속도로 바꾼다.
  const thin = (altitudeM: number) => Math.sqrt(densityAt(altitudeM) / 1.225)
  const cruise = (name: string, at: LonLat, altitudeM = cruiseM): Waypoint => ({ name, at, altitudeM, speedMps: cruiseMps, radiusM: 1500 })
  const slow = (name: string, at: LonLat, altitudeM: number, times: number, radiusM: number): Waypoint => ({ name, at, altitudeM, speedMps: times * patternMps / thin(altitudeM), radiusM })
  const { finalM = FINAL_M, via: into } = APPROACH[`${to.id}/${arrival.name}`] ?? { via: [turnIn()] }
  const out = CLIMB_OUT[`${from.id}/${departure.name}`]
  /** 온 쪽으로 비켜 선 기본 진입점 */
  function turnIn(): [string, LonLat, number] {
    const last = to!.xy((forward ? via : via.toReversed()).at(-1)![1]), side = Math.sign(alongRunway(arrival, last)[1]) || 1, [x, y] = runwayPoint(arrival, -FINAL_M - 2000)
    const { lonDeg, latDeg } = geodetic(to!.frame.toEcef([x + arrival.dir[1] * side * 5000, y - arrival.dir[0] * side * 5000, 0]))
    return [`${to!.name} 진입`, [lonDeg, latDeg], arrival.altitudeM + 800]
  }
  const waypoints = [
    ...(out ? out.map(([name, at, altitudeM]) => cruise(name, at, altitudeM)) : [cruise('이륙 후 직진', beside(from, departure, departure.lengthM + 5000))]),
    ...(forward ? via : via.toReversed()).map(([name, at, altitudeM]) => cruise(name, at, altitudeM)),
    ...into.map(([name, at, altitudeM]) => slow(name, at, altitudeM, 1.18, 1500)),
    slow('최종 접근', beside(to, arrival, -finalM), arrival.altitudeM + (finalM + 320) * GLIDE, 1, 1200),
  ]
  const line = [from.data.reference, ...waypoints.map(w => w.at), to.data.reference].map(([lon, lat]) => ecef(lon, lat, 0))
  const legM = line.slice(1).map((p, i) => Math.hypot(p[0] - line[i][0], p[1] - line[i][1], p[2] - line[i][2]))
  // 순항에서 접근까지 완만하게 이어지도록, 뒤 지점까지 내려갈 수 있는 높이로 순항 지점을 낮춘다.
  for (let i = waypoints.length - into.length - 2; i >= 0; i--) waypoints[i].altitudeM = Math.min(waypoints[i].altitudeM, waypoints[i + 1].altitudeM + legM[i + 1] * DESCENT)
  return { from, to, departure, arrival, waypoints, lengthM: legM.reduce((a, b) => a + b) }
}
