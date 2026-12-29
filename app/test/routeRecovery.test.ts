import { beforeAll, describe, expect, test } from 'vitest'
import { HANI12 } from '../src/aircraft/hani12'
import { toFrame } from '../src/sim/frame'
import { createHost, worldOf, type Applied } from '../src/sim/host'
import { fromAttitude } from '../src/sim/math'
import type { SimState } from '../src/sim/state'
import { MAX_GUST_MPS, MAX_WIND_MPS } from '../src/ui/voyage'
import { fixedWeather, startWeather, windFrom } from '../src/weather/weather'
import { ecef, frameAt } from '../src/world/GeoFrame'
import { depart, fly, idle, NOON_KST, routeConfig, tiles } from './route.helpers'

const config = routeConfig('jeju', 'clear', { traffic: 'normal' })
/** 김포 활주로 3km 앞의 상태. 여러 시험이 여기에서 갈라진다. */
let approach: SimState
/** 순항하며 원점에서 9.9km 떨어진 상태 */
let cruise: SimState
beforeAll(async () => {
  const host = createHost(config, null, null, tiles())
  await depart(host)
  const world = worldOf(config)
  await fly(host, 30 * 3600, s => s.assist.navIndex > 1 && Math.hypot(...s.posM) > 9900)
  cruise = structuredClone(host.state)
  await fly(host, 100 * 3600, s => s.ops!.flown && world.env(s).runway(s.posM, 'arrival').along > -3000 && Math.abs(world.env(s).runway(s.posM, 'arrival').right) < 60)
  approach = structuredClone(host.state)
  expect(approach.ops!.stage).toBe('airborne')
}, 120_000)

const names = (events: { type: string }[]) => events.map(e => e.type).filter(t => t !== 'groundMissing')

test('기종, 의뢰 종류와 새 항목이 없는 M3의 저장도 하늬 12의 여객편으로 이어져 우수 운항으로 도착한다', async () => {
  const { aircraft: _a, route, ...rest } = config, { kind: _k, ...oldRoute } = { kind: 'pax', ...route! }, { axisM: _x, training: _t, ...oldState } = cruise
  const host = createHost(...JSON.parse(JSON.stringify([{ ...rest, route: oldRoute }, oldState])) as [typeof config, SimState], null, tiles())
  const events = await fly(host, 100 * 3600)
  expect(events.at(-1)).toMatchObject({ type: 'arrived', airportId: 'gimpo', quality: true })
}, 120_000)

describe('지면 자료가 끊겼을 때', () => {
  test('Q05, ATC-03 기다리는 동안 기체, 의뢰 시계와 관제 예약이 멈추고, 복구하면 끊기지 않은 비행과 같은 결과로 한 번 도착한다', async () => {
    const whole = createHost(config, structuredClone(approach), null, tiles())
    const expected = await fly(whole, 40 * 3600)
    expect(names(expected)).toEqual(['arrived'])

    let cut = true
    const ground = tiles(() => cut), host = createHost(config, structuredClone(approach), null, ground)
    const events = await fly(host, 60, () => host.waiting !== '')
    // 떠 있는 동안에는 지면을 몰라도 진행하고, 닿을 수 있는 높이에서 멈춘다.
    for (let i = 0; i < 4000 && !host.waiting; i++) { host.prepare(); events.push(...host.advance(30).events) }
    expect(host.waiting).not.toBe('')
    const held = structuredClone(host.state)
    expect(held.ops!.stage).toBe('airborne')
    // 40초 분량의 틱을 요청한다.
    for (let i = 0; i < 80; i++) { host.prepare(); events.push(...host.advance(30).events); if (i % 20 === 0) await idle() }
    expect(host.state).toEqual(held)
    expect(ground.failures).toBeGreaterThan(0)

    cut = false
    ground.retry()
    events.push(...await fly(host, 40 * 3600))
    expect(names(events)).toEqual(['arrived'])
    expect(host.state).toEqual(whole.state)
  }, 120_000)

  test('지상 이동 중에 끊겨도 그 자리에서 멈췄다가 이어 간다', async () => {
    const landed = createHost(config, structuredClone(approach), null, tiles())
    await fly(landed, 40 * 3600, s => s.ops!.stage === 'landed' && !!s.ops!.taxi)
    let cut = true
    const ground = tiles(() => cut), host = createHost(config, structuredClone(landed.state), null, ground)
    host.prepare()
    host.advance(600)
    expect(host.state).toEqual(landed.state)
    await idle()
    cut = false
    ground.retry()
    expect(names(await fly(host, 40 * 3600))).toEqual(['arrived'])
  }, 120_000)
})

describe('이어서 비행', () => {
  test('접근 중에 저장한 상태에서 새로 시작해도 관제를 다시 세우고 한 번 도착한다', async () => {
    const saved = JSON.parse(JSON.stringify(approach)) as SimState
    const host = createHost(config, saved, null, tiles())
    host.prepare()
    await fly(host, 5)
    // 이전 세션의 활주로 예약은 버리고 새로 요청해 다시 받는다.
    expect(host.state.ops!.reservations.every(r => r.enqueueTick >= approach.tick)).toBe(true)
    expect(names(await fly(host, 40 * 3600))).toEqual(['arrived'])
    expect(names(host.advance(600).events)).toEqual([])
  }, 120_000)
  test('지상 이동 중에 저장해도 서 있던 길에서 이어 도착한다', async () => {
    const first = createHost(config, structuredClone(approach), null, tiles())
    await fly(first, 40 * 3600, s => s.ops!.stage === 'landed' && (s.ops!.taxi?.doneM ?? 0) > 700)
    const host = createHost(config, structuredClone(first.state), null, tiles())
    await fly(host, 20)
    expect(host.state.ops!.taxi!.limitM).toBeGreaterThan(host.state.ops!.taxi!.doneM)
    expect(names(await fly(host, 40 * 3600))).toEqual(['arrived'])
  }, 120_000)
})

