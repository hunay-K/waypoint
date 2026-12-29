import { describe, expect, test } from 'vitest'
import { specOf } from '../src/aircraft/specs'
import type { AircraftId, V3 } from '../src/domain/types'
import { createPilotInput } from '../src/input/pilotInput'
import { toFrame } from '../src/sim/frame'
import { createHost, worldOf, type FlightConfig } from '../src/sim/host'
import { attitude, dot, length, rotate, sub, wrap } from '../src/sim/math'
import type { AssistMode, SimState } from '../src/sim/state'
import { freeConfig, freeFuelKg } from '../src/ui/voyage'
import { fixedWeather } from '../src/weather/weather'
import { canStartAt, type FreeStart } from '../src/world/freeWorld'
import { frameAt, geodetic } from '../src/world/GeoFrame'
import { geoidAt } from '../src/world/geoid'
import { REGIONS } from '../src/world/regions'
import { buyFirstAircraft, tabs } from './helpers'
import { earthTiles, fly, idle, NOON_KST } from './route.helpers'

const calm = { ...fixedWeather('clear', 7, NOON_KST), windEnuMps: [0, 0, 0] as V3, gustMps: 0 }
const config = (craft: AircraftId, from: FreeStart, assist: AssistMode = 'auto', fuelKg = specOf(craft).fuelCapacityKg): FlightConfig =>
  freeConfig('free', craft, { from, weather: 'clear', time: '12:00', assist, fuelKg }, { from: calm, to: calm }, NOON_KST)
const frameOf = (s: SimState) => frameAt(s.originM!, s.axisM)
const place = (s: SimState) => { const p = geodetic(frameOf(s).toEcef(s.posM)); return { ...p, altitudeM: p.heightM - geoidAt(p.lonDeg, p.latDeg) } }
/** 지구에 붙은 좌표로 본 위치와 기수 방향. 원점이나 축을 바꿔도 이어져야 한다. */
const seen = (s: SimState) => { const f = frameOf(s); return { at: f.toEcef(s.posM), nose: f.direction(rotate(s.qBodyToLocal, [1, 0, 0])) } }

function start(craft: AircraftId, from: FreeStart, headingDeg: number | null = null, ground = earthTiles()) {
  const host = createHost(config(craft, from), null, null, ground)
  if (headingDeg !== null) {
    const s = host.state
    host.push({ sessionId: 'free', seq: 1, tick: s.tick, pitch: 0, roll: 0, yaw: 0, throttle01: s.throttle01, brake01: 0, flap01: 0, gearDown: s.gearDown, trim: s.trim, edges: [`hdg:${headingDeg}`] })
  }
  return host
}
/** 날면서 0.5초마다 위치와 기수가 튀지 않는지, 땅과의 거리가 얼마였는지 본다. */
async function follow(host: ReturnType<typeof createHost>, seconds: number, until: (s: SimState) => boolean = () => false) {
  let last = { ...seen(host.state), tick: host.state.tick }, lowest = Infinity, jumpM = 0, turn = 0, farthest = 0
  const events = await fly(host, seconds * 60, until, s => {
    const now = { ...seen(s), tick: s.tick }, dt = (now.tick - last.tick) / 60
    if (!dt) return
    jumpM = Math.max(jumpM, Math.abs(length(sub(now.at, last.at)) - length(s.velMps) * dt))
    turn = Math.max(turn, Math.acos(Math.min(1, dot(now.nose, last.nose))) * 180 / Math.PI)
    farthest = Math.max(farthest, Math.hypot(s.posM[0], s.posM[1]))
    if (!s.onGround && s.groundM !== null) lowest = Math.min(lowest, place(s).altitudeM - s.groundM)
    last = now
  })
  return { lowest, jumpM, turn, farthest, failed: events.filter(e => e.type === 'failed'), events }
}

test('실제 자료로 확인한 공항은 모두 자유비행의 출발지가 된다', () => {
  for (const a of REGIONS.flatMap(r => r.airports)) expect(canStartAt(a.id), a.id).toBe(true)
  expect(canStartAt('moon')).toBe(false)
})

