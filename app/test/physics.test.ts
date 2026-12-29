import { describe, expect, test } from 'vitest'
import { HANI12, type AircraftSpec } from '../src/aircraft/hani12'
import type { Controls } from '../src/domain/types'
import { aeroForces, coefficients } from '../src/sim/aero'
import { frictionImpulse, normalForce } from '../src/sim/contact'
import { attitude, dot, fromAttitude, length, rotate, sub, unrotate } from '../src/sim/math'
import { createFlight, type Environment, type SimState, type Start } from '../src/sim/state'
import { step } from '../src/sim/step'
import { TEST_FIELD, testFieldEnvironment } from '../src/world/testField'

const DT = 1 / 60
const DEG = Math.PI / 180
const calm = testFieldEnvironment({ windEnuMps: [0, 0, 0], gustMps: 0 })
const runway = (patch: Partial<Start> = {}): Start => ({ place: 'runway', assist: 'manual', payloadKg: 850, fuelKg: 400, seed: 1, ...patch })
const air = (patch: Partial<Start> = {}): Start => ({ ...runway(), place: 'air', altitudeM: 600, speedMps: 75, ...patch })

type Script = (tick: number, state: SimState) => Partial<Controls>
function run(start: Start, seconds: number, script: Script = () => ({}), env: Environment = calm, spec: AircraftSpec = HANI12) {
  const flight = createFlight(spec, start, env)
  let { state } = flight
  const events = []
  for (let i = 0; i < seconds * 60; i++) {
    const out = step(state, { ...flight.controls, seq: i + 1, tick: i + 1, ...script(i, state) }, env, spec, DT)
    state = out.next
    events.push(...out.events)
  }
  return { state, events, start: flight.state }
}
const height = (s: SimState) => s.posM[2]

describe('계산 검산', () => {
  test('명세의 예시: 동압 1,500Pa, 양력 18,000N, 항력 1,200N', () => {
    expect(aeroForces(1.2, 50, 20, 0.6, 0.04)).toEqual({ q: 1500, lift: 18_000, drag: 1200 })
  })
  test('속력이 두 배면 힘은 네 배다', () => {
    const [a, b] = [aeroForces(1.2, 40, 20, 0.6, 0.04), aeroForces(1.2, 80, 20, 0.6, 0.04)]
    expect(b.lift / a.lift).toBeCloseTo(4, 12)
    expect(b.drag / a.drag).toBeCloseTo(4, 12)
  })
  test('기준 자세: 북향 수평에서 전방은 북, 우측은 동, 하방은 아래', () => {
    const q = fromAttitude(0, 0, 0)
    for (const [body, local] of [[[1, 0, 0], [0, 1, 0]], [[0, 1, 0], [1, 0, 0]], [[0, 0, 1], [0, 0, -1]]] as const) {
      expect(length(sub(rotate(q, body), local))).toBeLessThan(1e-12)
    }
  })
  test('자세각은 변환 후에도 같다', () => {
    const a = attitude(fromAttitude(1.2, -0.3, 0.5))
    expect([a.headingRad, a.pitchRad, a.rollRad].map(v => +v.toFixed(9))).toEqual([1.2, -0.3, 0.5])
  })
  test('바람과 지면속도가 같으면 공기력이 없다', () => {
    const wind = testFieldEnvironment({ windEnuMps: [0, 75, 0], gustMps: 0 })
    const { state } = createFlight(HANI12, air(), wind)
    const free = { ...state, velMps: [0, 75, 0] as const, thrust01: 0 }
    const { next } = step(free, { ...createFlight(HANI12, air(), wind).controls, throttle01: 0 }, wind, HANI12, DT)
    expect(next.velMps[0]).toBeCloseTo(0, 9)
    expect(next.velMps[1]).toBeCloseTo(75, 9)
    expect(next.velMps[2]).toBeCloseTo(-9.80665 * DT, 6)
  })
  test('질량이 두 배면 추력 가속도는 절반이고 중력은 같다', () => {
    const accel = (dryMassKg: number) => {
      const spec = { ...HANI12, dryMassKg, maxMassKg: 99_999, fuelCapacityKg: 600 }
      const { state, controls } = createFlight(HANI12, air({ payloadKg: 0, fuelKg: 0.001 }), calm)
      const rest = { ...state, velMps: [0, 0, 0] as const, qBodyToLocal: fromAttitude(0, 0, 0), thrust01: 1, fuelKg: 0.001 }
      return step(rest, { ...controls, throttle01: 1 }, calm, spec, DT).next.velMps.map(v => v / DT)
    }
    const [one, two] = [accel(3000), accel(6000)]
    expect(one[1] / two[1]).toBeCloseTo(2, 4)
    expect(one[1]).toBeGreaterThan(1)
    expect(one[2]).toBeCloseTo(two[2], 9)
  })
})