test('WEATHER-03 비행 중에 받은 날씨도 입력 기록에 남아 다시 계산하면 같은 상태가 된다', async () => {
  const host = createHost(config, structuredClone(approach), null, tiles()), inputs: Applied[] = []
  const rain = { from: fixedWeather('rain', 3, NOON_KST), to: fixedWeather('rain', 4, NOON_KST) }
  let sent = false
  for (const end = approach.tick + 60 * 60; host.state.tick < end;) {
    host.prepare()
    if (!sent && host.state.tick > approach.tick + 600) {
      sent = true
      host.push({ sessionId: 'route', seq: host.state.acknowledgedSeq + 1, tick: host.state.tick, pitch: 0, roll: 0, yaw: 0, throttle01: host.state.throttle01, brake01: 0, flap01: host.state.flapTarget, gearDown: true, trim: host.state.trim, edges: [`weather:${JSON.stringify(rain)}`] })
    }
    const at = host.state.tick
    inputs.push(...host.advance(30).applied)
    if (host.state.tick === at) await idle()
  }
  expect(host.state.weather!.now.to.precipitation).toBe('rain')
  expect(host.state.ops!.messages.at(-1)).toMatchObject({ id: 'weather', text: expect.stringContaining('03:00 UTC') })
  // 이어받을 때의 관제 복구도 기록의 첫 입력에 들어 있다.
  const again = createHost(config, structuredClone(approach), { inputs, endTick: host.state.tick }, tiles())
  await fly(again, 60 * 60)
  expect(again.state).toEqual(host.state)
}, 60_000)

test('원점을 옮기는 틱에도 위치, 높이, 속력, 방향이 이어진다', async () => {
  const world = worldOf(config), see = (s: SimState) => toFrame(s, 'route', world.env(s), HANI12)
  const host = createHost(config, structuredClone(cruise), null, tiles())
  for (let i = 0; i < 2000; i++) {
    const s = host.state, before = see(s)
    host.prepare()
    host.advance(1)
    if (host.state.tick === s.tick) { await idle(); continue }
    if (host.state.originM!.every((v, k) => v === s.originM![k])) continue
    const after = see(host.state), [a, b] = [s, host.state].map(x => frameAt(x.originM!).toEcef(x.posM))
    // 한 틱 동안 나아간 거리만큼만 떨어져 있다.
    expect(Math.hypot(...a.map((v, k) => v - b[k]))).toBeCloseTo(before.groundSpeedMps / 60, 1)
    expect(Math.abs(after.altitudeM - before.altitudeM)).toBeLessThan(0.2)
    expect(Math.abs(after.groundSpeedMps - before.groundSpeedMps)).toBeLessThan(0.05)
    // 10km 옆의 북쪽은 0.1도까지 다르다.
    expect(Math.abs(after.headingRad - before.headingRad)).toBeLessThan(0.003)
    expect(Math.hypot(...host.state.posM.slice(0, 2))).toBeLessThan(1)
    return
  }
  throw new Error('원점을 옮기지 않았습니다.')
}, 60_000)

test('출발을 허용하는 가장 센 바람에서도 입문 보조가 착륙한다', async () => {
  for (const fromDeg of [45, 135, 225, 315]) for (const rng of [11, 22]) {
    const w = { ...fixedWeather('clear', 7, NOON_KST), windEnuMps: windFrom(MAX_WIND_MPS, fromDeg), gustMps: MAX_GUST_MPS }
    const host = createHost(config, { ...structuredClone(approach), rng, weather: startWeather({ from: w, to: w }) }, null, tiles())
    const events = await fly(host, 40 * 3600, s => s.ops!.stage === 'landed' && Math.hypot(...s.velMps) < 15)
    expect(events.filter(e => e.type === 'failed'), `${fromDeg}도`).toEqual([])
    expect(host.state.ops!.stage).toBe('landed')
  }
}, 60_000)

test('공항에서 멀어지면 주변 항공기의 예약이 남지 않는다', async () => {
  const runway = { sessionId: 'route', requestId: 'x', aircraftId: 'jeju-1', resourceId: 'jeju/runway', enqueueTick: 0, state: 'occupied' as const, expiryTick: Infinity }
  const host = createHost(config, structuredClone(cruise), null, tiles())
  await fly(host, 60)
  // 이어받으면서 예약을 비우므로 그 뒤에 넣는다.
  ;(host.state.ops!.reservations as object[]).push(runway)
  await fly(host, 60)
  expect(host.state.ops!.reservations).toEqual([])
})

test('준비된 지형 구역을 벗어나면 이유를 알리고 비행을 끝낸다', async () => {
  const ground = tiles(), east = ground.index.bounds[2] - 0.01
  const s: SimState = { ...structuredClone(cruise), originM: frameAt(ecef(east, 36, 0)).originM, posM: [0, 0, 2400], velMps: [120, 0, 0], qBodyToLocal: fromAttitude(Math.PI / 2, 0, 0) }
  const events = await fly(createHost(config, s, null, ground), 1200)
  expect(events.map(e => e.type === 'failed' ? e.reason : e.type)).toEqual(['준비된 지형 구역을 벗어났습니다.'])
})
