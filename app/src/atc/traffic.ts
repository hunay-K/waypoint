import { clamp, wrap } from '../sim/math'
import { alongRunway, runwayPoint, type Port, type RunwayEnd, type XY } from '../world/airport/port'
import { headingAt, pointAt, reroute, routeIn, routeOut, type TaxiRoute } from '../world/airport/taxi'
import { cancel, follow, holder, holds, release, request, seize, type Reservation } from './reservations'

export type TrafficLevel = 'off' | 'low' | 'normal'
type Mode = 'parked' | 'taxi' | 'takeoff' | 'away' | 'approach' | 'rollout'
/** 주변 항공기 한 대. 정해진 선을 따라 움직이며 플레이어와 부딪히지 않는다. */
export interface Craft {
  id: string
  mode: Mode
  standId: string | null
  route: TaxiRoute | null
  /** 길을 새로 정할 때마다 바뀌는 예약 이름 */
  serial: string
  inbound: boolean
  doneM: number
  speedMps: number
  /** 활주로 시작에서 앞으로 간 거리와 활주로 위 높이 */
  alongM: number
  upM: number
  /** 주기장을 떠나거나 돌아올 틱 */
  dueTick: number
  waitTicks: number
  noseIn: boolean
}
export interface Traffic {
  airportId: string
  craft: readonly Craft[]
  /** 떠나온 공항의 요약. 돌아가면 같은 기체를 되살린다. */
  kept: Readonly<Record<string, readonly Craft[]>>
}
export interface TrafficContext { sessionId: string; port: Port; end: RunwayEnd; tick: number }

const COUNT: Record<TrafficLevel, number> = { off: 0, low: 2, normal: 4 }
const DT = 1 / 60
const SECOND = 60, MINUTE = 3600
const TAXI_MPS = 8
const FAR_M = 9000
/** 이 거리 안에서 활주로를 잡지 못한 채 다가오면 내리지 않고 지나간다. */
const DECIDE_M = 1200
const AIM_M = 320
const GLIDE = Math.tan(3 * Math.PI / 180)
const TURN_TICKS = 10 * SECOND
/** 이보다 짧은 구간은 그다음 구간과 한 구간으로 묶어 예약한다. 멈출 자리가 나오지 않기 때문이다. */
const MIN_SPAN_M = 40

const parked = (id: string, standId: string, dueTick: number): Craft => ({ id, mode: 'parked', standId, route: null, serial: '', inbound: false, doneM: 0, speedMps: 0, alongM: 0, upM: 0, dueTick, waitTicks: 0, noseIn: false })
const away = (id: string, dueTick: number): Craft => ({ ...parked(id, '', dueTick), mode: 'away', standId: null })
/** 기체와 시각에서 정해지는 간격. 난수를 쓰지 않아 다시 재생해도 같다. */
const pause = (c: Craft, tick: number, from: number, spread: number) => from + (tick * 7919 + c.id.charCodeAt(c.id.length - 1) * 104_729) % spread

export function startTraffic(level: TrafficLevel, port: Port, playerStandId: string | null, tick: number): Traffic {
  const stands = port.stands.filter(s => s.id !== playerStandId)
  return {
    airportId: port.id, kept: {},
    craft: Array.from({ length: COUNT[level] }, (_, i) => i % 2
      ? away(`${port.id}-${i + 1}`, tick + (70 + i * 55) * SECOND) : parked(`${port.id}-${i + 1}`, stands[stands.length - 1 - i].id, tick + (50 + i * 65) * SECOND)),
  }
}