describe.each(['hani12', 'maru40', 'lumenS', 'vectorF', 'atlasB', 'griffinC'] as const)('%s', craft => {
  test('활주로에서 이륙하고 고른 방향과 고도로 계속 난다. 목표도 도착도 없다', async () => {
    const host = start(craft, { airportId: 'cusco' })
    await fly(host, 60)
    expect(host.state).toMatchObject({ onGround: true, ops: null, training: null })
    // 쿠스코 활주로의 정표고는 약 3,300m다.
    expect(host.state.groundM!).toBeGreaterThan(3200)
    const r = await follow(host, 420), s = host.state
    expect(r.failed).toEqual([])
    expect(r.events.filter(e => e.type !== 'groundMissing')).toEqual([])
    expect(s.onGround).toBe(false)
    expect(place(s).altitudeM - s.groundM!).toBeGreaterThan(250)
    expect(r.jumpM).toBeLessThan(2)
    expect(r.farthest).toBeLessThan(10_300)
  }, 60_000)
  test('주기장이 없는 곳에서는 땅과 떨어진 공중에서 바퀴를 접고 시작한다', async () => {
    const host = start(craft, { lonDeg: 86.9, latDeg: 26.6 }, 90)
    expect(host.state).toMatchObject({ onGround: false, gearDown: false })
    const r = await follow(host, 120)
    expect(r.failed).toEqual([])
    expect(r.lowest).toBeGreaterThan(500)
    expect(length(host.state.velMps)).toBeGreaterThan(0.7 * specOf(craft).autopilot.cruiseMps)
  }, 60_000)
})

test('상세 구역의 경계를 양쪽으로 넘어도 멈추거나 튀지 않는다', async () => {
  const ground = earthTiles(), [, south] = [125.9, 32.9]
  for (const [latDeg, headingDeg, leaves] of [[33.05, 180, true], [32.7, 0, false]] as const) {
    const host = start('vectorF', { lonDeg: 126.3, latDeg }, headingDeg, ground)
    expect(ground.detailed(126.3, latDeg)).toBe(leaves)
    const r = await follow(host, 400, s => leaves ? place(s).latDeg < south - 0.1 : place(s).latDeg > south + 0.1)
    expect(r.failed).toEqual([])
    expect(ground.detailed(place(host.state).lonDeg, place(host.state).latDeg)).toBe(!leaves)
    expect(host.waiting).toBe('')
    expect(r.jumpM).toBeLessThan(2)
  }
}, 60_000)

describe('날짜 변경선', () => {
  test('변경선을 걸친 범위를 요청하면 양쪽의 높이를 모두 받는다', async () => {
    for (const box of [[179.5, 67.5, 180.5, 68.5], [-180.5, 67.5, -179.5, 68.5]] as const) {
      const ground = earthTiles()
      ground.request(box, 1)
      while (ground.waiting) await idle(5)
      // 추코트카의 육지
      for (const lon of [179.7, -179.7, 180.3, -180.3]) expect(ground.sample(lon, 68)).toMatchObject({ water: false, altitudeM: expect.any(Number) })
    }
  })
  test('WORLD-02 동서 어느 쪽으로 넘어도 위치와 기수가 이어지고 경도의 부호만 바뀐다', async () => {
    for (const [lonDeg, headingDeg] of [[179.9, 90], [-179.9, 270]] as const) {
      const host = start('vectorF', { lonDeg, latDeg: -17 }, headingDeg)
      await follow(host, 20)
      const r = await follow(host, 300, s => Math.sign(place(s).lonDeg) !== Math.sign(lonDeg) && Math.abs(place(s).lonDeg) < 179.9)
      expect(r.failed).toEqual([])
      expect(Math.sign(place(host.state).lonDeg)).toBe(-Math.sign(lonDeg))
      expect(Math.abs(place(host.state).latDeg + 17)).toBeLessThan(0.1)
      expect(r.jumpM).toBeLessThan(2)
      expect(r.turn).toBeLessThan(3)
    }
  }, 60_000)
  test('Q07 변경선을 넘은 뒤 끝내고 다시 접속해도 기체 보관 위치, 잔액, 누적 경력, 계약 내역이 출발 전과 같다', async () => {
    const [career, again] = await tabs(2), id = (await career.createPilot()).pilot.id
    await buyFirstAircraft(career, id)
    const before = (await career.load())!, plane = before.airframes[0], logs = await career.journal(id)
    const { session } = await career.startFree(id, plane.id)
    const host = createHost({ ...config(plane.spec, { lonDeg: 179.97, latDeg: 10 }, 'auto', freeFuelKg(plane.fuelKg, plane.spec)), sessionId: session.id }, null, null, earthTiles())
    host.push({ sessionId: session.id, seq: 1, tick: 0, pitch: 0, roll: 0, yaw: 0, throttle01: 1, brake01: 0, flap01: 0, gearDown: false, trim: host.state.trim, edges: ['hdg:90'] })
    await fly(host, 240 * 60, s => place(s).lonDeg < 0)
    expect(place(host.state).lonDeg).toBeLessThan(-179.9)
    expect(host.state.fuelKg).toBeLessThan(plane.fuelKg)
    await career.endFree(id, session.id)
    expect(await again.load(id)).toEqual(before)
    expect(await again.journal(id)).toEqual(logs)
  }, 60_000)
})

