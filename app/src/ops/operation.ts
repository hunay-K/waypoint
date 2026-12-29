import { cancel, expire, follow, holder, holds, queuePosition, request, seize, type Reservation } from '../atc/reservations'
import { comfortStep, type Comfort } from '../domain/comfort'
import { clamp, mix, wrap } from '../sim/math'
import type { Phase } from '../sim/state'
import { SOFT_LANDING_MPS } from '../world/aurora'
import { alongRunway, onRunway, runwayPoint, type Port, type RunwayEnd, type Stand, type XY } from '../world/airport/port'
import { inStand, project, reroute, routeIn, routeOut, type TaxiRoute } from '../world/airport/taxi'

export type Stage = 'parked' | 'servicing' | 'ready' | 'moving' | 'airborne' | 'landed' | 'arrived'
export type TaskId = 'board' | 'fuel' | 'check'
export interface Task { requestId: string; totalTicks: number; leftTicks: number }
export type Action = 'move' | 'guide' | 'skip'
/** action이 있으면 플레이어가 응답할 수 있는 알림이다. */
export interface Message { id: string; tick: number; text: string; action: Action | null }

export interface Operation {
  stage: Stage
  /** 지상에서 보조 조종이 할 일 */
  ground: Phase
  tasks: Readonly<Record<TaskId, Task | null>>
  load: { fromFuelKg: number; fuelKg: number; payloadKg: number }
  /** 지금 있거나 향하는 주기장 */
  standId: string | null
  taxi: (TaxiRoute & { portId: string; requestId: string; doneM: number; limitM: number }) | null
  /** 안내선 표시 */
  guide: boolean
  /** 관제를 기다리기 시작한 틱과 지금까지 기다린 틱. 납기 계산에서 뺀다. */
  waitingSince: number | null
  waitTicks: number
  skipping: boolean
  /** 공중에 뜬 기록과 목적지 활주로에 닿은 기록. 둘 다 있어야 도착할 수 있다. */
  flown: boolean
  touched: boolean
  stillTicks: number
  comfort: Comfort
  messages: readonly Message[]
  reservations: readonly Reservation[]
}

/** 운항 판정이 읽는 기체의 움직임. at과 wheels는 portId 공항의 좌표다. */
export interface Motion {
  tick: number
  /** 가까이 있는 공항 */
  portId: string | null
  at: XY
  wheels: readonly XY[]
  speedMps: number
  headingRad: number
  onGround: boolean
  aboveM: number | null
  rollRad: number
  rollRateRadps: number
  /** 도착 활주로에서 본 위치 */
  arrival: readonly [along: number, right: number]
  /** 마지막 착륙에서 가장 빨랐던 하강 접촉 속력 */
  landingMps: number
}
export interface OpsContext { sessionId: string; from: Port; to: Port; departure: RunwayEnd; arrival: RunwayEnd; kind: 'pax' | 'freight'; /** 긴급 화물편의 납기 */ dueSec?: number }
export interface Outcome {
  ops: Operation
  /** 지상 이동을 생략해 옮길 자리 */
  place?: { portId: string; at: XY; headingRad: number }
  load?: { payloadKg: number; fuelKg: number }
  arrived?: { airportId: string; quality: boolean }
}

export const PLAYER = 'PLAYER'
const SECOND = 60
const TASK_TICKS: Record<TaskId, number> = { board: 20 * SECOND, fuel: 15 * SECOND, check: 8 * SECOND }
export const STILL_TICKS = 180
const STILL_MPS = 0.5
const REROUTE_TICKS = 30 * SECOND
const OFFER_TICKS = 60 * SECOND
/** 이보다 빠르면 아직 착륙 활주 중이다. */
const TAXI_IN_MPS = 22
const EXPIRY_TICKS = 10 * 60 * SECOND

