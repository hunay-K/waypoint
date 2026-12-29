import { describe, expect, test } from 'vitest'
import { grant, holder, occupy, request, type Reservation } from '../src/atc/reservations'
import { cargoState, operate, PLAYER, startOperation, type Motion, type OpsContext, type Operation } from '../src/ops/operation'
import { portOf, runwayPoint, type XY } from '../src/world/airport/port'
import { pointAt, routeOut } from '../src/world/airport/taxi'

const [gimpo, jeju] = [portOf('gimpo')!, portOf('jeju')!]
const ctx: OpsContext = { sessionId: 's1', from: gimpo, to: jeju, departure: gimpo.ends[0], arrival: jeju.ends[0], kind: 'pax' }
const amounts = { payloadKg: 850, fuelKg: 450, fromFuelKg: 120 }

/** 물리 없이 기체의 움직임만 넣어 운항 판정을 돌린다. */
function rig(context = ctx) {
  let ops = startOperation(context, amounts, 0), tick = 0
  const seen: { arrived: { airportId: string; quality: boolean }[]; places: { at: XY }[]; loads: { payloadKg: number; fuelKg: number }[] } = { arrived: [], places: [], loads: [] }
  const port = (id: string | null) => id === 'jeju' ? jeju : gimpo
  const still = (at: XY, portId: string | null = 'gimpo'): Omit<Motion, 'tick'> => ({ portId, at, wheels: [at], speedMps: 0, headingRad: 0, onGround: true, aboveM: 0, rollRad: 0, rollRateRadps: 0, arrival: [-400_000, 0], landingMps: 0 })
  let motion = still(gimpo.stands[0].at)
  return {
    get ops() { return ops }, set ops(next: Operation) { ops = next },
    seen, port, still,
    move(next: Partial<Omit<Motion, 'tick'>>) { motion = { ...motion, ...next } },
    run(ticks: number, edges: string[] = []) {
      for (let i = 0; i < ticks; i++) {
        const out = operate(ops, { ...motion, tick: ++tick }, i ? [] : edges, context)
        ops = { ...out.ops, reservations: grant(out.ops.reservations) }
        if (out.arrived) seen.arrived.push(out.arrived)
        if (out.place) seen.places.push(out.place)
        if (out.load) seen.loads.push(out.load)
      }
      return ops
    },
    text: () => ops.messages.map(m => m.text).join('\n'),
  }
}
type Rig = ReturnType<typeof rig>
const service = (r: Rig) => r.run(1300, ['ops:board', 'ops:fuel', 'ops:check'])
const lift = (r: Rig) => { r.run(2, ['ops:move']); r.move({ onGround: false, aboveM: 500, speedMps: 80, portId: null }); r.run(10) }
const fly = (r: Rig) => { lift(r); r.move({ portId: 'jeju', arrival: [-5000, 0] }); r.run(5) }
const touchDown = (r: Rig, along = 1200, speedMps = 15) => { r.move({ portId: 'jeju', onGround: true, aboveM: 0, speedMps, at: runwayPoint(jeju.ends[0], along), wheels: [runwayPoint(jeju.ends[0], along)], headingRad: jeju.ends[0].headingRad, arrival: [along, 0] }); r.run(5) }
const standOf = (r: Rig) => jeju.stands.find(s => s.id === r.ops.standId)!

describe('지상 서비스', () => {
  test('탑승, 급유, 점검을 마쳐야 준비되고 같은 작업을 다시 눌러도 한 번만 진행한다', () => {
    const r = rig()
    expect(r.ops.stage).toBe('parked')
    r.run(1, ['ops:move'])
    expect(r.ops.stage).toBe('parked')
    r.run(300, ['ops:fuel'])
    const half = r.seen.loads.at(-1)!.fuelKg
    expect(half).toBeGreaterThan(120)
    expect(half).toBeLessThan(450)
    r.run(1, ['ops:fuel'])
    expect(r.ops.tasks.fuel!.leftTicks).toBeLessThan(r.ops.tasks.fuel!.totalTicks - 299)
    r.run(1200, ['ops:board', 'ops:check'])
    expect(r.ops.stage).toBe('ready')
    expect(r.seen.loads.at(-1)).toEqual({ payloadKg: 850, fuelKg: 450 })
    expect(r.text()).toContain('이동을 요청할까요?')
  })
  test('중간에 저장했다 이어도 남은 시간에서 계속하고 급유량이 늘지 않는다', () => {
    const a = rig(), b = rig()
    a.run(400, ['ops:fuel'])
    b.run(200, ['ops:fuel'])
    b.ops = structuredClone(b.ops)
    b.run(200, ['ops:resume'])
    expect(b.ops.tasks.fuel).toEqual(a.ops.tasks.fuel)
    expect(b.seen.loads.at(-1)).toEqual(a.seen.loads.at(-1))
  })
})

