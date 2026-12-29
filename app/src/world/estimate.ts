import type { AircraftSpec } from '../aircraft/hani12'
import { fuelFlowKgps, thrustN, trimLevel } from '../sim/state'
import { densityAt } from '../sim/aero'
import { G } from './onEarth'
import { airportOf, distanceKm, regionOf, REGIONS } from './regions'
import { ROUTES } from './routes'

/** 탑승부터 이륙까지와 착륙부터 주기까지 걸리는 시간 */
const GROUND_SEC = 9 * 60
/** 속도를 줄여 돌아 들어오는 구간. 항로에 적은 길이에 더한다. */
const APPROACH_M = 35_000

export interface LegEstimate { km: number; seconds: number; fuelKg: number }
/** 한 구간을 1배속으로 날 때의 거리, 시간과 연료. 공항 자료를 받기 전에도 계산한다. headwindMps는 상공의 맞바람이다. */
export function legEstimate(fromId: string, toId: string, spec: AircraftSpec, payloadKg: number, headwindMps = 0, regions = REGIONS): LegEstimate {
  const [from, to] = [airportOf(fromId, regions)!, airportOf(toId, regions)!], region = regionOf(fromId, regions)!
  const { cruiseM, via } = ROUTES[region.id] ?? { cruiseM: 2400, via: [] }
  const stops = [region.airports[0].id === fromId ? from : to, ...via.map(([, at]) => ({ at })), region.airports[0].id === fromId ? to : from]
  const cruiseKm = stops.slice(1).reduce((sum, p, i) => sum + distanceKm(stops[i].at, p.at), 0)
  const { cruiseMps, patternMps, climbMps } = spec.autopilot, massKg = spec.dryMassKg + payloadKg + 0.6 * spec.fuelCapacityKg
  const flow = (speedMps: number, altitudeM: number, climb = 0) => fuelFlowKgps(spec, trimLevel(spec, massKg, altitudeM, speedMps, false, G).throttle01 + massKg * G * climb / speedMps / thrustN(spec, 1, densityAt(altitudeM), speedMps))
  const climbSec = cruiseM / climbMps
  const cruiseSec = cruiseKm * 1000 / Math.max(20, cruiseMps - headwindMps), slowSec = APPROACH_M / Math.max(20, patternMps - headwindMps)
  return {
    km: Math.round(cruiseKm), seconds: Math.round(GROUND_SEC + cruiseSec + slowSec),
    fuelKg: GROUND_SEC * fuelFlowKgps(spec, 0.05) + cruiseSec * flow(cruiseMps, cruiseM) + slowSec * flow(patternMps, 900) + climbSec * (flow(cruiseMps, cruiseM / 2, climbMps) - flow(cruiseMps, cruiseM / 2)),
  }
}
