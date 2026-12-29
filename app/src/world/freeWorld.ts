import type { AircraftSpec } from '../aircraft/hani12'
import type { FlightConfig, World } from '../sim/host'
import { MAX_ALTITUDE_M } from '../sim/control'
import { attitude, clamp, fromAttitude, wrap } from '../sim/math'
import { initialState, type Chart, type Environment, type SimState } from '../sim/state'
import { GRIP, startWeather, weatherAt, windAt, type RouteWeather, type Weather } from '../weather/weather'
import type { V3 } from '../domain/types'
import { openPorts, runwayPoint, type Port } from './airport/port'
import { ecef, frameAt, geodetic, type GeoFrame } from './GeoFrame'
import { geoidAt } from './geoid'
import { earthSurface, G, inPort, localRunway, located, NEAR_PORT_M, nearestPort, placingAt, RECENTER_M, recenter, runwayView } from './onEarth'
import { airportOf, distanceKm } from './regions'
import { endOf } from './routePlan'
import type { SurfaceProvider } from './SurfaceProvider'

/** 지구 어디에서나 시작하는 자유비행. 공항이면 활주로에서, 그 밖에서는 공중에서 시작한다. */
export type FreeStart = { airportId: string } | { lonDeg: number; latDeg: number }
export interface FreePlan { from: FreeStart; weather: RouteWeather }

/** 이보다 극점에 가까우면 북쪽 대신 이전 축을 이어 쓰고, 돌아올 때는 조금 더 벗어난 뒤에 진북으로 바꾼다. */
const POLAR_DEG = 87, LEAVE_POLAR_DEG = 86.5
/** 극지에서는 동서남북이 정해지지 않으므로 바람을 이 위도까지 서서히 없앤다. */
const CALM_DEG = 86
/** 앞쪽 지면을 살피는 거리와 간격, 그 위로 두는 여유 */
const LOOK_M = 20_000, LOOK_STEP_M = 500, CLEAR_M = 300
/** 고른 방향이 막혔을 때 살피는 방향. 고른 방향에 가까운 순서다. */
const TURNS = [30, -30, 60, -60, 90, -90, 120, -120, 150, -150, 180].map(d => d * Math.PI / 180)
const AHEAD_M = 50_000
const START_CLEAR_M = 700

/** 한 원점에서 본 둘레의 공항 */
interface Local { frame: GeoFrame; key: string; close: readonly Port[]; nearest: { port: Port; centerM: V3 }; runways: Chart['runways'] }

