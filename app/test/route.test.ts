import { describe, expect, test } from 'vitest'
import { HANI12 } from '../src/aircraft/hani12'
import { toFrame } from '../src/sim/frame'
import { createHost, worldOf } from '../src/sim/host'
import { frameAt, geodetic } from '../src/world/GeoFrame'
import { depart, fly, routeConfig, tiles } from './route.helpers'

const spot = (s: { originM: readonly number[] | null; posM: readonly [number, number, number] }) => geodetic(frameAt(s.originM as never).toEcef(s.posM))

describe('실지형 출발', () => {
  test('지면 자료가 올 때까지 기다렸다가 주기장에 바퀴를 내려놓는다', async () => {
    const ground = tiles(), host = createHost(routeConfig('gimpo'), null, null, ground)
    const first = host.advance(10)
    expect(first.events.map(e => e.type)).toEqual(['groundMissing'])
    expect(host.state.tick).toBe(0)
    await fly(host, 60)
    expect(host.state.tick).toBeGreaterThan(0)
    const f = toFrame(host.state, 'route', worldOf(routeConfig('gimpo')).env(host.state), HANI12)
    expect(f.position.world).toBe('earth')
    expect(f.heightM).toBeLessThan(0.05)
    // 실제 김포 계류장의 높이(정표고)
    expect(f.altitudeM).toBeGreaterThan(8)
    expect(f.altitudeM).toBeLessThan(22)
    expect(f.chart.altitudeLabel).toContain('평균 해면')
    expect(host.state.ops!.stage).toBe('parked')
    // 준비 중에는 출력 명령을 받지 않는다.
    host.push({ sessionId: 'route', seq: 1, tick: host.state.tick, pitch: 0, roll: 0, yaw: 0, throttle01: 1, brake01: 0, flap01: 0, gearDown: true, trim: 0, edges: ['assist:manual'] })
    await fly(host, 300)
    expect(host.state.thrust01).toBeLessThan(0.01)
  })
})

describe.each([
  ['gimpo', 'clear', '32R', '25'], ['gimpo', 'rain', '14L', '07'], ['jeju', 'clear', '25', '32R'], ['jeju', 'rain', '07', '14L'],
] as const)('%s 출발, %s', (from, weather, departure, arrival) => {
  test(`활주로 ${departure}에서 떠나 목적지 ${arrival}에 내려 주기장에 도착한다`, async () => {
    const config = routeConfig(from, weather), host = createHost(config, null, null, tiles())
    const world = worldOf(config)
    expect([world.env(host.state).chart.now!.name, world.env(host.state).chart.last.name]).toEqual([`활주로 ${departure}`, `활주로 ${arrival}`])
    const { events } = await depart(host)
    let lowest = Infinity, highest = 0, farthest = 0
    const seen: string[] = []
    const rest = await fly(host, 100 * 3600, () => false, s => {
      const f = toFrame(s, 'route', world.env(s), HANI12)
      farthest = Math.max(farthest, Math.hypot(...s.posM))
      highest = Math.max(highest, f.altitudeM)
      if (seen.at(-1) !== s.ops!.stage) seen.push(s.ops!.stage)
      // 이륙하고 착륙하는 공항에서 떨어진 동안의 지형 여유
      if (s.ops!.stage === 'airborne' && s.assist.phase === 'route' && s.tick - s.lastGroundTick > 90 * 60) lowest = Math.min(lowest, f.heightM ?? Infinity)
    })
    const all = [...events, ...rest].filter(e => e.type !== 'groundMissing')
    expect(all.map(e => e.type === 'goal' ? e.goalId : e.type === 'failed' ? e.reason : e.type)).toEqual(['goal-1', 'goal-2', 'arrived'])
    expect(all.at(-1)).toMatchObject({ airportId: from === 'gimpo' ? 'jeju' : 'gimpo', quality: true })
    expect(seen).toEqual(['moving', 'airborne', 'landed', 'arrived'])
    expect(lowest).toBeGreaterThan(200)
    expect(highest).toBeLessThan(2700)
    expect(farthest).toBeLessThan(10_300)
    expect(host.state.landings.at(-1)!.peakMps).toBeLessThan(3)
    expect(host.state.fuelKg).toBeGreaterThan(80)
    console.log(from, weather, `${(host.state.tick / 3600).toFixed(1)}분, 연료 ${(450 - host.state.fuelKg).toFixed(0)}kg, 접지 ${host.state.landings.at(-1)!.peakMps.toFixed(2)}m/s, 최저 여유 ${lowest.toFixed(0)}m`, spot(host.state))
  }, 120_000)
})
