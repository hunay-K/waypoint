import { describe, expect, test } from 'vitest'
import { goalIdsFor } from '../src/domain/contracts'
import type { FlightEvent } from '../src/domain/types'
import { createHost, type Applied, type FlightConfig } from '../src/sim/host'
import type { SimState } from '../src/sim/state'
import { AURORA_WIND, COURSES, missionOf, rivalScore, type TrainingKind } from '../src/world/aurora'

const JOBS = [['survey', 'lumenS'], ['control', 'vectorF'], ['light', 'atlasB'], ['assist', 'griffinC']] as const
const config = (kind: TrainingKind, patch: Partial<FlightConfig> = {}): FlightConfig => ({
  sessionId: 's', aircraft: JOBS.find(j => j[0] === kind)![1], wind: AURORA_WIND,
  start: { place: 'runway', assist: 'auto', payloadKg: 0, fuelKg: 600, seed: 5 }, training: { kind, goalIds: goalIdsFor(kind) }, ...patch,
})
type Host = ReturnType<typeof createHost>
const inside = (s: SimState) => s.training!.inside
/** press가 참을 돌려줄 때마다 E를 새로 누른다. */
function fly(host: Host, seconds: number, press: (s: SimState) => boolean = () => false, until: (s: SimState) => boolean = () => false, axes = (_s: SimState) => ({ roll: 0 })) {
  const events: FlightEvent[] = []
  let seq = host.state.acknowledgedSeq
  const end = host.state.tick + seconds * 60
  while (host.state.tick < end && !host.done && !until(host.state)) {
    const s = host.state, edges = press(s) ? ['ops:respond'] : [], { roll } = axes(s)
    if (edges.length || roll) host.push({ sessionId: 's', seq: ++seq, tick: s.tick, pitch: 0, roll, yaw: 0, throttle01: s.throttle01, brake01: 0, flap01: s.flapTarget, gearDown: s.gearDown, trim: s.trim, edges })
    events.push(...host.advance(5).events)
  }
  return events
}
/** 구역에 들어선 뒤 한 번만 누른다. */
const answerer = () => { let last = -1; return (s: SimState) => { if (!inside(s) || last === s.goalIndex) return false; last = s.goalIndex; return true } }

describe.each(JOBS)('%s', (kind, aircraft) => {
  test('입문 보조와 응답만으로 목표를 순서대로 이루고 활주로에 돌아온다', () => {
    const host = createHost(config(kind)), events = fly(host, 1500, answerer())
    expect(events.filter(e => e.type === 'failed')).toEqual([])
    expect(events.filter(e => e.type === 'goal').map(e => e.goalId)).toEqual(goalIdsFor(kind))
    // 가상 상대의 점수는 결과에 들어가지 않는다.
    expect(events.at(-1)).toEqual({ type: 'arrived', id: 's:arrived', tick: host.state.tick, airportId: 'aurora', quality: true })
    expect(host.state.landings.at(-1)!.peakMps).toBeLessThan(2)
    expect(host.done).toBe(true)
    // 실제 지구 좌표를 갖지 않는다.
    expect(host.state.originM).toBeNull()
    expect(missionOf(host.state, { kind, goalIds: goalIdsFor(kind) })).toMatchObject({ kind, done: goalIdsFor(kind).length })
    expect(aircraft).toBe(config(kind).aircraft)
  })
  test('목표를 다 이루기 전에는 활주로에 서 있어도 도착이 아니다', () => {
    const landed = { ...createHost(config(kind)).state, landings: [{ tick: 0, lastTick: 1, peakMps: 1 }] }
    const wait = (goalIndex: number) => {
      const host = createHost(config(kind), { ...landed, goalIndex, posM: [0, 300, landed.posM[2]] })
      host.push({ sessionId: 's', seq: 1, tick: 0, pitch: 0, roll: 0, yaw: 0, throttle01: 0, brake01: 1, flap01: 0, gearDown: true, trim: 0, edges: ['assist:manual'] })
      return host.advance(900).events.map(e => e.type)
    }
    expect(wait(goalIdsFor(kind).length - 1)).toEqual([])
    expect(wait(goalIdsFor(kind).length)).toEqual(['arrived'])
  })
  test('실패한 뒤의 재도전은 처음 상태에서 시작한다', () => {
    const c = config(kind), first = createHost(c), fresh = structuredClone(first.state)
    fly(first, 60)
    expect(first.state).not.toEqual(fresh)
    expect(createHost(c).state).toEqual(fresh)
    expect(fresh.training).toEqual({ inside: false, progress01: 0, misses: 0, marks: [], stillTicks: 0, note: expect.any(String) })
  })
  test('훈련 공역을 벗어나면 끝난다', () => {
    const c = config(kind), { state } = createHost(c)
    const host = createHost(c, { ...state, posM: [0, 39_990, 900], velMps: [0, 100, 0], onGround: false, gearDown: false, gear01: 0, assist: { ...state.assist, mode: 'stable' } })
    expect(host.advance(60).events).toMatchObject([{ type: 'failed', reason: '훈련 공역을 벗어났습니다.' }])
  })
})