test('극점을 곧게 지나 반대편으로 내려오고, 축을 바꿀 때도 위치와 기수가 튀지 않는다', async () => {
  const host = start('vectorF', { lonDeg: 30, latDeg: 88.8 }, 0)
  await follow(host, 20)
  // 출발할 때의 진로가 만드는 큰원에서 벗어나지 않는지 본다.
  const f = frameOf(host.state), side = f.direction([1, 0, 0]), axes: boolean[] = []
  let highest = 0, shown = attitude(host.state.qBodyToLocal).headingRad
  const spins: number[] = []
  const r = await follow(host, 3000, s => {
    // 계기에 보이는 방위. 극점 위에서 돌지 않고, 진북으로 돌아올 때 한 번만 바뀐다.
    const { headingRad } = attitude(s.qBodyToLocal)
    if (Math.abs(wrap(headingRad - shown)) > 5 * Math.PI / 180) spins.push(place(s).latDeg)
    shown = headingRad
    if (axes.at(-1) !== !!s.axisM) axes.push(!!s.axisM)
    highest = Math.max(highest, place(s).latDeg)
    return axes.length > 2 && place(s).latDeg < 86.3
  })
  expect(r.failed).toEqual([])
  expect(axes).toEqual([false, true, false])
  expect(highest).toBeGreaterThan(89.9)
  expect(spins).toHaveLength(1)
  expect(spins[0]).toBeLessThan(86.6)
  const end = place(host.state)
  expect(end.latDeg).toBeLessThan(86.31)
  expect(Math.abs(Math.abs(end.lonDeg - 30) - 180)).toBeLessThan(5)
  expect(Math.abs(dot(seen(host.state).at, side))).toBeLessThan(20_000)
  expect(r.jumpM).toBeLessThan(2)
  expect(r.turn).toBeLessThan(3)
  // 진북 축으로 돌아온 뒤에는 남쪽으로 가고 있다.
  expect(Math.abs(host.state.assist.hdgRad)).toBeGreaterThan(3)
}, 90_000)

