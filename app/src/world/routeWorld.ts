import type { AircraftSpec } from '../aircraft/hani12'
import { grant } from '../atc/reservations'
import { craftPose, moveTraffic, resumeTraffic, startTraffic, visit, type TrafficContext } from '../atc/traffic'
import type { FlightEvent, V3 } from '../domain/types'
import { cargoState, operate, PLAYER, startOperation, type OpsContext } from '../ops/operation'
import type { FlightConfig, Other, World } from '../sim/host'
import { attitude, fromAttitude, rotate } from '../sim/math'
import { initialState, requireLoad, type Chart, type Environment, type Goal, type Place, type SimState } from '../sim/state'
import { GRIP, startWeather, updateWeather, weatherAt, windAt, type RouteWeather, type Weather } from '../weather/weather'
import { alongRunway, runwayAltitude, runwayPoint, type Port } from './airport/port'
import { ecef, frameAt, geodetic, type GeoFrame } from './GeoFrame'
import { geoidAt } from './geoid'
import { earthSurface, G, inPort, localRunway, located, NEAR_PORT_M, nearestPort, placingAt, RECENTER_M, recenter, runwayView, type LocalRunway } from './onEarth'
import { planRoute, type RoutePlan } from './routePlan'
import type { Bounds, SurfaceProvider } from './SurfaceProvider'

export type { RoutePlan } from './routePlan'

/** 주변 항공기를 움직이는 거리. 밖에서는 요약해 둔다. */
const TRAFFIC_M = 25_000
const LEAVE_M = 12_000, ENTER_M = 15_000

/** 한 원점에서 본 두 공항과 항로. 원점을 옮길 때만 다시 계산한다. */
interface Local {
  originM: V3
  frame: GeoFrame
  nav: (Goal & { name: string })[]
  goals: Goal[]
  views: Record<'departure' | 'arrival', LocalRunway>
  runways: Chart['runways']
  fromM: V3
  toM: V3
}