describe('출발 이동', () => {
  test('경로가 열리면 정지선까지, 활주로가 비면 활주로까지 허가한다', () => {
    const r = rig()
    service(r)
    r.run(2, ['ops:respond'])
    expect(r.ops.stage).toBe('moving')
    r.run(1)
    const { taxi } = r.ops
    expect(taxi!.limitM).toBeCloseTo(taxi!.holdM!)
    expect(r.text()).toContain('안내선을 표시할까요?')
    r.run(1, ['ops:respond'])
    expect(r.ops.guide).toBe(true)
    expect(r.text()).toContain('안내선을 표시했습니다')
    expect(r.text()).not.toContain('표시할까요?')
    r.move({ at: pointAt(taxi!, taxi!.holdM! - 2) })
    // 가까운 위치부터 차례로 찾으므로 경로를 따라 옮긴다.
    r.ops = { ...r.ops, taxi: { ...taxi!, doneM: taxi!.holdM! - 10 } }
    r.run(3)
    expect(r.ops.taxi!.limitM).toBeCloseTo(taxi!.alongM.at(-1)!)
    const end = taxi!.alongM.at(-1)!
    r.ops = { ...r.ops, taxi: { ...taxi!, doneM: end - 5 } }
    r.move({ at: pointAt(taxi!, end - 1), headingRad: gimpo.ends[0].headingRad, speedMps: 3 })
    r.run(2)
    expect(r.ops.ground).toBe('takeoff')
    expect(holder(r.ops.reservations, 'gimpo/runway')).toBe(PLAYER)
    // 활주하다 앞서 지난 유도로 옆을 지나도 길을 다시 묻지 않는다.
    r.ops = { ...r.ops, taxi: { ...r.ops.taxi!, doneM: 300 } }
    r.move({ at: pointAt(taxi!, 300), speedMps: 30 })
    r.run(2)
    expect(r.ops.taxi!.requestId).toBe(taxi!.requestId)
    expect(r.text()).not.toContain('표시할까요?')
    r.move({ onGround: false, aboveM: 30, speedMps: 50 })
    r.run(2)
    expect(r.ops.stage).toBe('airborne')
    expect(r.ops.reservations.filter(x => x.resourceId.startsWith('gimpo/'))).toEqual([])
  })
  test('이륙하면 지상에서 묻던 것은 더 묻지 않는다', () => {
    const r = rig()
    service(r)
    r.run(4, ['ops:move'])
    expect(r.ops.messages.some(m => m.action === 'guide')).toBe(true)
    lift(r)
    expect(r.ops.messages.filter(m => m.action)).toEqual([])
  })
  test('다른 기체가 길을 쓰면 순번을 알리고, 30초 뒤 다른 길을, 60초 뒤 생략을 제안한다', () => {
    const r = rig()
    service(r)
    // 가장 짧은 길의 마지막 구간을 막으면 다른 진입점으로 돌아갈 수 있다.
    r.run(2, ['ops:move'])
    const first = r.ops.taxi!.spans.map(s => s.id)
    const block = (id: string) => { r.ops = { ...r.ops, reservations: occupy(grant(request([], { sessionId: 's1', requestId: 'ai', aircraftId: 'gimpo-1', resourceIds: [`gimpo/${id}`], tick: 0, expiryTick: 1e9 })), 'gimpo-1', `gimpo/${id}`) } }
    const again = rig()
    service(again)
    r.ops = again.ops
    block(first[0])
    r.run(3, ['ops:move'])
    expect(r.text()).toContain('대기 순번 2번')
    expect(r.ops.taxi!.limitM).toBe(0)
    const waited = r.ops.waitTicks
    r.run(3700)
    expect(r.ops.waitTicks - waited).toBe(3700)
    // 길과 활주로를 함께 기다려도 시간은 한 번만 센다.
    const both = r.ops
    r.ops = { ...both, skipping: true, reservations: [...both.reservations, ...occupy(grant(request([], { sessionId: 's1', requestId: 'ai-runway', aircraftId: 'gimpo-2', resourceIds: ['gimpo/runway'], tick: 0, expiryTick: 1e9 })), 'gimpo-2', 'gimpo/runway')] }
    r.run(100)
    expect(r.ops.waitTicks - both.waitTicks).toBe(100)
    r.ops = both
    expect(r.text()).toContain('지상 이동을 생략할 수 있습니다')
    expect(r.ops.messages.filter(m => m.text.includes('대기 순번'))).toHaveLength(1)
    r.run(3, ['ops:respond'])
    expect(r.seen.places).toHaveLength(1)
    const [place] = r.seen.places
    expect(Math.abs((place.at[0] - gimpo.ends[0].start[0]) * gimpo.ends[0].dir[1] - (place.at[1] - gimpo.ends[0].start[1]) * gimpo.ends[0].dir[0])).toBeLessThan(1)
  })
  test('막힌 구간을 돌아갈 길이 있으면 30초 뒤 그 길로 바꾼다', () => {
    const r = rig({ ...ctx, departure: gimpo.ends[1] })
    service(r)
    const ready = r.ops
    r.run(2, ['ops:move'])
    const last = r.ops.taxi!.spans.map(s => s.id).find(id => routeOut(gimpo, gimpo.stands[0], gimpo.ends[1], new Set([id])))!
    r.ops = { ...ready, reservations: occupy(grant(request(ready.reservations, { sessionId: 's1', requestId: 'ai', aircraftId: 'gimpo-1', resourceIds: [`gimpo/${last}`], tick: 0, expiryTick: 1e9 })), 'gimpo-1', `gimpo/${last}`) }
    r.run(1810, ['ops:move'])
    expect(r.ops.taxi!.spans.map(s => s.id)).not.toContain(last)
    expect(r.ops.taxi!.limitM).toBeGreaterThan(0)
  })
})