/** 다른 공항에 다가가면 떠나온 곳의 기체는 주기 중이거나 떠난 것으로 요약한다. */
export function visit(t: Traffic, list: readonly Reservation[], level: TrafficLevel, port: Port, playerStandId: string | null, tick: number): { traffic: Traffic; reservations: Reservation[] } {
  if (t.airportId === port.id) return { traffic: t, reservations: [...list] }
  const summary = t.craft.map(c => c.standId && (c.mode === 'parked' || c.inbound || c.mode === 'rollout' || c.mode === 'approach') ? parked(c.id, c.standId, c.dueTick) : away(c.id, c.dueTick))
  const ids = new Set(t.craft.map(c => c.id))
  const back = t.kept[port.id]?.map((c, i) => c.standId === playerStandId && playerStandId ? away(c.id, tick + MINUTE) : { ...c, dueTick: Math.max(c.dueTick, tick + (40 + i * 60) * SECOND) })
  return {
    traffic: { airportId: port.id, craft: back ?? startTraffic(level, port, playerStandId, tick).craft, kept: { ...t.kept, [t.airportId]: summary } },
    reservations: list.filter(r => !ids.has(r.aircraftId)),
  }
}

const at = (c: Craft, port: Port): XY | null => c.mode === 'taxi' && c.route ? pointAt(c.route, c.doneM) : c.mode === 'parked' ? port.stands.find(s => s.id === c.standId)?.at ?? null : null

/** 실제로 있는 자리만 점유한다. 모든 기체의 자리를 잡은 뒤에 새 요청을 받는다. */
export function resumeTraffic(t: Traffic, list: readonly Reservation[], c: TrafficContext): Reservation[] {
  let out = [...list]
  for (const craft of t.craft) {
    const who = { sessionId: c.sessionId, aircraftId: craft.id, tick: c.tick }
    if (craft.standId && craft.mode !== 'takeoff') out = seize(out, { ...who, resourceId: `${c.port.id}/stand/${craft.standId}` })
    if (craft.mode === 'taxi' && craft.route) out = follow(out, { ...who, portId: c.port.id }, craft.route.spans, craft.doneM)
    const [along, right] = at(craft, c.port) ? alongRunway(c.end, at(craft, c.port)!) : [craft.alongM, 0]
    const onRunway = craft.mode === 'rollout' || (craft.mode === 'takeoff' && craft.upM === 0) || (craft.mode === 'taxi' && Math.abs(right) < 60 && along > -60)
    if (onRunway) out = seize(out, { ...who, resourceId: `${c.port.id}/runway` })
  }
  return out
}

export function moveTraffic(t: Traffic, list: readonly Reservation[], c: TrafficContext): { traffic: Traffic; reservations: Reservation[] } {
  if (!t.craft.length) return { traffic: t, reservations: [...list] }
  let reservations = [...list]
  const craft = t.craft.map(one => { const next = move(one, reservations, c, t.craft); reservations = next.list; return next.craft })
  return { traffic: { ...t, craft }, reservations }
}