/** 공기력이 없는 상태에서 회전만 시킨다. 외력이 없으므로 각속도는 축 사이의 상호작용으로만 바뀐다. */
test('각가속도에 회전축 사이의 상호작용이 들어간다', () => {
  const wind = testFieldEnvironment({ windEnuMps: [0, 75, 0], gustMps: 0 })
  const { state, controls } = createFlight(HANI12, air(), wind)
  const spun = { ...state, velMps: [0, 75, 0] as const, omegaRadps: [0.4, 0.2, 0.3] as const }
  const { next } = step(spun, controls, wind, HANI12, DT)
  const [Ix, Iy, Iz] = HANI12.inertiaBodyKgM2
  const expected = [(Iy - Iz) / Ix * 0.2 * 0.3, (Iz - Ix) / Iy * 0.4 * 0.3, (Ix - Iy) / Iz * 0.4 * 0.2]
  next.omegaRadps.forEach((w, i) => expect((w - spun.omegaRadps[i]) / DT).toBeCloseTo(expected[i], 9))
  expect(Math.abs(expected[0])).toBeGreaterThan(0.01)
})

describe('실속', () => {
  test('양력은 최고점을 지나 줄고 항력은 계속 늘며, 플랩은 양력과 항력을 함께 키운다', () => {
    const at = (deg: number, flap = 0) => coefficients(HANI12, deg * DEG, flap, 0)
    expect(at(20).cl).toBeLessThan(at(15).cl)
    expect(at(20).cd).toBeGreaterThan(at(15).cd)
    expect(at(5, 1).cl).toBeGreaterThan(at(5).cl)
    expect(at(5, 1).cd).toBeGreaterThan(at(5).cd)
    expect(coefficients(HANI12, 0, 0, 1).cd).toBeGreaterThan(at(0).cd)
    expect(at(179)).toEqual(at(120))
  })
  test('경고는 진입과 해제 기준이 달라 깜박이지 않는다', () => {
    const { state } = run(air({ speedMps: 55 }), 40, () => ({ throttle01: 0, pitch: 1 }))
    expect(state.stall).toBe(true)
    let changes = 0
    let last = false
    run(air({ speedMps: 55 }), 40, (_, s) => { if (s.stall !== last) { changes++; last = s.stall } return { throttle01: 0, pitch: 0.6 } })
    expect(changes).toBeGreaterThan(0)
    expect(changes).toBeLessThan(20)
    // 두 기준 사이의 받음각에서는 직전 경고 상태를 유지한다.
    const { state: base, controls } = createFlight(HANI12, air(), calm)
    const between = (HANI12.stallRad.warn + HANI12.stallRad.clear) / 2
    const slow = { ...base, qBodyToLocal: fromAttitude(0, between, 0), velMps: [0, 60, 0] as const }
    for (const stall of [true, false]) expect(step({ ...slow, stall }, controls, calm, HANI12, DT).next.stall).toBe(stall)
  })
})

/** 비행 도중의 상태를 바꿔 이어 간다. */
function from(patch: Partial<SimState>, seconds: number, start = air(), script: Script = () => ({})) {
  const flight = createFlight(HANI12, start, calm)
  let state: SimState = { ...flight.state, ...patch }
  for (let i = 0; i < seconds * 60; i++) state = step(state, { ...flight.controls, ...script(i, state) }, calm, HANI12, DT).next
  return state
}