/** 실제 지형 위에서 한 구간을 비행한다. ground가 없으면 화면 표시에만 쓰고 지면은 모두 모르는 것으로 답한다. */
export function routeWorld(config: FlightConfig, plan: RoutePlan, ground: SurfaceProvider | null, spec: AircraftSpec): World {
  const WHEEL_M = spec.gearContacts[0].positionM[2]
  const { from, to, departure, arrival, waypoints } = planRoute(plan, spec)
  const ops: OpsContext = { sessionId: config.sessionId, from, to, departure, arrival, kind: plan.kind ?? 'pax', dueSec: plan.dueSec }
  const ports = [from, to]
  const endOf = (port: Port) => port === from ? departure : arrival
  let cache: Local | null = null

  function localOf(originM: V3): Local {
    if (cache && cache.originM.every((v, i) => v === originM[i])) return cache
    const frame = frameAt(originM)
    const place = (lon: number, lat: number, altitudeM = 0) => frame.toLocal(ecef(lon, lat, altitudeM + geoidAt(lon, lat)))
    const centers = waypoints.map(w => place(...w.at, w.altitudeM))
    const [fromM, toM] = [place(...from.data.reference), place(...to.data.reference)]
    return cache = {
      originM, frame, fromM, toM,
      nav: waypoints.map(({ name, altitudeM, speedMps, radiusM }, i) => {
        const before = centers[i - 1] ?? fromM, [e, n] = [centers[i][0] - before[0], centers[i][1] - before[1]], d = Math.hypot(e, n)
        return { id: `nav-${i + 1}`, name, centerM: centers[i], radiusM, rule: 'pass', course: [e / d, n / d, 0], altitudeM, speedMps }
      }),
      goals: [
        { id: plan.goalIds[0], centerM: fromM, radiusM: LEAVE_M, rule: 'leave' },
        { id: plan.goalIds[1], centerM: toM, radiusM: ENTER_M, rule: 'enter' },
      ],
      views: { departure: localRunway(frame, from, departure), arrival: localRunway(frame, to, arrival) },
      runways: ports.flatMap(p => p.runways.map(r => ({ from: inPort(frame, p, r.start), to: inPort(frame, p, runwayPoint(r, r.lengthM)), widthM: r.widthM }))),
    }
  }

  const nearest = (ecefM: V3) => nearestPort(ports, ecefM)!
  const weatherNow = (s: SimState, l: Local): Weather => {
    const [a, b] = [l.fromM, l.toM].map(p => Math.hypot(p[0] - s.posM[0], p[1] - s.posM[1]))
    return weatherAt(s.weather!, s.tick, a / (a + b))
  }

  function chart(s: SimState, l: Local): Chart {
    const o = s.ops!
    const stand = to.stands.find(x => x.id === o.standId), landed = o.stage === 'landed' || o.stage === 'arrived'
    const runway: Place = { name: `활주로 ${departure.name}`, centerM: l.views.departure.at }
    return {
      altitudeLabel: '고도 (평균 해면)', routeName: '항로 비행', route: l.nav,
      last: { name: `활주로 ${arrival.name}`, centerM: l.views.arrival.at },
      now: landed ? stand ? { name: `${stand.name} 주기장`, centerM: inPort(l.frame, to, stand.at) } : null : o.stage === 'airborne' ? null : runway,
      runways: l.runways, taxi: o.taxi && o.guide ? o.taxi.points.map(p => inPort(l.frame, o.taxi!.portId === to.id ? to : from, p)) : [],
      spanM: o.stage === 'airborne' ? 30_000 : 4000,
      ...(plan.kind === 'freight' ? { cargo: { kg: plan.payloadKg, state: cargoState(o) } } : {}),
    }
  }

  function env(s: SimState): Environment {
    const l = localOf(s.originM!), { frame } = l
    const weather = weatherNow(s, l)
    const altitudeM = located(frame, s.posM).altitudeM
    const o = s.ops!
    return {
      ...earthSurface(frame, ground, ports),
      windEnuMps: windAt(weather, altitudeM - (s.groundM ?? 0)), gustMps: weather.gustMps, grip01: GRIP[weather.precipitation],
      goals: l.goals, nav: l.nav,
      runway(posM, use) {
        // 다른 공항에 내렸으면 그 공항의 활주로를 기준으로 구른다.
        const wrong = use === 'arrival' && s.onGround && nearest(frame.toEcef(posM)).port === from
        return runwayView(l.views[wrong ? 'departure' : use], posM)
      },
      get taxi() {
        if (!o.taxi) return null
        const port = o.taxi.portId === to.id ? to : from
        return { points: o.taxi.points.map(p => inPort(frame, port, p)), alongM: o.taxi.alongM, doneM: o.taxi.doneM, limitM: o.taxi.limitM }
      },
      get chart() { return chart(s, l) },
    }
  }

  return {
    env,
    create() {
      requireLoad(spec, plan.payloadKg, plan.fuelKg)
      const base = initialState(spec, { ...config.start, place: 'runway' }, G, [0, 0, 0])
      const l = localOf(from.frame.originM), stand = from.stands[0], spot = placingAt(l.frame, from, stand.at, stand.headingRad, WHEEL_M)
      const load = { payloadKg: plan.payloadKg, fuelKg: Math.max(plan.fuelKg, config.start.fuelKg), fromFuelKg: config.start.fuelKg }
      return {
        ...base, originM: l.originM, posM: spot.posM, qBodyToLocal: fromAttitude(spot.headingRad, 0, 0), placing: spot, assist: { ...base.assist, phase: 'parked' },
        weather: startWeather(plan.weather), ops: startOperation(ops, load, 0, stand.id), traffic: startTraffic(plan.traffic, from, stand.id, 0),
      }
    },
    before: (s, input) => ['parked', 'servicing', 'ready', 'arrived'].includes(s.ops!.stage) ? { ...input, throttle01: 0, brake01: 1, gearDown: true } : input,

    after(_before, s, input): { next: SimState; events: FlightEvent[] } {
      const l = localOf(s.originM!), ecefM = l.frame.toEcef(s.posM), near = nearest(ecefM), here = located(l.frame, s.posM)
      const events: FlightEvent[] = [], next: SimState = { ...s }
      const { tick } = s, port = near.distanceM < NEAR_PORT_M ? near.port : null, pose = attitude(s.qBodyToLocal)
      const view = runwayView(l.views.arrival, s.posM)

      // ── 지상 서비스, 관제 요청, 도착 판정
      const out = operate(s.ops!, {
        tick, portId: port?.id ?? null, at: near.xy,
        wheels: spec.gearContacts.map(g => { const r = rotate(s.qBodyToLocal, g.positionM), p = near.port.frame.toLocal(l.frame.toEcef([s.posM[0] + r[0], s.posM[1] + r[1], s.posM[2] + r[2]])); return [p[0], p[1]] as const }),
        speedMps: Math.hypot(...s.velMps), headingRad: pose.headingRad, onGround: s.onGround, aboveM: s.groundM === null ? null : here.altitudeM - s.groundM - WHEEL_M,
        rollRad: pose.rollRad, rollRateRadps: s.omegaRadps[0], arrival: [view.along, view.right], landingMps: s.landings.at(-1)?.peakMps ?? 0,
      }, input.edges, ops)
      let { reservations } = out.ops
      if (out.load) Object.assign(next, out.load)
      if (out.place) next.placing = placingAt(l.frame, out.place.portId === to.id ? to : from, out.place.at, out.place.headingRad, WHEEL_M)
      if (out.arrived) { events.push({ type: 'arrived', id: `${config.sessionId}:arrived`, tick, ...out.arrived }); next.ended = true }

      // ── 주변 항공기. 가까운 공항의 것만 움직인다.
      let traffic = s.traffic!
      const own = () => reservations.filter(r => r.aircraftId === PLAYER)
      if (near.distanceM < TRAFFIC_M) {
        const standId = out.ops.standId
        const seen = visit(traffic, reservations, plan.traffic, near.port, standId, tick)
        const c: TrafficContext = { sessionId: config.sessionId, port: near.port, end: endOf(near.port), tick }
        // 이어받았거나 멀리 갔다 돌아왔으면 실제로 있는 자리부터 다시 잡는다.
        if (input.edges.includes('ops:resume') || seen.reservations.every(r => r.aircraftId === PLAYER)) seen.reservations = resumeTraffic(seen.traffic, own(), c)
        const moved = moveTraffic(seen.traffic, seen.reservations, c)
        traffic = moved.traffic
        reservations = moved.reservations
      } else reservations = own()
      next.traffic = traffic
      next.ops = { ...out.ops, reservations: grant(reservations) }

      // ── 새로 받은 날씨. 적용한 틱이 입력 기록에 남아 재생해도 같다.
      for (const edge of input.edges) if (edge.startsWith('weather:')) {
        const now = JSON.parse(edge.slice(8)) as RouteWeather
        next.weather = updateWeather(s.weather!, now, tick)
        const text = `새 날씨 자료(${new Date(now.from.validUtcMs).toISOString().slice(11, 16)} UTC)를 받아 30초 동안 바뀝니다.`
        next.ops = { ...next.ops, messages: [...next.ops.messages.filter(m => m.id !== 'weather'), { id: 'weather', tick, text, action: null }].slice(-10) }
      }

      // ── 자료 범위와 원점
      const bounds = ground?.index.bounds
      if (bounds && outside(bounds, here.lonDeg, here.latDeg, 0.002)) {
        events.push({ type: 'failed', id: `outside:${tick}`, tick, reason: '준비된 지형 구역을 벗어났습니다.' })
        next.ended = true
      }
      if (!next.placing && Math.hypot(...s.posM) > RECENTER_M) return { next: recenter(next, l.frame, here), events }
      return { next, events }
    },

    prepare(s) {
      if (!ground || !s.originM) return
      const l = localOf(s.originM), epoch = s.goalIndex + 1
      const around = (posM: V3, halfDeg: number) => { const { lonDeg, latDeg } = geodetic(l.frame.toEcef(posM)); ground.request([lonDeg - halfDeg, latDeg - halfDeg, lonDeg + halfDeg, latDeg + halfDeg], epoch) }
      // 목적지로 방향을 잡은 뒤에는 지나온 곳에서 아직 받지 못한 자료를 버린다.
      if (s.goalIndex > 0) ground.cancel(epoch - 1)
      around(s.posM, 0.03)
      if (s.placing) around(s.placing.posM, 0.01)
      for (const seconds of [30, 60]) around([s.posM[0] + s.velMps[0] * seconds, s.posM[1] + s.velMps[1] * seconds, s.posM[2]], 0.02)
      for (const [port, at] of [[from, l.fromM], [to, l.toM]] as const) {
        const { pad } = port.data
        if (Math.hypot(at[0] - s.posM[0], at[1] - s.posM[1]) < TRAFFIC_M) ground.request([pad.west, pad.south, pad.east, pad.north], epoch)
      }
    },

    weather: s => weatherNow(s, localOf(s.originM!)),

    others(s): Other[] {
      const t = s.traffic
      if (!t?.craft.length) return []
      const port = t.airportId === to.id ? to : from, end = endOf(port)
      return t.craft.filter(c => c.mode !== 'away').map(c => {
        const p = craftPose(c, port, end, s.tick), { lonDeg, latDeg } = geodetic(port.frame.toEcef([p.at[0], p.at[1], 0]))
        const airborne = c.mode === 'takeoff' || c.mode === 'approach' || c.mode === 'rollout'
        return { id: c.id, lonDeg, latDeg, headingRad: p.headingRad, pitchRad: p.pitchRad, altitudeM: airborne ? runwayAltitude(end, alongRunway(end, p.at)[0]) + p.aboveM : null }
      })
    },
  }
}

const outside = ([west, south, east, north]: Bounds, lon: number, lat: number, marginDeg: number) => lon < west + marginDeg || lon > east - marginDeg || lat < south + marginDeg || lat > north - marginDeg
/** 자료가 있는 구역의 끝에 가까우면 참이다. 화면이 미리 알린다. */
export const nearEdge = (bounds: Bounds, lonDeg: number, latDeg: number) => outside(bounds, lonDeg, latDeg, 0.08)