export function freeWorld(config: FlightConfig, plan: FreePlan, ground: SurfaceProvider | null, spec: AircraftSpec): World {
  const wheelM = spec.gearContacts[0].positionM[2], ports = openPorts(), { cruiseMps, climbMps, bankRad } = spec.autopilot
  let cache: Local | null = null, choice = { key: '', course: 0, altitudeM: 0 }

  function localOf(s: Pick<SimState, 'originM' | 'axisM'>): Local {
    const key = `${s.originM}/${s.axisM}`
    if (cache?.key === key) return cache
    const frame = frameAt(s.originM!, s.axisM), { lonDeg, latDeg } = geodetic(s.originM!)
    const byDistance = ports.map(port => ({ port, km: distanceKm(port.data.reference, [lonDeg, latDeg]) })).sort((a, b) => a.km - b.km)
    const close = byDistance.filter(p => p.km < 40).map(p => p.port), { port, km } = byDistance[0]
    // 먼 공항은 접평면에 내린 길이가 실제 거리보다 짧으므로 방향만 쓰고 거리는 대권 거리로 맞춘다.
    const flat = inPort(frame, port, [0, 0]), n = Math.hypot(flat[0], flat[1]) || 1
    return cache = {
      frame, key, close, nearest: { port, centerM: km < 40 ? flat : [flat[0] / n * km * 1000, flat[1] / n * km * 1000, 0] },
      runways: close.flatMap(p => p.runways.map(r => ({ from: inPort(frame, p, r.start), to: inPort(frame, p, runwayPoint(r, r.lengthM)), widthM: r.widthM }))),
    }
  }
  const weatherNow = (s: SimState): Weather => weatherAt(s.weather!, s.tick, 0)

  /** course로 돌아 나아가는 길에서 지면과 가장 가까운 여유와, 그 길에서 가장 높은 지면 */
  function lookAlong(s: SimState, frame: GeoFrame, altitudeM: number, course: number) {
    const speed = Math.max(40, Math.hypot(s.velMps[0], s.velMps[1])), dt = LOOK_STEP_M / speed, most = G * Math.tan(0.8 * bankRad) / speed * dt
    let x = s.posM[0], y = s.posM[1], track = Math.atan2(s.velMps[0], s.velMps[1]), roomM = CLEAR_M / 2, highestM = s.groundM ?? 0
    for (let d = LOOK_STEP_M; d <= LOOK_M; d += LOOK_STEP_M) {
      track += clamp(wrap(course - track), -most, most)
      x += Math.sin(track) * LOOK_STEP_M
      y += Math.cos(track) * LOOK_STEP_M
      const { lonDeg, latDeg } = geodetic(frame.toEcef([x, y, 0])), g = ground?.sample(lonDeg, latDeg), h = g && !('missing' in g) ? g.altitudeM : s.groundM ?? 0
      roomM = Math.min(roomM, Math.min(MAX_ALTITUDE_M, altitudeM + 0.7 * climbMps * d / speed) - h)
      highestM = Math.max(highestM, h)
    }
    return { roomM, highestM }
  }
  /** 입문 보조가 향하는 곳. 고른 방향으로 가되 앞의 지면보다 높게 난다. 넘을 만큼 오르지 못하면 넘을 수 있는 가장 가까운 방향으로 돌면서 오른다. */
  function guide(s: SimState, { frame, key }: Local, altitudeM: number) {
    const { hdgRad, altM } = s.assist, now = `${key}/${Math.floor(s.tick / 60)}/${hdgRad}`
    if (choice.key !== now) {
      const wanted = lookAlong(s, frame, altitudeM, hdgRad)
      let course = hdgRad, best = wanted
      if (!s.onGround) for (const turn of TURNS) {
        if (best.roomM >= CLEAR_M / 2) break
        const other = lookAlong(s, frame, altitudeM, hdgRad + turn)
        if (other.roomM > best.roomM) [course, best] = [hdgRad + turn, other]
      }
      choice = { key: now, course, altitudeM: Math.max(wanted.highestM, best.highestM) + CLEAR_M }
    }
    return [{
      id: 'ahead', centerM: [s.posM[0] + Math.sin(choice.course) * AHEAD_M, s.posM[1] + Math.cos(choice.course) * AHEAD_M, 0] as V3, radiusM: 1,
      altitudeM: Math.min(MAX_ALTITUDE_M, Math.max(altM, choice.altitudeM)), speedMps: cruiseMps,
    }]
  }

  return {
    create() {
      const { start } = config, { from } = plan
      const place = 'airportId' in from ? 'runway' : 'air', port = 'airportId' in from ? ports.find(p => p.id === from.airportId) : null
      if ('airportId' in from && !port) throw new Error('실지형 자료가 없는 공항입니다.')
      const [lon, lat] = port ? port.data.reference : [(from as { lonDeg: number }).lonDeg, (from as { latDeg: number }).latDeg]
      const high = ground?.peakM(lon, lat) ?? 0, altitudeM = clamp(Math.round((high + START_CLEAR_M) / 100) * 100, 1500, MAX_ALTITUDE_M)
      const speedMps = 0.85 * cruiseMps, base = initialState(spec, { ...start, place, altitudeM, speedMps, gearDown: place === 'runway' }, G, [0, 0, 0])
      const s: SimState = { ...base, originM: ecef(lon, lat, geoidAt(lon, lat)), weather: startWeather(plan.weather) }
      if (!port) return s
      const end = endOf(port, 'departure', plan.weather.from.windEnuMps), spot = placingAt(localOf(s).frame, port, runwayPoint(end, 60), end.headingRad, wheelM)
      return { ...s, posM: spot.posM, qBodyToLocal: fromAttitude(spot.headingRad, 0, 0), placing: spot, assist: { ...s.assist, hdgRad: wrap(spot.headingRad), altM: Math.round((end.altitudeM + 1000) / 100) * 100 } }
    },

    env(s): Environment {
      const l = localOf(s), { frame } = l, here = located(frame, s.posM), weather = weatherNow(s)
      const fade = clamp(CALM_DEG + 1 - Math.abs(here.latDeg), 0, 1), wind = windAt(weather, here.altitudeM - (s.groundM ?? 0))
      const heading = attitude(s.qBodyToLocal).headingRad
      let nav: ReturnType<typeof guide> | null = null
      return {
        ...earthSurface(frame, ground, l.close), windEnuMps: [wind[0] * fade, wind[1] * fade, wind[2] * fade], gustMps: weather.gustMps, grip01: GRIP[weather.precipitation],
        goals: [], chosenCourse: true, get nav() { return nav ??= guide(s, l, here.altitudeM) }, taxi: null,
        runway(posM) {
          // 활주로 위라면 기수가 향한 쪽 활주로를 따라 구르고, 다른 곳에서는 지금 방향으로 곧게 달린다.
          const near = nearestPort(l.close, frame.toEcef(posM))
          if (near && near.distanceM < NEAR_PORT_M) for (const r of near.port.ends) {
            const v = runwayView(localRunway(frame, near.port, r), posM)
            if (Math.abs(wrap(v.headingRad - heading)) < Math.PI / 2 && Math.abs(v.right) < r.widthM && v.along > -200 && v.along < r.lengthM) return v
          }
          return { along: 0, right: 0, headingRad: heading, lengthM: 3000, altitudeM: s.groundM ?? 0 }
        },
        chart: {
          altitudeLabel: '고도 (평균 해면)', routeName: '방향과 고도 유지', route: [], last: { name: `${l.nearest.port.name} 공항`, centerM: l.nearest.centerM }, now: null,
          runways: l.runways, taxi: [], spanM: s.onGround ? 6000 : 60_000,
        },
      }
    },

    after(_before, s) {
      const l = localOf(s)
      if (s.placing || Math.hypot(...s.posM) <= RECENTER_M) return { next: s, events: [] }
      const here = located(l.frame, s.posM), polar = Math.abs(here.latDeg) > (s.axisM ? LEAVE_POLAR_DEG : POLAR_DEG)
      const next = recenter(s, l.frame, here, polar ? l.frame.north : null)
      if (!s.axisM && !next.axisM) return { next, events: [] }
      // 축이 돌면 고른 방향도 같은 만큼 돌려 진로를 지킨다.
      const to = frameAt(next.originM!, next.axisM).toLocal([0, 1, 2].map(i => next.originM![i] + l.frame.north[i]) as unknown as V3)
      return { next: { ...next, assist: { ...next.assist, hdgRad: wrap(s.assist.hdgRad + Math.atan2(to[0], to[1])) } }, events: [] }
    },

    prepare(s) {
      if (!ground || !s.originM) return
      const { frame } = localOf(s), epoch = Math.floor(s.tick / 7200) + 1
      ground.cancel(epoch - 1)
      const around = (posM: V3, reachM: number) => {
        const { lonDeg, latDeg } = geodetic(frame.toEcef(posM)), dLat = reachM / 111_000, dLon = Math.min(180, dLat / Math.max(0.01, Math.cos(latDeg * Math.PI / 180)))
        ground.request([lonDeg - dLon, latDeg - dLat, lonDeg + dLon, latDeg + dLat], epoch)
      }
      around(s.placing?.posM ?? s.posM, 7000)
      if (!s.onGround) for (let d = 5000; d <= LOOK_M; d += 5000) for (const course of [s.assist.hdgRad, Math.atan2(s.velMps[0], s.velMps[1])]) around([s.posM[0] + Math.sin(course) * d, s.posM[1] + Math.cos(course) * d, 0], 3000)
    },

    weather: weatherNow,
  }
}
/** 자유비행을 시작할 수 있는 공항인지. 자료를 받기 전에도 답한다. */
export const canStartAt = (airportId: string) => (airportOf(airportId)?.check ?? 'pending') !== 'pending'