export function startOperation(c: OpsContext, load: { payloadKg: number; fuelKg: number; fromFuelKg: number }, tick: number, standId = c.from.stands[0].id): Operation {
  return {
    stage: 'parked', ground: 'parked', tasks: { board: null, fuel: null, check: null }, load, standId, taxi: null, guide: false, waitingSince: null, waitTicks: 0,
    skipping: false, flown: false, touched: false, stillTicks: 0, comfort: { ok: true, streak: 0 },
    messages: [{ id: 'service', tick, text: `${BOARDING[c.kind]}, 급유, 기체 점검을 마치면 이동을 요청할 수 있습니다.`, action: null }],
    reservations: seize([], { sessionId: c.sessionId, aircraftId: PLAYER, resourceId: `${c.from.id}/stand/${standId}`, tick }),
  }
}

export const BOARDING = { pax: '탑승', freight: '화물 적재' } as const
/** 준비가 끝나지 않은 이유. 없으면 빈 배열이다. */
export const unfinished = (o: Operation, kind: OpsContext['kind'] = 'pax') => ([['board', BOARDING[kind]], ['fuel', '급유'], ['check', '기체 점검']] as const).filter(([id]) => o.tasks[id]?.leftTicks !== 0).map(([, name]) => name)

/** 한 틱의 지상 서비스, 관제 요청, 도착 판정. 지급은 하지 않고 도착 사건만 알린다. */
export function operate(before: Operation, m: Motion, edges: readonly string[], c: OpsContext): Outcome {
  if (before.stage === 'arrived') return { ops: before }
  const o: Operation = { ...before }
  const out: Outcome = { ops: o }
  const { tick } = m
  const say = (id: string, text: string, action: Action | null = null) => {
    const old = o.messages.find(x => x.id === id)
    if (old?.text === text && old.action === action) return
    o.messages = [...o.messages.filter(x => x !== old), { id, tick, text, action }].slice(-10)
  }
  const answered = (action: Action) => { if (o.messages.some(x => x.action === action)) o.messages = o.messages.map(x => x.action === action ? { ...x, action: null } : x) }
  const ask = (requestId: string, resourceIds: string[], expiryTick = tick + EXPIRY_TICKS) => { o.reservations = request(o.reservations, { sessionId: c.sessionId, requestId, aircraftId: PLAYER, resourceIds, tick, expiryTick }) }
  // 도착 주기장은 그리로 가는 동안 만료되지 않는다. 다시 이륙하면 놓는다.
  const askStand = (port: Port, id: string) => ask(`${c.sessionId}:stand:${tick}`, [`${port.id}/stand/${id}`], Infinity)
  const mine = (resourceId: string) => holds(o.reservations, PLAYER, resourceId)
  const give = (test: (resourceId: string) => boolean) => { if (o.reservations.some(r => r.aircraftId === PLAYER && test(r.resourceId))) o.reservations = o.reservations.filter(r => r.aircraftId !== PLAYER || !test(r.resourceId)) }
  const take = (resourceId: string) => { o.reservations = seize(o.reservations, { sessionId: c.sessionId, aircraftId: PLAYER, resourceId, tick }) }
  const runwayOf = (port: Port) => `${port.id}/runway`
  const standOf = (port: Port) => port.stands.find(s => s.id === o.standId) ?? null

  // ── 기다린 시간
  let counted = false
  const waiting = () => { o.waitingSince ??= tick; if (!counted) o.waitTicks++; counted = true; return tick - o.waitingSince }
  const cleared = () => { o.waitingSince = null; answered('skip') }

  /** 길을 정하고 남은 구간을 모두 한꺼번에 요청한다. 앞선 요청은 거둔다. */
  function plan(port: Port, route: TaxiRoute | null, nearM = 0) {
    if (!route) return false
    if (o.taxi) o.reservations = cancel(o.reservations, o.taxi.requestId)
    const requestId = `${c.sessionId}:path:${tick}`, doneM = project(route, m.at, nearM)
    o.taxi = { ...route, portId: port.id, requestId, doneM, limitM: 0 }
    ask(requestId, route.spans.filter(s => s.to >= doneM).map(s => `${port.id}/${s.id}`))
    return true
  }
  const clearPath = () => { const t = o.taxi!; return t.spans.every(s => s.to < t.doneM || mine(`${t.portId}/${s.id}`)) }
  /** 예약을 기다리는 동안의 안내. 30초마다 다른 길을 찾고 60초가 지나면 생략을 제안한다. */
  function queue(port: Port, goal: Stand | RunwayEnd, make: (blocked: ReadonlySet<string>) => TaxiRoute | null) {
    // 들어가기 전에 유효 시간이 지난 요청은 남은 길만 다시 낸다.
    if (!o.reservations.some(r => r.requestId === o.taxi!.requestId && r.state === 'queued')) plan(port, o.taxi, o.taxi!.doneM)
    const waited = waiting(), t = o.taxi!
    if (waited > 0 && waited % REROUTE_TICKS === 0) {
      const taken = new Set(o.reservations.filter(r => r.aircraftId !== PLAYER && r.state !== 'queued').map(r => r.resourceId.slice(port.id.length + 1)))
      const here = t.doneM > t.spans[0].from ? t.spans.findIndex(s => s.to > t.doneM) : -1
      if (t.spans.some(s => s.to >= t.doneM && taken.has(s.id)) && plan(port, here < 0 ? make(taken) : reroute(port, t, here, goal, taken), t.doneM)) return say('path', '앞이 막혀 다른 유도로로 안내합니다.')
    }
    const ahead = queuePosition(o.reservations, t.requestId)
    if (ahead) say('path', `앞선 기체가 이동 중입니다. 대기 순번 ${ahead + 1}번`)
    if (waited >= OFFER_TICKS) offerSkip()
  }
  const offerSkip = () => { if (!o.skipping) say('skip', '대기가 길어지고 있습니다. 지상 이동을 생략할 수 있습니다.', 'skip') }
  const opened = (where: string) => o.guide ? say('path', `${where}까지 경로가 열렸습니다. 안내선을 따라가세요.`) : say('path', `${where}까지 경로가 열렸습니다. 안내선을 표시할까요?`, 'guide')
  const follows = (port: Port) => { o.reservations = follow(o.reservations, { sessionId: c.sessionId, aircraftId: PLAYER, portId: port.id, tick }, o.taxi!.spans, o.taxi!.doneM) }

  /** 도착 주기장을 하나 잡는다. 앞 순서가 차 있으면 다음 빈 곳이다. */
  function assignStand() {
    if (o.standId) return
    const free = c.to.stands.find(s => !holder(o.reservations, `${c.to.id}/stand/${s.id}`))
    if (!free) return say('stand', '빈 주기장이 없습니다. 비는 대로 안내합니다.')
    o.standId = free.id
    askStand(c.to, free.id)
    say('stand', free === c.to.stands[0] ? `도착 주기장은 ${free.name}입니다.` : `도착 구역이 혼잡합니다. 다른 주기장(${free.name})으로 안내합니다.`)
  }
  const inbound = (s: Stand) => (blocked?: ReadonlySet<string>) => {
    const along = alongRunway(c.arrival, m.at)[0]
    return routeIn(c.to, c.arrival, along, along + m.speedMps ** 2 / 2 + 40, s, blocked)
  }
  const outbound = (blocked?: ReadonlySet<string>) => routeOut(c.from, standOf(c.from) ?? c.from.stands[0], c.departure, blocked)

  // ── 플레이어의 요청
  const commands = edges.flatMap(e => e === 'ops:respond' || e === 'respond' ? o.messages.filter(x => x.action).slice(-1).map(x => `ops:${x.action}`) : [e])
  for (const command of commands) {
    const [, name, value] = command.split(':')
    if (!command.startsWith('ops:')) continue
    if ((name === 'board' || name === 'fuel' || name === 'check') && (o.stage === 'parked' || o.stage === 'servicing') && !o.tasks[name]) {
      if (name === 'fuel' && Number.isFinite(+value) && value) o.load = { ...o.load, fuelKg: Math.max(o.load.fromFuelKg, +value) }
      o.tasks = { ...o.tasks, [name]: { requestId: `${c.sessionId}:${name}`, totalTicks: TASK_TICKS[name], leftTicks: TASK_TICKS[name] } }
      o.stage = 'servicing'
    }
    if (name === 'move' && o.stage === 'ready') {
      answered('move')
      if (plan(c.from, outbound())) { o.stage = 'moving'; o.ground = 'taxi' }
    }
    if (name === 'guide') {
      const asked = o.messages.some(x => x.action === 'guide')
      o.guide = !o.guide
      answered('guide')
      if (asked && o.guide) say('path', '안내선을 표시했습니다.')
    }
    if (name === 'skip' && (o.stage === 'ready' || o.stage === 'moving' || (o.stage === 'landed' && m.speedMps < 20))) { o.skipping = true; answered('skip') }
    if (name === 'resume') {
      // 이전 세션의 예약은 모두 버리고, 실제로 서 있는 곳부터 다시 잡는다.
      o.reservations = []
      const port = o.stage === 'landed' || o.stage === 'airborne' ? c.to : c.from
      if (o.standId) { const s = standOf(port); if (s && m.portId === port.id && inStand(s, m.at)) take(`${port.id}/stand/${s.id}`); else askStand(port, o.standId) }
      if (o.taxi) {
        follows(port)
        plan(port, o.taxi, o.taxi.doneM)
      }
    }
  }

  // ── 지상 서비스. 남은 시간만큼만 싣고 넣으므로 중단했다 이어도 늘지 않는다.
  if (o.stage === 'servicing') {
    const tasks = { ...o.tasks }
    for (const id of ['board', 'fuel', 'check'] as const) { const t = tasks[id]; if (t && t.leftTicks > 0) tasks[id] = { ...t, leftTicks: t.leftTicks - 1 } }
    o.tasks = tasks
    const done = (id: TaskId) => tasks[id] ? 1 - tasks[id].leftTicks / tasks[id].totalTicks : 0
    out.load = { payloadKg: o.load.payloadKg * done('board'), fuelKg: mix(o.load.fromFuelKg, o.load.fuelKg, done('fuel')) }
    if (!unfinished(o).length) { o.stage = 'ready'; say('service', `${c.kind === 'pax' ? '탑승과' : '화물 적재와'} 급유, 점검이 끝났습니다. 이동을 요청할까요?`, 'move') }
  }

  const port = m.portId === c.to.id ? c.to : m.portId === c.from.id ? c.from : null
  const lifted = !m.onGround && (m.aboveM ?? Infinity) > 15

  if ((o.stage === 'moving' || o.stage === 'landed') && lifted) {
    o.stage = 'airborne'; o.ground = 'rollout'; o.flown = true; o.touched = false; o.taxi = null; o.guide = false; o.skipping = false
    o.standId = null
    give(() => true)
    cleared()
    o.messages = o.messages.map(x => x.action ? { ...x, action: null } : x)
    say('flight', `이륙했습니다. ${c.to.name}로 향합니다.`)
  }

  if (o.stage === 'moving' && o.taxi) {
    // 이륙 활주를 시작하면 지상 경로는 끝난 것이다. 계속 따라가면 활주로 옆 유도로에 다시 붙어 길을 새로 요청한다.
    const rolling = o.ground === 'takeoff'
    const t = o.taxi = rolling ? o.taxi : { ...o.taxi, doneM: project(o.taxi, m.at, o.taxi.doneM) }
    const last = t.alongM.at(-1)!, runway = runwayOf(c.from), [, right] = alongRunway(c.departure, m.at)
    follows(c.from)
    if (t.doneM > 45) give(id => id.startsWith(`${c.from.id}/stand/`))
    const ready = !rolling && clearPath()
    if (ready && t.limitM === 0) { cleared(); opened(`활주로 ${c.departure.name} 앞`) }
    if (!ready && !rolling) queue(c.from, c.departure, outbound)
    if (ready || o.skipping) {
      if (t.doneM > t.holdM! - 60 || o.skipping) {
        ask(`${c.sessionId}:takeoff:${t.requestId}`, [runway])
        if (mine(runway)) { cleared(); say('runway', `활주로 ${c.departure.name}에서 이륙할 수 있습니다.`) }
        else { say('runway', '활주로를 다른 기체가 쓰고 있습니다. 정지선에서 기다려 주세요.'); if (waiting() >= OFFER_TICKS && !o.skipping) offerSkip() }
      }
      if (o.taxi === t) t.limitM = mine(runway) ? last : t.holdM!
    }
    if (m.onGround && onRunway(c.from, m.at, c.from.ends)) {
      if (!holder(o.reservations, runway) || mine(runway)) take(runway)
      else say('runway', '허가 없이 활주로에 들어왔습니다. 다른 기체가 지나갈 때까지 기다려 주세요.')
    }
    // 구르는 동안에는 곧게 맞춘 뒤에 시작한다. 이미 멈췄으면 활주하면서 바로잡을 수 있는 만큼은 받아들인다.
    const off = Math.abs(wrap(m.headingRad - c.departure.headingRad)), aside = Math.abs(right)
    const aligned = (off < 0.06 && aside < 4) || (m.speedMps < 1 && off < 0.3 && aside < 15)
    if (mine(runway) && aligned && t.doneM > last - 14) { o.ground = 'takeoff'; o.guide = false }
    if (o.skipping && mine(runway)) {
      // 활주로가 빈 것을 확인한 뒤 이륙 자리로 옮긴다.
      o.skipping = false; o.ground = 'takeoff'; o.guide = false
      give(id => id !== runway)
      o.taxi = { ...t, doneM: last, limitM: last }
      out.place = { portId: c.from.id, at: runwayPoint(c.departure, alongRunway(c.departure, t.points.at(-1)!)[0]), headingRad: c.departure.headingRad }
    }
  }
  if (o.stage === 'ready' && o.skipping && plan(c.from, outbound())) { o.stage = 'moving'; o.ground = 'taxi'; answered('move') }

  if (o.stage === 'airborne') {
    o.comfort = comfortStep(o.comfort, m.rollRad, m.rollRateRadps, !m.onGround)
    const [along, right] = m.arrival, distance = Math.hypot(along, right)
    if (distance < 15_000 && o.flown && !o.standId && tick % SECOND === 0 || (distance < 15_000 && !o.standId && !o.messages.some(x => x.id === 'stand'))) assignStand()
    if (along > -9000 && along < 0 && Math.abs(right) < 2500) {
      ask(`${c.sessionId}:landing:${c.to.id}`, [runwayOf(c.to)])
      say('landing', mine(runwayOf(c.to)) ? `활주로 ${c.arrival.name}에 착륙할 수 있습니다.` : `활주로 ${c.arrival.name}를 다른 기체가 쓰고 있습니다. 비는 대로 알립니다.`)
    }
    if (m.onGround) { o.stage = 'landed'; o.waitingSince = null }
  }

  if (o.stage === 'landed') {
    if (port !== c.to) {
      o.ground = 'stopped'
      say('wrong', `${port ? `${port.name}에 내렸습니다. ` : '공항이 아닌 곳에 내렸습니다. '}이 의뢰의 목적지는 ${c.to.name}입니다. 출발 활주로로 돌아가 연료를 다시 채우고 이륙할 수 있습니다.`, m.speedMps < 20 ? 'skip' : null)
      if (o.skipping) {
        o.skipping = false; o.stage = 'moving'; o.standId ??= c.from.stands[0].id
        if (plan(c.from, outbound())) { answered('skip'); o.skipping = true; out.load = { payloadKg: o.load.payloadKg, fuelKg: o.load.fuelKg } }
      }
    } else {
      const runway = runwayOf(c.to)
      if (onRunway(c.to, m.at)) { o.touched = true; if (!holder(o.reservations, runway) || mine(runway)) take(runway) }
      else if (Math.abs(m.arrival[1]) > 60) give(id => id === runway)
      if (!o.touched) { o.skipping = false; say('off', '활주로가 아닌 곳에 내렸습니다. 활주로로 들어가면 도착을 이어 갑니다.') }
      else {
        say('landed', `${c.to.name}에 착륙했습니다.`)
        if (!o.standId && tick % SECOND === 0) assignStand()
        const s = standOf(c.to)
        // 활주로 옆으로 벗어나 멈춘 것까지 받아들인다. 주기장에 선 뒤에는 길을 다시 내지 않는다.
        const [along, right] = m.arrival, beside = Math.abs(right) < 100 && along > 0 && along < c.arrival.lengthM
        if (!o.taxi && s && m.speedMps < TAXI_IN_MPS && (beside || onRunway(c.to, m.at))) plan(c.to, inbound(s)())
        o.ground = o.taxi && m.speedMps < TAXI_IN_MPS ? 'taxi' : 'rollout'
        if (o.taxi) {
          const t = o.taxi = { ...o.taxi, doneM: project(o.taxi, m.at, o.taxi.doneM) }
          follows(c.to)
          if (clearPath() && mine(`${c.to.id}/stand/${o.standId}`)) {
            if (t.limitM < t.alongM.at(-1)!) { cleared(); opened(s!.name) }
            t.limitM = t.alongM.at(-1)!
          } else {
            t.limitM = Math.max(0, t.spans[0].from - 25)
            queue(c.to, s!, inbound(s!))
          }
        } else if (!s && waiting() >= OFFER_TICKS) offerSkip()
        if (o.skipping) {
          o.skipping = false
          if (!s) return arrive()
          out.place = { portId: c.to.id, at: s.at, headingRad: s.headingRad }
          give(id => id !== `${c.to.id}/stand/${s.id}`)
          o.taxi = null; o.ground = 'parked'
        }
        const parked = !!s && m.speedMps < STILL_MPS && m.wheels.every(w => inStand(s, w))
        if (parked) { o.ground = 'parked'; take(`${c.to.id}/stand/${s.id}`) }
        o.stillTicks = parked ? o.stillTicks + 1 : 0
        if (o.stillTicks >= STILL_TICKS) return arrive()
      }
    }
  }
  if (o.reservations.some(r => r.state === 'granted')) o.reservations = expire(o.reservations, tick)
  return out

  function arrive(): Outcome {
    o.stage = 'arrived'; o.ground = 'parked'; o.taxi = null; o.guide = false
    say('arrived', '도착을 확인했습니다. 운항 결과를 확인하세요.')
    return { ops: o, arrived: { airportId: c.to.id, quality: (c.kind === 'pax' ? o.comfort.ok : m.landingMps <= SOFT_LANDING_MPS) && spentSec(o, tick) <= (c.dueSec ?? Infinity) } }
  }
}

/** 납기와 견주는 시간. 관제를 기다린 시간은 뺀다. 정지와 자료 지연은 틱이 흐르지 않아 처음부터 들어가지 않는다. */
export const spentSec = (o: Operation, tick: number) => (tick - o.waitTicks) / 60
export const taskProgress = (t: Task | null) => t ? clamp(1 - t.leftTicks / t.totalTicks, 0, 1) : 0
/** 화물칸 계기에 보일 상태 */
export function cargoState({ tasks: { board } }: Operation) {
  const done = taskProgress(board)
  return done === 0 ? '적재 전' : done < 1 ? `적재 중 ${Math.floor(done * 100)}%` : '고정됨'
}