describe('도착 판정', () => {
  test('AIRPORT-02 주기장 안에서 179틱 멈췄다 움직이면 도착이 아니고 180틱 이어서 멈춰야 한 번 도착한다', () => {
    const r = rig()
    service(r); fly(r); touchDown(r)
    expect(r.ops.stage).toBe('landed')
    const stand = standOf(r)
    r.move({ at: stand.at, wheels: [stand.at], speedMps: 0.4, headingRad: 0 })
    r.run(179)
    r.move({ speedMps: 1 })
    r.run(5)
    expect(r.seen.arrived).toEqual([])
    r.move({ speedMps: 0.4 })
    r.run(179)
    expect(r.seen.arrived).toEqual([])
    r.run(1)
    expect(r.seen.arrived).toEqual([{ airportId: 'jeju', quality: true }])
    r.run(500)
    expect(r.seen.arrived).toHaveLength(1)
    expect(r.ops.stage).toBe('arrived')
  })
  test('바퀴 하나라도 주기장 밖이면 세지 않는다', () => {
    const r = rig()
    service(r); fly(r); touchDown(r)
    const stand = standOf(r)
    r.move({ at: stand.at, speedMps: 0, wheels: [stand.at, [stand.at[0] + 40, stand.at[1]]] })
    r.run(400)
    expect(r.seen.arrived).toEqual([])
  })
  test('AIRPORT-03 출발지와 도착지가 같아도 뜬 적이 없으면 도착하지 않는다', () => {
    const r = rig({ ...ctx, to: gimpo, arrival: gimpo.ends[0] })
    service(r)
    r.run(1000)
    expect(r.seen.arrived).toEqual([])
    expect(r.ops.stage).toBe('ready')
  })
  test('목적지가 아닌 공항에 내리면 의뢰를 유지하고 안내한다', () => {
    const r = rig()
    service(r)
    lift(r)
    r.move({ onGround: true, aboveM: 0, speedMps: 2, at: runwayPoint(gimpo.ends[0], 1500), portId: 'gimpo' }); r.run(300)
    expect(r.ops.stage).toBe('landed')
    expect(r.text()).toContain('목적지는 제주입니다')
    expect(r.seen.arrived).toEqual([])
    r.run(3, ['ops:skip'])
    expect(r.seen.places).toHaveLength(1)
    expect(r.ops.stage).toBe('moving')
  })
  test('활주로가 아닌 곳에만 닿으면 도착으로 치지 않는다', () => {
    const r = rig()
    service(r); fly(r)
    r.move({ portId: 'jeju', onGround: true, aboveM: 0, speedMps: 0 })
    r.run(5)
    const stand = standOf(r)
    r.move({ at: stand.at, wheels: [stand.at] })
    r.run(400)
    expect(r.seen.arrived).toEqual([])
  })
  test('착륙 뒤 지상 이동을 생략하면 주기장에 놓고 3초 뒤 도착한다', () => {
    const r = rig()
    service(r); fly(r); touchDown(r)
    r.run(3, ['ops:skip'])
    expect(r.seen.places.at(-1)!.at).toEqual(standOf(r).at)
    r.move({ at: standOf(r).at, wheels: [standOf(r).at], speedMps: 0 })
    r.run(180)
    expect(r.seen.arrived).toHaveLength(1)
  })
  test('배정한 주기장이 막히면 다른 곳을 주고, 빈 곳이 없으면 생략해 한 번만 도착한다', () => {
    const full = (ids: string[]) => ids.reduce((list, id) => occupy(grant(request(list, { sessionId: 's1', requestId: `ai:${id}`, aircraftId: `jeju-${id}`, resourceIds: [`jeju/stand/${id}`], tick: 0, expiryTick: 1e9 })), `jeju-${id}`, `jeju/stand/${id}`), [] as Reservation[])
    const one = rig()
    service(one)
    one.ops = { ...one.ops, reservations: full([jeju.stands[0].id]) }
    fly(one)
    expect(one.ops.standId).toBe(jeju.stands[1].id)
    expect(one.text()).toContain('도착 구역이 혼잡합니다')
    const none = rig()
    service(none)
    none.ops = { ...none.ops, reservations: full(jeju.stands.map(s => s.id)) }
    fly(none); touchDown(none, 1200, 5)
    none.run(3700)
    expect(none.ops.standId).toBeNull()
    expect(none.text()).toContain('지상 이동을 생략할 수 있습니다')
    none.run(400, ['ops:skip'])
    expect(none.seen.arrived).toHaveLength(1)
  })
  test('여객 쾌적도를 잃으면 도착해도 우수 운항이 아니다', () => {
    const r = rig()
    service(r)
    lift(r)
    r.move({ rollRad: 0.8 }); r.run(40); r.move({ rollRad: 0 })
    r.move({ portId: 'jeju', arrival: [-5000, 0] }); r.run(5)
    touchDown(r)
    const { at } = standOf(r)
    r.move({ at, wheels: [at], speedMps: 0 }); r.run(180)
    expect(r.seen.arrived).toEqual([{ airportId: 'jeju', quality: false }])
  })
})