test('오른쪽 방향타는 기수를 오른쪽으로 돌리고 꼬리를 왼쪽으로 민다', () => {
  const [before, after] = [0, 1].map(yaw => from({}, DT, air(), () => ({ yaw })))
  expect(after.omegaRadps[2]).toBeGreaterThan(before.omegaRadps[2])
  expect(after.omegaRadps[0]).toBeLessThan(before.omegaRadps[0])
  expect(after.velMps[0]).toBeLessThan(before.velMps[0])
})

test('꼬리부터 떨어지면 기수가 진행 방향으로 돌아와 다시 조종할 수 있다', () => {
  const s = from({ posM: [0, 0, 1500], qBodyToLocal: fromAttitude(0, 85 * DEG, 0), velMps: [0, 0, -15] }, 12, air(), () => ({ throttle01: 0 }))
  expect(s.airMps[0]).toBeGreaterThan(30)
  expect(Math.abs(attitude(s.qBodyToLocal).pitchRad)).toBeLessThan(80 * DEG)
})

describe('비행 안정성', () => {
  test('무풍, 무입력으로 60초 비행해도 자세가 발산하지 않는다', () => {
    const { state, events } = run(air(), 60)
    const a = attitude(state.qBodyToLocal)
    expect(events.filter(e => e.type !== 'goal')).toEqual([])
    expect(Math.abs(a.rollRad)).toBeLessThan(2 * DEG)
    expect(Math.abs(a.pitchRad)).toBeLessThan(10 * DEG)
    expect(Math.abs(height(state) - 600)).toBeLessThan(80)
  })
  test('좌우 입력을 뒤집으면 회전과 위치가 대칭으로 뒤집힌다', () => {
    const right = run(air(), 6, i => ({ roll: i < 60 ? 0.6 : 0, yaw: i < 30 ? 0.4 : 0 })).state
    const left = run(air(), 6, i => ({ roll: i < 60 ? -0.6 : 0, yaw: i < 30 ? -0.4 : 0 })).state
    const [r, l] = [attitude(right.qBodyToLocal), attitude(left.qBodyToLocal)]
    expect(r.rollRad).toBeGreaterThan(10 * DEG)
    expect(right.posM[0]).toBeGreaterThan(5)
    expect(l.rollRad).toBeCloseTo(-r.rollRad, 9)
    expect(left.posM[0]).toBeCloseTo(-right.posM[0], 6)
    expect(left.posM[1]).toBeCloseTo(right.posM[1], 6)
  })
  test('기수 올림 입력은 기수를 올리고 정규화 오차는 0.00001 이하다', () => {
    const { state } = run(air(), 60, i => ({ pitch: i < 60 ? 0.3 : 0, roll: Math.sin(i / 50) * 0.5 }))
    expect(Math.abs(Math.hypot(...state.qBodyToLocal) - 1)).toBeLessThanOrEqual(1e-5)
    expect(attitude(run(air(), 1, () => ({ pitch: 0.4 })).state.qBodyToLocal).pitchRad)
      .toBeGreaterThan(attitude(run(air(), 1).state.qBodyToLocal).pitchRad + DEG)
  })
})