describe('모의 폭격', () => {
  test('구역 밖에서 누르고 계속 눌러도 표식으로 치지 않고, 같은 신호로 다시 들어온다', () => {
    const host = createHost(config('light'))
    let pressed = false
    // 구역에 들기 전에 한 번 누른 뒤 떼지 않은 것과 같다. 새로 누른 사건은 한 번뿐이다.
    fly(host, 900, s => !pressed && s.tick > 1200 && (pressed = true), s => s.training!.misses === 1)
    expect(host.state).toMatchObject({ goalIndex: 0, training: { misses: 1, marks: [] } })
    const events = fly(host, 1500, answerer())
    expect(events.filter(e => e.type === 'goal')).toHaveLength(3)
    expect(events.at(-1)!.type).toBe('arrived')
  })
  test('한 구역에서 여러 번 눌러도 표식은 하나다', () => {
    const host = createHost(config('light')), events = fly(host, 900, inside, s => s.goalIndex === 1 && !inside(s))
    expect(events.filter(e => e.type === 'goal')).toHaveLength(1)
  })
})

describe('근접항공지원', () => {
  test('놓친 호출은 한 번 더 뜨고, 다시 응답하면 이어진다', () => {
    const host = createHost(config('assist'))
    fly(host, 900, () => false, s => s.training!.misses === 1)
    expect(host.state).toMatchObject({ goalIndex: 0, ended: false })
    expect(host.state.training!.note).toContain('한 번 더')
    const events = fly(host, 1500, answerer())
    expect(events.filter(e => e.type === 'goal')).toHaveLength(4)
    expect(events.at(-1)!.type).toBe('arrived')
  })
  test('같은 호출을 두 번 놓치면 실패한다', () => {
    const events = fly(createHost(config('assist')), 1200)
    expect(events.at(-1)).toMatchObject({ type: 'failed', reason: '같은 호출을 두 번 놓쳤습니다.' })
  })
})

describe('고고도 정찰', () => {
  test('크게 기울이면 관측이 멈추고, 못 마친 지점은 모은 만큼 남긴 채 다시 지난다', () => {
    const host = createHost(config('survey'))
    fly(host, 900, () => false, s => s.training!.progress01 > 0.3)
    const c = config('survey'), s = host.state, half = s.training!.progress01
    const tilted = createHost(c, { ...s, assist: { ...s.assist, mode: 'stable' } })
    fly(tilted, 60, () => false, x => x.training!.misses === 1, () => ({ roll: 1 }))
    expect(tilted.state.goalIndex).toBe(0)
    expect(tilted.state.training!.progress01).toBeGreaterThanOrEqual(half)
    expect(tilted.state.training!.progress01).toBeLessThan(1)
    const back = createHost(c, { ...tilted.state, assist: { ...tilted.state.assist, mode: 'auto', phase: 'route' } })
    const events = fly(back, 1500)
    expect(events.filter(e => e.type === 'goal')).toHaveLength(3)
    expect(events.at(-1)!.type).toBe('arrived')
  })
})

describe('제공권 장악', () => {
  test('고리를 비켜 가면 점령하지 못하고 같은 고리로 돌아온다', () => {
    const host = createHost(config('control'))
    fly(host, 300, () => false, s => s.posM[1] > 3500)
    const s = host.state, aside = createHost(config('control'), { ...s, posM: [s.posM[0] + 600, s.posM[1] + 800, s.posM[2]], assist: { ...s.assist, mode: 'stable' } })
    fly(aside, 120, () => false, x => x.training!.misses === 1)
    expect(aside.state).toMatchObject({ goalIndex: 0, training: { misses: 1 } })
    const back = createHost(config('control'), { ...aside.state, assist: { ...aside.state.assist, mode: 'auto', phase: 'route' } })
    expect(fly(back, 1200).filter(e => e.type === 'goal')).toHaveLength(4)
  })
  test('가상 상대의 점수는 통과한 시각만 견준다', () => {
    expect(rivalScore([], 0)).toEqual({ mine: 0, rival: 0 })
    expect(rivalScore([1], 1e9)).toEqual({ mine: 1, rival: 3 })
    expect(rivalScore([1, 2, 3, 4], 1e9)).toEqual({ mine: 4, rival: 0 })
  })
})

test('목표 수와 순서는 계약의 목표 ID와 같다', () => {
  for (const [kind] of JOBS) expect(COURSES[kind].goals).toHaveLength(goalIdsFor(kind).length)
})
test('같은 입력을 다시 재생하면 판정과 상태가 같다', () => {
  const host = createHost(config('assist')), applied: Applied[] = []
  let seq = 0
  const answer = answerer()
  while (host.state.tick < 9000 && !host.done) {
    if (answer(host.state)) host.push({ sessionId: 's', seq: ++seq, tick: 0, pitch: 0, roll: 0, yaw: 0, throttle01: 0, brake01: 0, flap01: 0, gearDown: true, trim: 0, edges: ['ops:respond'] })
    applied.push(...host.advance(7).applied)
  }
  const again = createHost(config('assist'), null, { inputs: applied, endTick: host.state.tick })
  while (!again.done) again.advance(11)
  expect(again.state).toEqual(host.state)
})