function move(before: Craft, list: Reservation[], { sessionId, port, end, tick }: TrafficContext, all: readonly Craft[]): { craft: Craft; list: Reservation[] } {
  const c = { ...before }, runway = `${port.id}/runway`, standOf = (id: string | null) => `${port.id}/stand/${id}`
  const who = { sessionId, aircraftId: c.id, tick }
  const ask = (requestId: string, resourceIds: string[]) => { list = request(list, { ...who, requestId, resourceIds, expiryTick: tick + 3 * MINUTE }) }
  const mine = (id: string) => holds(list, c.id, id)
  const drop = (id: string) => { if (list.some(r => r.aircraftId === c.id && r.resourceId === id)) list = release(list, c.id, id) }
  const dropAll = () => { list = list.filter(r => r.aircraftId !== c.id) }
  const leave = () => { dropAll(); Object.assign(c, away(c.id, tick + pause(c, tick, 3 * MINUTE, 3 * MINUTE))) }
  const park = () => { dropAll(); list = seize(list, { ...who, resourceId: standOf(c.standId) }); Object.assign(c, { ...parked(c.id, c.standId!, tick + pause(c, tick, 4 * MINUTE, 4 * MINUTE)), noseIn: true }) }

  switch (c.mode) {
    case 'parked': {
      if (!mine(standOf(c.standId))) list = seize(list, { ...who, resourceId: standOf(c.standId) })
      if (tick < c.dueTick) break
      const route = routeOut(port, port.stands.find(s => s.id === c.standId)!, end)
      if (route) Object.assign(c, { mode: 'taxi', route, inbound: false, doneM: 0, speedMps: 0, waitTicks: 0, noseIn: false, serial: `${c.id}:${tick}` })
      break
    }
    case 'taxi': {
      const r = c.route!, last = r.alongM.at(-1)!
      list = follow(list, { ...who, portId: port.id }, r.spans, c.doneM)
      const here = r.spans.findIndex(s => s.to > c.doneM), next = here < 0 ? [] : r.spans.filter((s, i) => i >= here && (i <= here + 1 || s.from < r.spans[here].to + MIN_SPAN_M))
      if (next.length && next.some(s => !mine(`${port.id}/${s.id}`))) ask(`${c.serial}:${here}`, next.map(s => `${port.id}/${s.id}`))
      const closed = here < 0 ? undefined : r.spans.slice(here).find(s => !mine(`${port.id}/${s.id}`))
      let limit = closed ? Math.max(c.doneM, closed.from - 8) : last
      if (r.holdM !== null) {
        // 착륙하려고 다가오거나 정지선에서 이륙을 기다리는 플레이어 앞으로 들어가지 않는다. 이미 승인받았으면 그대로 간다.
        const waited = list.some(x => x.resourceId === runway && x.state === 'queued' && !all.some(a => a.id === x.aircraftId))
        if (waited && !mine(runway)) list = cancel(list, `${c.serial}:runway`)
        else if (c.doneM > r.holdM - 60) ask(`${c.serial}:runway`, [runway])
        if (!mine(runway)) limit = Math.min(limit, Math.max(c.doneM, r.holdM))
        else if (c.doneM > r.holdM) list = seize(list, { ...who, resourceId: runway })
        if (c.doneM > 45) drop(standOf(c.standId))
      } else if (Math.abs(alongRunway(end, pointAt(r, c.doneM))[1]) > 60) drop(runway)
      const target = Math.min(TAXI_MPS, Math.sqrt(1.6 * Math.max(0, limit - c.doneM)))
      c.speedMps = Math.max(0, c.speedMps + clamp(target - c.speedMps, -1.5 * DT, 0.8 * DT))
      if (limit - c.doneM < 0.3) c.speedMps = 0
      c.doneM = Math.min(last, c.doneM + c.speedMps * DT)
      c.waitTicks = c.speedMps === 0 ? c.waitTicks + 1 : 0
      if (c.doneM >= last - 0.5) {
        if (c.inbound) park()
        else Object.assign(c, { mode: 'takeoff', alongM: alongRunway(end, pointAt(r, last))[0], upM: 0, route: null, standId: null })
        break
      }
      if (!closed || !c.waitTicks || !c.doneM || !next.includes(closed)) break
      // 서로 마주 보고 막힌 주변 기체끼리만 풀어 준다. 플레이어가 지나가는 동안은 그대로 기다린다.
      const blocker = holder(list, `${port.id}/${closed.id}`)
      if (!all.some(x => x.id === blocker)) break
      if (c.waitTicks % (30 * SECOND) === 0) {
        // 아직 들어가지 않은 예약을 거두고, 지금 구간의 끝에서 막힌 구간을 피해 다시 찾는다.
        const taken = new Set(list.filter(x => x.aircraftId !== c.id && x.state !== 'queued').map(x => x.resourceId.slice(port.id.length + 1)))
        const route = reroute(port, r, here, c.inbound ? port.stands.find(s => s.id === c.standId)! : end, taken)
        if (route) {
          list = cancel(list, `${c.serial}:${here}`)
          Object.assign(c, { route, serial: `${c.id}:${tick}` })
        }
      }
      if (c.waitTicks > 60 * SECOND) { if (c.inbound) park(); else leave() }
      break
    }
    case 'takeoff': {
      const lifted = c.speedMps > 45
      c.speedMps = Math.min(76, c.speedMps + 2.2 * DT)
      c.alongM += c.speedMps * DT
      if (lifted) c.upM += Math.min(6, (c.speedMps - 44) * 0.6) * DT
      if (c.alongM > end.lengthM) drop(runway)
      if (c.alongM > end.lengthM + 7000) leave()
      break
    }
    case 'away': {
      if (tick < c.dueTick) break
      if (!c.standId) {
        const free = port.stands.toReversed().find(s => !holder(list, standOf(s.id)))
        if (!free) { c.dueTick = tick + MINUTE; break }
        c.standId = free.id
        ask(`${c.id}:stand:${tick}`, [standOf(free.id)])
      } else if (mine(standOf(c.standId))) Object.assign(c, { mode: 'approach', alongM: -FAR_M, speedMps: 68, upM: (AIM_M + FAR_M) * GLIDE })
      else { list = list.filter(r => r.aircraftId !== c.id); c.standId = null }
      break
    }
    case 'approach': {
      list = seize(list, { ...who, resourceId: standOf(c.standId) })
      c.speedMps = Math.max(60, c.speedMps - 0.1 * DT)
      c.alongM += c.speedMps * DT
      c.upM = Math.max(0, (AIM_M - c.alongM) * GLIDE)
      if (c.alongM > -4500) ask(`${c.id}:landing:${c.standId}:${c.dueTick}`, [runway])
      if (c.alongM > -DECIDE_M && !mine(runway)) { dropAll(); Object.assign(c, { mode: 'takeoff', standId: null }); break }
      if (c.upM === 0) c.mode = 'rollout'
      break
    }
    case 'rollout': {
      list = seize(seize(list, { ...who, resourceId: runway }), { ...who, resourceId: standOf(c.standId) })
      c.speedMps = Math.max(8, c.speedMps - 1.6 * DT)
      c.alongM += c.speedMps * DT
      if (c.speedMps > 12) break
      const route = routeIn(port, end, c.alongM, c.alongM + 50, port.stands.find(s => s.id === c.standId)!)
      if (route) Object.assign(c, { mode: 'taxi', route, inbound: true, doneM: 0, waitTicks: 0, serial: `${c.id}:${tick}` })
      else park()
    }
  }
  return { craft: c, list }
}