describe('지상', () => {
  test.each([['무풍', [0, 0, 0]], ['옆바람 8m/s', [8, 0, 0]]] as const)('%s에서 60초 동안 0.2m도 움직이지 않는다', (_name, windEnuMps) => {
    const { state, start } = run(runway(), 60, () => ({}), testFieldEnvironment({ windEnuMps, gustMps: 0 }))
    expect(length(sub(state.posM, start.posM))).toBeLessThan(0.2)
    expect(length(state.velMps)).toBeLessThan(0.01)
  })
  test('반력은 기체를 지면으로 끌어당기지 않는다', () => {
    expect(normalForce({ stiffnessNpm: 1000, dampingNspm: 500 }, 0.1, -10)).toBe(0)
    expect(normalForce({ stiffnessNpm: 1000, dampingNspm: 500 }, -0.1, 0)).toBe(0)
    expect(normalForce({ stiffnessNpm: 1000, dampingNspm: 500 }, 0.1, 0.1)).toBeCloseTo(150)
  })
  test('마찰은 마찰계수와 반력의 곱을 넘지 않고 미끄러짐을 멈추는 데까지만 쓴다', () => {
    expect(frictionImpulse(100, 1000, 50)).toBe(-50)
    expect(frictionImpulse(0.01, 1000, 50)).toBeCloseTo(-10)
  })
  test('제동하면 멈추고 뒤로 가지 않는다', () => {
    const { state } = run(runway(), 45, i => i < 900 ? { throttle01: 0.7 } : { throttle01: 0, brake01: 1 })
    expect(state.posM[1] - TEST_FIELD.start[1]).toBeGreaterThan(50)
    expect(Math.abs(state.velMps[1])).toBeLessThan(0.01)
    // 멈출 때 완충 장치가 펴지며 무게중심은 조금 흔들리므로, 땅에 닿은 바퀴의 위치로 후진을 판정한다.
    const wheel = (s: SimState) => s.posM[1] + rotate(s.qBodyToLocal, HANI12.gearContacts[1].positionM)[1]
    let furthest = 0
    const end = run(runway(), 45, (i, s) => { furthest = Math.max(furthest, wheel(s)); return i < 900 ? { throttle01: 0.7 } : { brake01: 1 } }).state
    expect(furthest - wheel(end)).toBeLessThan(0.01)
  })
  test('직접 조종으로 이륙한다', () => {
    const { state, events } = run(runway(), 45, (_, s) => ({ throttle01: 1, flap01: 0.5, pitch: s.velMps[1] > 42 && attitude(s.qBodyToLocal).pitchRad < 8 * DEG ? 0.5 : 0 }))
    expect(events).toEqual([])
    expect(height(state)).toBeGreaterThan(50)
  })
  test('짧은 재접촉은 2초 안에서 한 착륙으로 묶고 가장 큰 충격을 남긴다', () => {
    const flight = createFlight(HANI12, air({ altitudeM: 4, speedMps: 45, gearDown: true, assist: 'stable' }), calm)
    let { state } = flight
    const go = (ticks: number) => {
      for (let i = 0; i < ticks; i++) state = step(state, { ...flight.controls, throttle01: 0, pitch: state.onGround ? 0 : -0.2, brake01: 1 }, calm, HANI12, DT).next
    }
    const hop = (upMps: number) => { state = { ...state, velMps: [state.velMps[0], state.velMps[1], upMps] } }
    while (!state.onGround) go(1)
    const first = state.landings[0].peakMps
    expect(first).toBeGreaterThan(0.3)
    go(600)
    hop(5)
    go(20)
    expect(state.onGround).toBe(false)
    go(200)
    expect(state.landings).toHaveLength(1)
    expect(state.landings[0].peakMps).toBeGreaterThan(4)
    hop(12)
    go(400)
    expect(state.landings).toHaveLength(2)
  })
  test('착륙 장치를 접고 접지하면 비행이 끝난다', () => {
    const { events } = run(air({ altitudeM: 10, speedMps: 50, assist: 'stable' }), 30, () => ({ throttle01: 0, gearDown: false }))
    expect(events.filter(e => e.type === 'failed')).toHaveLength(1)
  })
})