describe('오래 걸리는 지상 이동', () => {
  const LONG = 11 * 3600
  const block = (r: Rig, id: string) => { r.ops = { ...r.ops, reservations: occupy(grant(request(r.ops.reservations, { sessionId: 's1', requestId: 'ai', aircraftId: 'gimpo-1', resourceIds: [`gimpo/${id}`], tick: 0, expiryTick: 1e9 })), 'gimpo-1', `gimpo/${id}`) } }
  test('착륙 뒤 10분을 넘겨 이동해도 주기장과 경로를 잃지 않는다', () => {
    const r = rig()
    service(r); fly(r); touchDown(r, 1200, 0)
    const { taxi, standId } = r.ops
    expect(taxi!.limitM).toBe(taxi!.alongM.at(-1))
    r.run(LONG)
    expect(r.ops.standId).toBe(standId)
    expect(r.ops.taxi!.limitM).toBe(taxi!.alongM.at(-1))
    expect(r.text()).not.toContain('대기')
  })
  test('출발 경로 예약이 끝나면 남은 길을 다시 요청한다', () => {
    const r = rig()
    service(r)
    r.run(3, ['ops:move'])
    r.run(LONG)
    expect(r.ops.taxi!.limitM).toBeCloseTo(r.ops.taxi!.holdM!)
    expect(r.text()).not.toContain('대기')
  })
  test('이동 도중에 다시 찾은 길은 지금 있는 자리에서 시작한다', () => {
    const r = rig({ ...ctx, departure: gimpo.ends[1] })
    service(r)
    r.run(3, ['ops:move'])
    const { taxi } = r.ops, i = taxi!.spans.findIndex((s, k) => k > 1 && s.to - s.from > 60), here = pointAt(taxi!, taxi!.spans[i].from + 5)
    // 앞쪽 구간 가운데, 막혀도 돌아갈 길이 있는 곳
    const ahead = taxi!.spans.slice(i + 1).map(s => s.id).find(id => routeOut(gimpo, { node: taxi!.nodes[i + 1], at: here }, gimpo.ends[1], new Set([id])))!
    r.ops = { ...r.ops, taxi: { ...taxi!, doneM: taxi!.spans[i].from + 5 }, reservations: [] }
    r.move({ at: here })
    block(r, ahead)
    r.run(1810)
    expect(r.ops.taxi!.spans.map(s => s.id)).not.toContain(ahead)
    const now = pointAt(r.ops.taxi!, r.ops.taxi!.doneM)
    expect(Math.hypot(now[0] - here[0], now[1] - here[1])).toBeLessThan(1)
    expect(r.ops.taxi!.limitM).toBeGreaterThan(r.ops.taxi!.doneM)
  })
})