/** 그리기용 자세. aboveM은 활주로나 지면에서 바퀴까지의 높이다. */
export function craftPose(c: Craft, port: Port, end: RunwayEnd, tick: number): { at: XY; headingRad: number; pitchRad: number; aboveM: number } {
  if (c.mode === 'taxi' && c.route) {
    const behind = headingAt(c.route, Math.max(0, c.doneM - 5)), ahead = headingAt(c.route, c.doneM + 5)
    return { at: pointAt(c.route, c.doneM), headingRad: behind + wrap(ahead - behind) / 2, pitchRad: 0, aboveM: 0 }
  }
  if (c.mode === 'parked') {
    const s = port.stands.find(s => s.id === c.standId)!
    // 머리를 안쪽으로 두고 섰으면 떠나기 전에 제자리에서 돌아선다.
    const turned = c.noseIn ? clamp((tick - c.dueTick + TURN_TICKS) / TURN_TICKS, 0, 1) - 1 : 0
    return { at: s.at, headingRad: s.headingRad + turned * Math.PI, pitchRad: 0, aboveM: 0 }
  }
  return { at: runwayPoint(end, c.alongM), headingRad: end.headingRad, pitchRad: c.mode === 'takeoff' && c.speedMps > 43 ? 0.13 : c.mode === 'approach' ? 0.03 : 0, aboveM: c.upM }
}
