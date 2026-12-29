import { describe, expect, test } from 'vitest'
import { AIRCRAFT, specOf } from '../src/aircraft/specs'
import type { AircraftId, Controls } from '../src/domain/types'
import { attitude, length } from '../src/sim/math'
import { createFlight, type Environment, type SimState, type Start } from '../src/sim/state'
import { step } from '../src/sim/step'
import { TEST_FIELD, testFieldEnvironment } from '../src/world/testField'
import balance from '../../spec/balance.json'

const DT = 1 / 60, DEG = Math.PI / 180
const IDS = balance.aircraft.map(a => a.id) as AircraftId[]
const calm = testFieldEnvironment({ windEnuMps: [0, 0, 0], gustMps: 0 })
/** 같은 장주를 해발 m의 고지대에 옮긴다. */
const raise = (m: number, env: Environment = calm): Environment => ({
  ...env, surface: p => ({ ...env.surface(p)!, altitudeM: m }), mayTouch: (_p, a) => a < m + 30, runway: (p, use) => ({ ...env.runway(p, use), altitudeM: m }),
  goals: env.goals.map(g => ({ ...g, centerM: [g.centerM[0], g.centerM[1], g.centerM[2] + m] })),
})
const load = (id: AircraftId) => { const s = specOf(id); return { payloadKg: s.payloadLimitKg, fuelKg: Math.min(s.fuelCapacityKg, s.maxMassKg - s.dryMassKg - s.payloadLimitKg) } }

function run(id: AircraftId, start: Partial<Start>, seconds: number, script: (i: number, s: SimState) => Partial<Controls> = () => ({}), env = calm, until: (s: SimState) => boolean = () => false) {
  const spec = specOf(id), flight = createFlight(spec, { place: 'air', assist: 'stable', seed: 3, altitudeM: 900, speedMps: spec.autopilot.patternMps, ...load(id), ...start }, env)
  let { state } = flight
  const events = []
  for (let i = 0; i < seconds * 60 && !state.ended && !until(state); i++) {
    const out = step(state, { ...flight.controls, seq: i + 1, tick: i + 1, ...script(i, state) }, env, spec, DT)
    state = out.next
    events.push(...out.events)
  }
  return { state, events }
}

test('여섯 기종이 판매 목록과 같고, 최대 적재로도 한 시간 넘게 날 연료를 싣는다', () => {
  expect(Object.keys(AIRCRAFT)).toEqual(IDS)
  for (const id of IDS) {
    const s = specOf(id), { fuelKg } = load(id)
    expect(s.specId).toBe(id)
    expect(s.dataSource).toBe('synthetic')
    expect(fuelKg / (s.engine.fuelKgPerHour[1][1]), id).toBeGreaterThan(1)
  }
})

describe.each(IDS)('%s', id => {
  const spec = specOf(id)
  test('입문 보조가 최대 중량으로 이륙해 장주를 돌고 활주로에 선다', () => {
    const { state, events } = run(id, { place: 'runway', assist: 'auto' }, 900, undefined, calm, s => s.assist.phase === 'stopped')
    expect(events.filter(e => e.type === 'failed')).toEqual([])
    expect(state.assist.phase).toBe('stopped')
    expect(state.goalIndex).toBe(TEST_FIELD.goals.length)
    expect(Math.abs(state.posM[0])).toBeLessThan(12)
    expect(state.posM[1]).toBeGreaterThan(0)
    expect(state.posM[1]).toBeLessThan(TEST_FIELD.runway.lengthM)
    expect(state.landings.length).toBeLessThanOrEqual(2)
    expect(Math.max(...state.landings.map(l => l.peakMps))).toBeLessThan(2)
  })
  test('옆바람과 돌풍 속에서도 활주로 안에 내린다', () => {
    const { state, events } = run(id, { place: 'runway', assist: 'auto' }, 900, undefined, testFieldEnvironment({ windEnuMps: [5, -3, 0], gustMps: 1.2 }), s => s.assist.phase === 'stopped')
    expect(events.filter(e => e.type === 'failed')).toEqual([])
    expect(state.assist.phase).toBe('stopped')
    expect(Math.abs(state.posM[0])).toBeLessThan(18)
    expect(Math.max(...state.landings.map(l => l.peakMps))).toBeLessThan(4)
  })
  test('자세 안정에서 조종간을 놓으면 기울기가 멎고, 끝까지 밀면 회복할 수 있는 만큼만 기운다', () => {
    const { state } = run(id, {}, 20, i => ({ roll: i < 240 ? 1 : 0, throttle01: 0.6 }))
    expect(Math.abs(attitude(state.qBodyToLocal).rollRad)).toBeLessThan(3 * DEG)
    const held = run(id, {}, 8, () => ({ roll: 1, throttle01: 0.7 })).state
    expect(attitude(held.qBodyToLocal).rollRad / DEG).toBeGreaterThan(25)
    expect(attitude(held.qBodyToLocal).rollRad / DEG).toBeLessThan(65)
  })
  test('출력을 끄고 기수를 들면 실속하고, 놓고 출력을 넣으면 회복한다', () => {
    let stalled = false
    const { state } = run(id, { altitudeM: 3000 }, 120, (_i, s) => { stalled ||= s.stall; return stalled ? { throttle01: 1, pitch: 0 } : { throttle01: 0, pitch: 1 } })
    expect(stalled).toBe(true)
    expect(state.stall).toBe(false)
    expect(length(state.airMps)).toBeGreaterThan(spec.autopilot.approachMps)
    expect(state.posM[2]).toBeGreaterThan(1000)
  })
})