describe('어긋난 상황에서 이어 가기', () => {
  /** 들판에 내린 상태 */
  const field = (r: Rig) => { r.move({ portId: null, onGround: true, aboveM: 0, speedMps: 0, at: [30_000, 0], wheels: [[30_000, 0]] }); r.run(3) }
  const asked = (r: Rig, id: string) => r.ops.messages.find(m => m.id === id)?.action

  test('잘못 내려 출발 활주로로 돌아가면 처음 실은 만큼 다시 채운다', () => {
    const r = rig()
    service(r)
    lift(r)
    field(r)
    const before = r.seen.loads.length
    r.run(3, ['ops:skip'])
    expect(r.seen.places).toHaveLength(1)
    expect(r.seen.loads.slice(before)).toEqual([{ payloadKg: 850, fuelKg: 450 }])
  })
  test('두 번째로 잘못 내려도 안내와 버튼이 다시 나온다', () => {
    const r = rig()
    service(r)
    lift(r)
    field(r)
    r.run(3, ['ops:skip'])
    r.move({ portId: null, onGround: false, aboveM: 500, speedMps: 80 })
    r.run(5)
    expect(asked(r, 'wrong')).toBeNull()
    field(r)
    expect(asked(r, 'wrong')).toBe('skip')
    expect(r.ops.messages.at(-1)!.id).toBe('wrong')
  })
  test('활주로에 조금 비뚤게 멈춰 있어도 이륙을 시작할 수 있다', () => {
    const r = rig(), end = gimpo.ends[0]
    service(r)
    r.run(3, ['ops:move'])
    const taxi = r.ops.taxi!, last = taxi.alongM.at(-1)!, [x, y] = pointAt(taxi, last)
    const place = (offM: number, turnRad: number) => {
      r.ops = { ...r.ops, ground: 'taxi', taxi: { ...r.ops.taxi!, doneM: last } }
      r.move({ at: [x + end.dir[1] * offM, y - end.dir[0] * offM], headingRad: end.headingRad + turnRad, speedMps: 0 })
      r.run(3)
      return r.ops.ground
    }
    expect(place(5, 1.5)).toBe('taxi')
    expect(place(5, 0.09)).toBe('takeoff')
  })
  test('착륙 활주 중 활주로 옆으로 벗어나 멈춰도 주기장까지 길을 낸다', () => {
    const r = rig()
    service(r)
    fly(r)
    touchDown(r, 1200, 40)
    expect(r.ops.taxi).toBeNull()
    const end = jeju.ends[0], [x, y] = runwayPoint(end, 1300), at: XY = [x + end.dir[1] * 45, y - end.dir[0] * 45]
    r.move({ at, wheels: [at], arrival: [1300, 45], speedMps: 0 })
    r.run(3)
    expect(r.ops.taxi).not.toBeNull()
  })
  test('활주로에 닿지 않고 풀밭에 내렸으면 주기장 이동 요청을 묵혀 두지 않는다', () => {
    const r = rig()
    service(r)
    fly(r)
    const end = jeju.ends[0], [x, y] = runwayPoint(end, 1300), at: XY = [x + end.dir[1] * 80, y - end.dir[0] * 80]
    r.move({ portId: 'jeju', onGround: true, aboveM: 0, speedMps: 0, at, wheels: [at], arrival: [1300, 80] })
    r.run(3)
    r.run(3, ['ops:skip'])
    expect(r.ops.touched).toBe(false)
    expect(r.ops.skipping).toBe(false)
    touchDown(r)
    expect(r.seen.places).toEqual([])
  })
  test('다시 60초를 기다리면 생략을 다시 제안한다', () => {
    const r = rig()
    service(r)
    r.run(1, ['ops:move'])
    const block = () => { r.ops = { ...r.ops, taxi: { ...r.ops.taxi!, limitM: 0 }, reservations: [...r.ops.reservations.filter(x => x.aircraftId === PLAYER && x.resourceId.includes('/stand/')), ...gimpo.runways.length ? r.ops.taxi!.spans.map(s => ({ sessionId: 's1', requestId: `x:${s.id}`, aircraftId: 'gimpo-9', resourceId: `gimpo/${s.id}`, enqueueTick: 0, state: 'occupied' as const, expiryTick: Infinity })) : []] } }
    const free = () => { r.ops = { ...r.ops, reservations: r.ops.reservations.filter(x => x.aircraftId === PLAYER) } }
    block()
    r.run(3700)
    expect(asked(r, 'skip')).toBe('skip')
    free()
    r.run(5)
    expect(asked(r, 'skip')).toBeNull()
    block()
    r.run(3700)
    expect(asked(r, 'skip')).toBe('skip')
  })
  test('안내선을 켜 둔 채 길이 다시 열리면 묻지 않는다', () => {
    const r = rig()
    service(r)
    r.run(3, ['ops:move'])
    r.run(1, ['ops:respond'])
    r.ops = { ...r.ops, taxi: { ...r.ops.taxi!, limitM: 0 } }
    r.run(2)
    expect(asked(r, 'path')).toBeNull()
    expect(r.ops.guide).toBe(true)
  })
})