describe('장치와 연료', () => {
  test('지상에서는 착륙 장치를 접지 않고 이유를 알린다', () => {
    const { state } = run(runway(), 3, () => ({ gearDown: false }))
    expect(state.gear01).toBe(1)
    expect(state.rejection).toMatchObject({ control: 'GEAR', reason: expect.stringContaining('지상') })
  })
  test('공중에서는 시간을 두고 접히며, 플랩은 마지막 요청만 따른다', () => {
    const mid = run(air({ gearDown: true }), 1, () => ({ gearDown: false })).state
    expect(mid.gear01).toBeGreaterThan(0)
    expect(mid.gear01).toBeLessThan(1)
    expect(run(air({ gearDown: true }), 10, () => ({ gearDown: false })).state.gear01).toBe(0)
    expect(run(air(), 10, i => ({ flap01: i < 30 ? 1 : 0.5 })).state.flap01).toBe(0.5)
  })
  test('추력은 출력 명령을 늦게 따라간다', () => {
    const s = run(air(), 0.5, () => ({ throttle01: 1 })).state
    expect(s.throttle01).toBe(1)
    expect(s.thrust01).toBeLessThan(0.9)
    expect(run(air(), 10, () => ({ throttle01: 1 })).state.thrust01).toBeCloseTo(1, 2)
  })
  test('연료는 출력만큼 줄고 0 아래로 내려가지 않으며, 떨어지면 비행이 끝난다', () => {
    const [idle, full] = [0, 1].map(throttle01 => run(air(), 30, () => ({ throttle01 })).state.fuelKg)
    expect(full).toBeLessThan(idle)
    const { state, events } = run(air({ fuelKg: 0.5 }), 60, () => ({ throttle01: 1 }))
    expect(state.fuelKg).toBe(0)
    expect(events.filter(e => e.type === 'failed')).toHaveLength(1)
  })
  test('한도를 넘는 적재와 음수 연료를 거부한다', () => {
    expect(() => createFlight(HANI12, runway({ payloadKg: HANI12.payloadLimitKg + 1 }), calm)).toThrow(/적재/)
    expect(() => createFlight(HANI12, runway({ fuelKg: -1 }), calm)).toThrow(/연료/)
    expect(() => createFlight(HANI12, runway({ fuelKg: HANI12.fuelCapacityKg + 1 }), calm)).toThrow(/연료/)
    expect(() => createFlight({ ...HANI12, maxMassKg: 4000 }, runway(), calm)).toThrow(/최대/)
  })
})

describe('자료 누락과 잘못된 값', () => {
  test('지면 자료가 없으면 틱을 멈추고, 복구되면 끊기지 않은 비행과 결과가 같다', () => {
    const script: Script = i => ({ throttle01: 0.6, yaw: Math.sin(i / 40) * 0.2 })
    const whole = run(runway(), 10, script).state
    const flight = createFlight(HANI12, runway(), calm)
    let { state } = flight
    for (let i = 0; i < 600;) {
      const input = { ...flight.controls, seq: i + 1, tick: i + 1, ...script(i, state) }
      if (i === 200) {
        const blocked = step(state, input, { ...calm, surface: () => null }, HANI12, DT)
        expect(blocked.next).toBe(state)
        expect(blocked.events).toMatchObject([{ type: 'groundMissing' }])
      }
      state = step(state, input, calm, HANI12, DT).next
      i++
    }
    expect(state).toEqual(whole)
  })
  test('높이 떠 있을 때는 지면 자료가 없어도 비행을 막지 않는다', () => {
    const { state, events } = run(air({ altitudeM: 600 }), 2, () => ({}), { ...calm, surface: () => null })
    expect(state.tick).toBe(120)
    expect(events).toEqual([])
  })
  test('유효하지 않은 수가 나오면 직전 정상 틱을 유지한다', () => {
    const { state, controls } = createFlight(HANI12, air(), calm)
    const bad = step(state, controls, { ...calm, windEnuMps: [NaN, 0, 0] }, HANI12, DT)
    expect(bad.next).toBe(state)
    expect(bad.events).toMatchObject([{ type: 'failed' }])
  })
})