test('기종마다 구르는 빠르기와 접근 속도가 다르다', () => {
  const rollRate = (id: AircraftId) => run(id, { assist: 'manual' }, 1.2, () => ({ roll: 1 })).state.omegaRadps[0] / DEG
  const rates = Object.fromEntries(IDS.map(id => [id, rollRate(id)]))
  expect(rates.vectorF).toBeGreaterThan(rates.hani12 * 1.5)
  expect(rates.griffinC).toBeGreaterThan(rates.maru40)
  expect(rates.lumenS).toBeLessThan(rates.hani12)
  expect(rates.atlasB).toBeLessThan(rates.hani12)
  const approach = IDS.map(id => specOf(id).autopilot.approachMps)
  expect(new Set(approach).size).toBe(6)
})

describe('조종의 무게감', () => {
  /** 조종간을 갑자기 끝까지 움직여도 이 흐름을 지켜야 한다. 키보드는 늘 끝까지 누르기 때문이다. */
  function feel(id: AircraftId, start: Partial<Start>, seconds: number, script: (sec: number, s: SimState) => Partial<Controls>) {
    let qMax = 0, jerk = 0, gMin = 1, gMax = 1, last: SimState | null = null
    const { state } = run(id, start, seconds, (i, s) => {
      if (last) {
        const g = 1 + (s.velMps[2] - last.velMps[2]) / DT / 9.80665
        qMax = Math.max(qMax, Math.abs(s.omegaRadps[1]) / DEG)
        jerk = Math.max(jerk, Math.abs(s.omegaRadps[1] - last.omegaRadps[1]) / DT / DEG)
        gMin = Math.min(gMin, g)
        gMax = Math.max(gMax, g)
      }
      last = s
      return { throttle01: 0.6, ...script(i * DT, s) }
    })
    return { state, pitch: attitude(state.qBodyToLocal).pitchRad / DEG, qMax, jerk, gMin, gMax }
  }
  const HEAVY = ['hani12', 'maru40', 'atlasB'] as const
  describe.each(HEAVY)('%s', id => {
    test.each(['manual', 'stable'] as const)('%s: 톡 치면 기수가 살짝만 움직이고, 당기고 있어도 천천히 들린다', assist => {
      const still = feel(id, { assist }, 1.5, () => ({}))
      const tap = feel(id, { assist }, 1.5, t => ({ pitch: t < 0.2 ? 1 : 0 }))
      expect(tap.pitch - still.pitch).toBeGreaterThan(0.1)
      expect(tap.pitch - still.pitch).toBeLessThan(2)
      expect(tap.gMax).toBeLessThan(1.35)
      const hold = feel(id, { assist }, 5, t => ({ pitch: t < 2 ? 1 : 0 }))
      expect(hold.qMax).toBeGreaterThan(2)
      expect(hold.qMax).toBeLessThan(8)
      expect(hold.jerk).toBeLessThan(25)
      expect(hold.gMax).toBeLessThan(1.8)
      expect(hold.gMin).toBeGreaterThan(0.4)
    })
    test.each(['manual', 'stable'] as const)('%s: 이륙할 때 계속 당겨도 꼬리가 닿지 않고 천천히 떠오른다', assist => {
      let rotated = -1, onRunway = 0
      const { state, events } = run(id, { place: 'runway', assist }, 60, (i, s) => {
        if (rotated < 0 && length(s.airMps) > specOf(id).autopilot.rotateMps) rotated = i
        if (rotated >= 0 && s.onGround) onRunway = Math.max(onRunway, s.omegaRadps[1] / DEG)
        return { throttle01: 1, flap01: 0.5, brake01: 0, pitch: Number(rotated >= 0 && i < rotated + 4 * 60) }
      }, calm, s => s.posM[2] > 60)
      expect(events.filter(e => e.type === 'failed')).toEqual([])
      expect(state.posM[2]).toBeGreaterThan(60)
      expect(onRunway).toBeGreaterThan(2)
      expect(onRunway).toBeLessThan(6)
    })
    test('자세 안정: 바퀴가 뜨는 순간에도 기수가 꺾이지 않고 이어서 들린다', () => {
      let rotated = -1, slowest = Infinity, before = 0
      run(id, { place: 'runway' }, 40, (i, s) => {
        if (rotated < 0 && length(s.airMps) > specOf(id).autopilot.rotateMps) rotated = i
        // 뜬 뒤 1초 동안의 가장 느린 회전을 뜨기 직전과 견준다.
        if (rotated >= 0 && s.onGround) before = s.omegaRadps[1]
        if (rotated >= 0 && !s.onGround && s.tick - s.lastGroundTick < 60) slowest = Math.min(slowest, s.omegaRadps[1])
        return { throttle01: 1, flap01: 0.5, brake01: 0, pitch: Number(rotated >= 0) }
      }, calm, s => s.posM[2] > 30)
      expect(slowest).toBeGreaterThan(0.5 * before)
    })
    test('직접 조종으로 떠서 손을 놓아도 기수가 떨어지지 않고 계속 오른다', () => {
      let rotated = -1, lowest = Infinity
      const { state, events } = run(id, { place: 'runway', assist: 'manual' }, 45, (i, s) => {
        if (rotated < 0 && length(s.airMps) > specOf(id).autopilot.rotateMps) rotated = i
        const pull = rotated >= 0 && i < rotated + 2.5 * 60
        if (rotated >= 0 && !pull) lowest = Math.min(lowest, attitude(s.qBodyToLocal).pitchRad / DEG)
        return { throttle01: 1, flap01: 0.5, brake01: 0, pitch: Number(pull) }
      })
      expect(events.filter(e => e.type === 'failed')).toEqual([])
      expect(lowest).toBeGreaterThan(5)
      expect(state.posM[2]).toBeGreaterThan(60)
    })
    test('빠를 때 맞춘 트림 그대로 느려져도 조종간만으로 기수를 들어 수평을 넘길 수 있다', () => {
      const { approachMps, cruiseMps } = specOf(id).autopilot, fast = createFlight(specOf(id), { place: 'air', assist: 'manual', seed: 3, altitudeM: 900, speedMps: cruiseMps, ...load(id) }, calm).controls.trim
      const { state } = run(id, { assist: 'manual', speedMps: approachMps * 1.1 }, 2.5, () => ({ trim: fast, pitch: 1, throttle01: 0.8 }))
      expect(state.velMps[2]).toBeGreaterThan(0)
      const still = run(id, { assist: 'manual', speedMps: approachMps * 1.1 }, 2.5, () => ({ trim: fast, throttle01: 0.8 })).state
      expect(attitude(state.qBodyToLocal).pitchRad - attitude(still.qBodyToLocal).pitchRad).toBeGreaterThan(8 * DEG)
    })
    test('직접 조종에서 끝까지 기울여도 천천히 구르고, 방향타로 기수가 크게 돌아가지 않는다', () => {
      const roll = run(id, { assist: 'manual' }, 2, () => ({ roll: 1, throttle01: 0.6 })).state
      expect(roll.omegaRadps[0] / DEG).toBeGreaterThan(8)
      expect(roll.omegaRadps[0] / DEG).toBeLessThan(32)
      let slip = 0
      run(id, { assist: 'manual' }, 4, (_i, s) => { slip = Math.max(slip, Math.abs(Math.asin(s.airMps[1] / Math.max(1, length(s.airMps)))) / DEG); return { yaw: 1, throttle01: 0.6 } })
      expect(slip).toBeGreaterThan(3)
      expect(slip).toBeLessThan(20)
    })
  })
  test('빠르게 날 때도 같은 힘으로 당겨지고, 고기동 훈련기는 여전히 가장 날래다', () => {
    const pull = (id: AircraftId, speedMps = specOf(id).autopilot.patternMps) => feel(id, { assist: 'manual', speedMps }, 2, () => ({ pitch: 1 }))
    expect(pull('hani12', 120).gMax).toBeLessThan(1.8)
    expect(pull('hani12', 120).qMax).toBeLessThan(pull('hani12').qMax)
    expect(pull('atlasB').qMax).toBeLessThan(pull('hani12').qMax)
    for (const id of HEAVY) expect(pull('vectorF').qMax, id).toBeGreaterThan(2 * pull(id).qMax)
  })
})
test('루멘 S는 가장 완만하게 활공한다', () => {
  const glide = (id: AircraftId) => { const s = run(id, { fuelKg: 50, speedMps: specOf(id).autopilot.approachMps * 1.3 }, 60, () => ({ throttle01: 0 })).state; return s.velMps[1] / -s.velMps[2] }
  for (const id of IDS.filter(i => i !== 'lumenS')) expect(glide('lumenS'), id).toBeGreaterThan(glide(id) * 1.3)
})
test.each(['hani12', 'maru40'] as const)('%s는 해발 3,300m 활주로에서도 뜨고 내린다', id => {
  const { state, events } = run(id, { place: 'runway', assist: 'auto' }, 1200, undefined, raise(3300), s => s.assist.phase === 'stopped')
  expect(events.filter(e => e.type === 'failed')).toEqual([])
  expect(state.assist.phase).toBe('stopped')
  expect(state.posM[1]).toBeLessThan(TEST_FIELD.runway.lengthM)
  expect(Math.max(...state.landings.map(l => l.peakMps))).toBeLessThan(2)
})