test('알림은 최근 열 건만 두고 같은 ID는 고친다', () => {
  const r = rig()
  service(r)
  r.run(2, ['ops:move'])
  expect(new Set(r.ops.messages.map(m => m.id)).size).toBe(r.ops.messages.length)
  expect(r.ops.messages.length).toBeLessThanOrEqual(10)
})

describe('화물 운송', () => {
  const freight: OpsContext = { ...ctx, kind: 'freight' }
  const arriveWith = (landingMps: number, rollRad = 0, context = freight, waitTicks = 0) => {
    const r = rig(context)
    r.ops = { ...r.ops, waitTicks }
    service(r); lift(r)
    r.move({ rollRad, landingMps }); r.run(120)
    r.move({ portId: 'jeju', rollRad: 0, arrival: [-5000, 0] }); r.run(5)
    touchDown(r); r.run(10)
    const s = standOf(r)
    r.move({ at: s.at, wheels: [s.at], speedMps: 0, arrival: [1300, 200] }); r.run(200)
    return r.seen.arrived
  }
  test('접지가 초속 5m 이하면 우수 운항이고 기울기는 보지 않는다', () => {
    expect(arriveWith(5, 0.9)).toEqual([{ airportId: 'jeju', quality: true }])
    expect(arriveWith(5.01)).toEqual([{ airportId: 'jeju', quality: false }])
  })
  test('긴급 화물은 납기 안에 도착해야 우수 운항이고, 관제를 기다린 시간은 빼고 잰다', () => {
    // 이 흐름은 도착까지 1,600틱 남짓, 약 27초가 걸린다.
    const due = (dueSec: number) => ({ ...freight, dueSec })
    expect(arriveWith(1, 0, due(60))).toEqual([{ airportId: 'jeju', quality: true }])
    expect(arriveWith(1, 0, due(20))).toEqual([{ airportId: 'jeju', quality: false }])
    expect(arriveWith(1, 0, due(20), 15 * 60)).toEqual([{ airportId: 'jeju', quality: true }])
  })
  test('화물 상태는 싣는 동안의 진행과 고정을 차례로 보인다', () => {
    const r = rig(freight)
    expect(cargoState(r.ops)).toBe('적재 전')
    r.run(300, ['ops:board'])
    expect(cargoState(r.ops)).toMatch(/^적재 중 \d+%$/)
    r.run(1000)
    expect(cargoState(r.ops)).toBe('고정됨')
  })
  test('안내 문구가 승객 대신 화물을 말한다', () => {
    const r = rig(freight)
    expect(r.text()).toContain('화물 적재')
    expect(r.text()).not.toContain('탑승')
  })
})