describe('입문 보조가 나는 동안의 방향과 고도', () => {
  const setup = (from: FreeStart) => {
    const c = config('hani12', from), ground = earthTiles(), host = createHost(c, null, null, ground), frame = () => toFrame(host.state, 'free', worldOf(c, ground).env(host.state), specOf('hani12'))
    const said: string[] = [], input = createPilotInput('free', frame(), { pad: () => null, onUi: () => {}, onRefused: r => said.push(r) })
    const go = async (ticks: number) => { for (let i = 0; i < ticks; i += 5) { const k = input.sample(frame(), 5 / 60); if (k) host.push(k); await fly(host, 5) } }
    return { host, frame, input, said, go }
  }
  test('조종을 인수하지 않고도 고를 수 있고, 보조가 그 값을 따라간다', async () => {
    const { host, frame, input, said, go } = setup({ lonDeg: -30, latDeg: 40 })
    expect(frame().assist).toMatchObject({ mode: 'auto', hdgOn: true, altOn: true })
    for (let i = 0; i < 12; i++) { input.key('Period', true); input.key('Period', false) }
    expect(input.command('ALT', 2000)).toBeNull()
    await go(120 * 60)
    expect(host.state.assist).toMatchObject({ mode: 'auto', altM: 2000 })
    expect(Math.atan2(host.state.velMps[0], host.state.velMps[1]) * 180 / Math.PI).toBeCloseTo(60, 0)
    expect(place(host.state).altitudeM).toBeCloseTo(2000, -2)
    // 유지 스위치는 이미 켜진 것과 같으므로 누르면 이유를 알리고, 나머지 조작은 그대로 잠겨 있다.
    input.key('KeyR', true)
    expect(said).toEqual([expect.stringContaining('값을 바꾸면')])
    expect(input.command('POWER', 0.3)).toMatch(/인수/)
  }, 30_000)
  test('극점을 지나며 방위의 기준이 바뀌면 고른 방향도 바뀐 값에서 이어 고른다', async () => {
    const { host, input, go } = setup({ lonDeg: 0, latDeg: 88 })
    await go(5)
    // 축이 돌며 비행 계산이 바꾼 방향
    host.state.assist.hdgRad = Math.PI
    await go(10)
    input.key('Period', true)
    await go(10)
    expect(Math.abs(host.state.assist.hdgRad) * 180 / Math.PI).toBeCloseTo(175, 3)
  })
})

test('한쪽으로만 떠날 수 있는 쿠스코에서는 서풍이 불어도 골짜기 쪽으로 이륙한다', () => {
  const west = { ...calm, windEnuMps: [5, 0, 0] as V3 }, c = config('hani12', { airportId: 'cusco' })
  const { state } = createHost({ ...c, free: { ...c.free!, weather: { from: west, to: west } } }, null, null, earthTiles())
  expect(state.assist.hdgRad * 180 / Math.PI).toBeCloseTo(96, -1)
})

test.each(['hani12', 'atlasB', 'griffinC'] as const)('%s의 입문 보조는 히말라야 앞에서 돌면서 올라 산을 피한다', async craft => {
  const r = await follow(start(craft, { lonDeg: 86.9, latDeg: 26.9 }, 0), 2400)
  expect(r.failed).toEqual([])
  expect(r.lowest).toBeGreaterThan(150)
}, 90_000)

test('지면 자료가 늦으면 그 자리에서 기다리고, 받으면 이어서 난다', async () => {
  let cut = true
  const ground = earthTiles(() => cut), host = createHost(config('hani12', { lonDeg: 2, latDeg: 47 }, 'stable'), null, null, ground), s = host.state
  // 자료가 없어도 땅에 닿을 수 없는 높이에서는 난다. 그 아래로 내려가려 하면 멈춘다.
  host.push({ sessionId: 'free', seq: 1, tick: 0, pitch: 0, roll: 0, yaw: 0, throttle01: s.throttle01, brake01: 0, flap01: 0, gearDown: false, trim: s.trim, edges: ['alt:50', 'hold:alt'] })
  for (let i = 0; i < 1000 && !host.waiting; i++) { host.prepare(); host.advance(30); if (i % 20 === 0) await idle() }
  expect(host.state.tick).toBeGreaterThan(600)
  const stuck = host.state.tick
  for (let i = 0; i < 5; i++) { host.prepare(); host.advance(30); await idle(2) }
  expect(host.state.tick).toBe(stuck)
  expect(host.waiting).not.toBe('')
  expect(ground.failures).toBeGreaterThan(0)
  cut = false
  ground.retry()
  await fly(host, 60)
  expect(host.state.tick).toBe(stuck + 60)
  expect(host.state.groundM).not.toBeNull()
  expect(host.done).toBe(false)
})