describe('조종 보조', () => {
  const bank = (s: SimState) => attitude(s.qBodyToLocal).rollRad
  test('자세 안정은 입력을 놓으면 기울기를 되돌리되 원래 방향을 추적하지 않는다', () => {
    const { state } = run(air({ assist: 'stable' }), 16, i => ({ roll: i < 480 ? 0.8 : 0 }))
    expect(Math.abs(bank(state))).toBeLessThan(1.5 * DEG)
    expect(Math.abs(attitude(state.qBodyToLocal).headingRad)).toBeGreaterThan(20 * DEG)
  })
  test('방향과 고도 유지가 선택값에 수렴한다', () => {
    const { state } = run(air({ assist: 'stable' }), 90, i => ({ edges: i === 5 ? ['hdg:60', 'alt:700', 'hold:hdg', 'hold:alt'] : [], throttle01: 0.6 }))
    expect(attitude(state.qBodyToLocal).headingRad / DEG).toBeCloseTo(60, 0)
    expect(Math.abs(height(state) - 700)).toBeLessThan(5)
  })
  test('조종간을 움직이면 관련 유지 모드만 풀리고 다시 켜지지 않는다', () => {
    const { state } = run(air({ assist: 'stable' }), 10, i => ({ edges: i === 5 ? ['hold:hdg', 'hold:alt'] : [], roll: i > 120 && i < 180 ? 0.6 : 0 }))
    expect(state.assist).toMatchObject({ hdgOn: false, altOn: true })
  })
  test.each([
    ['자세 안정, 출력 40%', 0.4, []], ['자세 안정, 최대 출력', 1, []], ['고도 유지, 출력 부족', 0.1, ['alt:1500', 'hold:alt']],
  ] as const)('%s: 실속해도 기수를 낮춰 회복하고 갇히지 않는다', (_name, throttle01, edges) => {
    let stalled = 0
    const { state, events } = run(air({ assist: 'stable', altitudeM: 1500 }), 120, (i, s) => {
      stalled = s.stall ? stalled + 1 : 0
      expect(stalled).toBeLessThan(10 * 60)
      return { throttle01, pitch: !edges.length && i < 180 ? 1 : 0, edges: i === 5 ? [...edges] : [] }
    })
    expect(events.filter(e => e.type === 'failed')).toEqual([])
    expect(height(state)).toBeGreaterThan(300)
  })
  test('착륙해 빠르게 구르는 동안 옆바람과 돌풍에 날개가 들리면 에일러론으로 눕힌다', () => {
    for (const windEast of [12, -12]) for (const seed of [1, 2, 3, 4, 5, 6]) {
      const env = testFieldEnvironment({ windEnuMps: [windEast, 0, 0], gustMps: 2 })
      const flight = createFlight(HANI12, runway({ assist: 'auto', seed, fuelKg: 150 }), env)
      let state: SimState = { ...flight.state, velMps: [0, 45, 0], flap01: 1, flapTarget: 1, assist: { ...flight.state.assist, phase: 'rollout' } }, worst = 0
      for (let i = 0; i < 12 * 60; i++) {
        const { next, events } = step(state, { ...flight.controls, seq: i + 1, tick: i + 1 }, env, HANI12, DT)
        expect(events.filter(e => e.type === 'failed'), `바람 ${windEast}, 난수 ${seed}`).toEqual([])
        state = next
        worst = Math.max(worst, Math.abs(attitude(state.qBodyToLocal).rollRad) / DEG)
      }
      expect(worst, `바람 ${windEast}, 난수 ${seed}`).toBeLessThan(8)
    }
  })
  test('실속한 기체를 입문 보조에 맡기면 회복해 목표로 향한다', () => {
    const stalling = run(air({ altitudeM: 1500 }), 20, () => ({ throttle01: 0.3, pitch: 1 })).state
    expect(stalling.stall).toBe(true)
    const state = from(stalling, 60, air(), i => ({ edges: i === 0 ? ['assist:auto'] : [] }))
    expect(state.ended).toBe(false)
    expect(state.stall).toBe(false)
    expect(height(state)).toBeGreaterThan(100)
  })
  test.each([[1130, 0], [-1130, 0], [900, -300], [1500, 200], [-1200, 300]])('입문: 목표가 선회원 안쪽(오른쪽 %d m, 앞 %d m)에 있어도 맴돌지 않고 도달한다', (east, north) => {
    const env = { ...calm, goals: [{ id: 'near', centerM: [east, north, 240] as const, radiusM: 600 }] }
    const { events } = run(air({ assist: 'auto', altitudeM: 240, speedMps: 72 }), 240, () => ({}), env)
    expect(events[0]).toMatchObject({ type: 'goal', goalId: 'near' })
  })
  test('보조가 맡은 트림은 순간 조작을 따라가지 않아 인수할 때 큰 값이 남지 않는다', () => {
    expect(run(runway({ assist: 'stable' }), 5, () => ({ throttle01: 1, pitch: 1 })).state.trim).toBe(0)
    const { state } = run(air({ assist: 'stable' }), 0.5, () => ({ pitch: 1 }))
    const { trim } = createFlight(HANI12, air(), calm).state
    expect(state.surfaces.elevator - trim).toBeGreaterThan(4 * Math.abs(state.trim - trim))
  })
  test('수동 인수는 0.3초에 걸쳐 전환하고 유지 모드와 누적 오차를 지운다', () => {
    const flight = createFlight(HANI12, air({ assist: 'stable' }), calm)
    let { state } = flight
    const go = (patch: Partial<Controls>) => { state = step(state, { ...flight.controls, ...patch }, calm, HANI12, DT).next }
    go({ edges: ['hold:alt'] })
    for (let i = 0; i < 120; i++) go({ roll: 1 })
    const before = state.surfaces
    const pose = state.posM
    go({ edges: ['assist:manual'], roll: -1 })
    expect(length(sub(state.posM, pose))).toBeLessThan(2)
    expect(Math.abs(state.surfaces.aileron - before.aileron)).toBeLessThan(0.15)
    expect(state.assist).toMatchObject({ mode: 'manual', altOn: false, pitchInt: 0, climbInt: 0 })
    for (let i = 0; i < 18; i++) go({ roll: -1 })
    expect(state.assist.blend).toBeNull()
    // 전환이 끝나면 조종면은 손만 따라간다. 끝까지 밀어도 속도에 맞춘 크기까지만 움직인다.
    for (let i = 0; i < 120; i++) go({ roll: -1 })
    const full = state.surfaces.aileron
    expect(full).toBeLessThan(-0.25)
    expect(full).toBeGreaterThan(-0.6)
    for (let i = 0; i < 120; i++) go({ roll: 0 })
    expect(Math.abs(state.surfaces.aileron)).toBeLessThan(0.01)
  })
  test.each([
    ['무풍', [0, 0, 0], 0, 850], ['옆바람 5m/s와 돌풍', [5, 0, 0], 2, 850], ['옆바람과 돌풍, 빈 좌석', [-5, 0, 0], 2, 0],
  ] as const)('입문: %s에서 이륙해 장주를 돌고 활주로에 착륙해 멈춘다', (_name, windEnuMps, gustMps, payloadKg) => {
    const env = testFieldEnvironment({ windEnuMps, gustMps })
    let swing = 0
    const { state, events } = run(runway({ assist: 'auto', payloadKg }), 480, (_, s) => {
      if (s.onGround) swing = Math.max(swing, Math.abs(attitude(s.qBodyToLocal).headingRad))
      return {}
    }, env)
    expect(events.map(e => e.type === 'goal' ? e.goalId : e)).toEqual(TEST_FIELD.goals.map(g => g.id))
    expect(length(state.velMps)).toBeLessThan(0.05)
    expect(Math.abs(state.posM[0])).toBeLessThan(TEST_FIELD.runway.widthM / 2)
    expect(state.posM[1]).toBeGreaterThan(0)
    expect(state.posM[1]).toBeLessThan(TEST_FIELD.runway.lengthM)
    expect(state.landings).toHaveLength(1)
    expect(state.landings[0].peakMps).toBeLessThan(3)
    expect(swing).toBeLessThan(12 * DEG)
  })
})

test('입문: 착륙해 멈춘 뒤 다시 켜면 처음부터 장주를 돌아 다시 착륙한다', () => {
  const { state, events } = run(runway({ assist: 'auto' }), 960, i => ({ edges: i === 440 * 60 ? ['assist:auto'] : [] }))
  expect(events.filter(e => e.type === 'failed')).toEqual([])
  expect(state.landings).toHaveLength(2)
  expect(state.assist.phase).toBe('stopped')
  expect(Math.abs(state.posM[0])).toBeLessThan(TEST_FIELD.runway.widthM / 2)
})

test('목표는 한 틱에 지나친 경우에도 선분으로 판정한다', () => {
  const env = { ...calm, goals: [{ id: 'g', centerM: [0, 100.6, 600] as const, radiusM: 0.4 }] }
  const { events } = run(air(), 3, () => ({}), env)
  expect(events.filter(e => e.type === 'goal')).toHaveLength(1)
})

test('기체 좌표 변환은 서로 역이다', () => {
  const q = fromAttitude(0.7, 0.2, -0.4)
  const v = [3, -2, 5] as const
  expect(dot(sub(unrotate(q, rotate(q, v)), v), [1, 1, 1])).toBeCloseTo(0, 12)
})
