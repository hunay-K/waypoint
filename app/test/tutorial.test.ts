import { describe, expect, test } from 'vitest'
import type { Save } from '../src/domain/types'
import { HANI12 } from '../src/aircraft/hani12'
import { cockpitOf, HOME_VIEW } from '../src/cockpit/layout'
import { isAction, setBindings, withKeys, type KeyAction } from '../src/input/keys'
import { createPilotInput } from '../src/input/pilotInput'
import { createHost, worldOf } from '../src/sim/host'
import { toFrame, type SimFrame } from '../src/sim/frame'
import { createCoach, HINT_SEC, LESSONS, lessonConfig, lessonOf, type LessonId, type Sight } from '../src/tutorial/lessons'
import { CAREER, careerStep, careerText } from '../src/tutorial/guide'
import { FRESH, parseProgress } from '../src/tutorial/progress'
import { nextTip, TIPS, type Moment, type TipId } from '../src/tutorial/tips'

const DEG = Math.PI / 180

/** 수업을 여는 비행과, 손으로 하듯 키만 누르는 조종사 */
function pupil(id: LessonId, cockpit = true) {
  const lesson = lessonOf(id), config = lessonConfig(id, 's', 1, 0), host = createHost(config), world = worldOf(config)
  const frame = (): SimFrame => toFrame(host.state, 's', world.env(host.state), HANI12)
  const input = createPilotInput('s', frame(), { pad: () => null, onUi: a => { if (a === 'rate') sight.rate = sight.rate === 4 ? 1 : sight.rate * 2 } })
  const sight: Omit<Sight, 'frame'> = { place: cockpit ? 'cockpit' : 'outside', cockpit, look: { ...HOME_VIEW }, rate: 1, mapZoom: 1, units: 'metric' }
  const coach = createCoach(lesson)
  let held: string[] = []
  const see = (): Sight => ({ ...sight, frame: frame() })
  return {
    coach, host, input, sight, see, frame,
    hold(...keys: KeyAction[]) { for (const k of held) if (!keys.includes(k as KeyAction)) input.key(k, false); for (const k of keys) input.key(k, true); held = keys },
    tap(key: KeyAction) { input.key(key, true); input.key(key, false) },
    /** 화면 한 장. 마치면 true */
    tick() { const c = input.sample(frame(), 1 / 60); if (c) host.push(c); host.advance(1); return coach.update(see(), 1 / 60) },
  }
}
type Pupil = ReturnType<typeof pupil>
/** 단계가 바뀔 때 first, 그 단계에 있는 동안 매 틱 during을 부른다. */
interface Act { first?(p: Pupil): void; during?(p: Pupil, f: SimFrame): void }
function take(p: Pupil, acts: Record<string, Act>, maxSec: number) {
  const passed: string[] = []
  for (let i = 0; i < maxSec * 60; i++) {
    const { id } = p.coach.step!
    if (passed.at(-1) !== id) { passed.push(id); p.hold(); expect(Object.keys(acts), `${id}의 조작`).toContain(id); acts[id].first?.(p) }
    acts[id].during?.(p, p.frame())
    if (p.tick()) return { passed, seconds: i / 60 }
    expect(p.host.done, `${id}에서 비행이 끝남`).toBe(false)
  }
  throw new Error(`${p.coach.step!.id}에서 멈춤: ${JSON.stringify({ ...p.coach.view(p.see()), alt: p.frame().altitudeM, v: p.frame().airspeedMps })}`)
}
/** 기수를 정한 각도로 가져가려고 방향키를 짧게 누른다. */
const pitchTo = (p: Pupil, f: SimFrame, deg: number, ...more: KeyAction[]) => p.hold(...more, ...(f.pitchRad < (deg - 0.7) * DEG ? ['ArrowDown'] : f.pitchRad > (deg + 0.7) * DEG ? ['ArrowUp'] : []) as KeyAction[])

/** 1초마다 상승률을 보고 기수를 짧게 눌러 고도를 맞춘다. 끊임없이 누르면 출렁인다. */
function levelAt(p: Pupil, f: SimFrame, altM: number, ...more: KeyAction[]) {
  const goal = Math.max(-1.5, Math.min(1.5, (altM - f.altitudeM) * 0.05)), miss = goal - f.climbMps
  p.hold(...more, ...(f.tick % 60 < Math.min(20, Math.abs(miss) * 6) ? [miss > 0 ? 'ArrowDown' : 'ArrowUp'] : []) as KeyAction[])
}

const COCKPIT: Record<string, Act> = {
  look: { first: p => { p.sight.look.yawRad = 0.5 } },
  zoom: { first: p => { p.sight.look.zoom = 1.4 } },
  home: { first: p => { p.sight.look = { ...HOME_VIEW } } },
  outside: { first: p => { p.sight.place = 'outside' } },
  inside: { first: p => { p.sight.place = 'cockpit' } },
  gauges: { first: p => p.coach.confirm() },
  map: { first: p => { p.sight.mapZoom = 1.5 } },
  flap: { first: p => p.tap('KeyF') },
  power: { first: p => p.hold('KeyW') },
  idle: { first: p => p.hold('KeyS') },
  brake: { first: p => p.hold('Space') },
}
const TAKEOFF: Record<string, Act> = {
  flap: { first: p => p.tap('KeyF') },
  power: { first: p => p.hold('KeyW') },
  roll: {},
  rotate: { during: (p, f) => pitchTo(p, f, 10) },
  gear: { first: p => p.tap('KeyG'), during: (p, f) => pitchTo(p, f, 8) },
  climb: { during: (p, f) => pitchTo(p, f, 8) },
  clean: { first: p => { p.tap('KeyF'); p.tap('KeyF') }, during: (p, f) => pitchTo(p, f, 8) },
  height: { during: (p, f) => pitchTo(p, f, 8) },
}
const TURN: Record<string, Act> = {
  bank: { first: p => p.hold('ArrowRight') },
  east: { first: p => p.hold('ArrowRight') },
  level: {},
  climb: { during: (p, f) => pitchTo(p, f, 6, ...(f.throttle01 < 0.8 ? ['KeyW'] : []) as KeyAction[]) },
  hold: { during: (p, f) => levelAt(p, f, 700, ...(f.airspeedMps > 78 ? ['KeyS'] : f.airspeedMps < 70 ? ['KeyW'] : []) as KeyAction[]) },
  north: { first: p => p.hold('ArrowLeft') },
}
const ASSIST: Record<string, Act> = {
  heading: { during: (p, f) => { if (f.assist.hdgRad < 89 * DEG && f.tick % 10 === 0) p.tap('Period') } },
  holdHeading: { first: p => p.tap('KeyR') },
  altitude: { during: (p, f) => { if (f.assist.altM < 799 && f.tick % 10 === 0) p.tap('BracketRight') } },
  holdAltitude: { first: p => p.tap('KeyV') },
  fast: { first: p => { p.tap('KeyT'); p.tap('KeyT') } },
  watch: {},
  slow: { first: p => p.tap('KeyT') },
  takeBack: { first: p => p.hold('ArrowLeft') },
  auto: { first: p => p.input.engageAuto() },
  takeOver: { first: p => p.tap('KeyH') },
}
const path = (f: SimFrame) => Math.max(0, 320 - f.localM[1]) * Math.tan(3 * DEG)
const LANDING: Record<string, Act> = {
  gear: { first: p => p.tap('KeyG') },
  flap: { first: p => p.tap('KeyF') },
  speed: { during: (p, f) => p.hold(...(f.airspeedMps > 54 ? ['KeyS'] : f.airspeedMps < 52 && f.throttle01 < 0.35 ? ['KeyW'] : []) as KeyAction[]) },
  glide: { during: (p, f) => pitchTo(p, f, -1.5 + (path(f) - f.heightM!) * 0.1, ...(f.airspeedMps > 54 ? ['KeyS'] : f.airspeedMps < 51 ? ['KeyW'] : []) as KeyAction[]) },
  touch: { during: (p, f) => f.heightM! > 10 ? pitchTo(p, f, -2 + (path(f) - f.heightM!) * 0.1, ...(f.airspeedMps < 50 ? ['KeyW'] : []) as KeyAction[]) : pitchTo(p, f, 3, 'KeyS') },
  stop: { first: p => p.hold('Space') },
}
const ACTS: Record<LessonId, Record<string, Act>> = { cockpit: COCKPIT, takeoff: TAKEOFF, turn: TURN, assist: ASSIST, landing: LANDING }

describe('비행 교습', () => {
  test.each(LESSONS.map(l => [l.name, l.id] as const))('%s: 안내대로 키만 눌러 끝까지 마칠 수 있다', (_name, id) => {
    const { passed, seconds } = take(pupil(id), ACTS[id], 240)
    expect(passed).toEqual(lessonOf(id).steps.map(s => s.id))
    // 조작에 걸리는 시간만 센 값이다. 읽는 시간을 더해도 몇 분 안에 끝나야 한다.
    expect(seconds).toBeLessThan(150)
  })

  test('아무것도 하지 않으면 넘어가지 않고, 20초 뒤에 힌트를 보인다', () => {
    for (const { id } of LESSONS) {
      const p = pupil(id)
      for (let i = 0; i < (HINT_SEC - 1) * 60; i++) p.tick()
      expect([id, p.coach.index, p.coach.view(p.see())!.hint]).toEqual([id, 0, null])
      for (let i = 0; i < 2 * 60; i++) p.tick()
      expect(p.coach.view(p.see())!.hint, id).toBeTruthy()
      p.coach.skip()
      expect([p.coach.index, p.coach.view(p.see())!.hint]).toEqual([1, null])
    }
  })

  test('잠깐 스친 값으로는 넘어가지 않는다', () => {
    const p = pupil('turn')
    p.hold('ArrowRight')
    while (p.frame().rollRad < 12 * DEG) p.tick()
    p.hold()
    let peak = 0
    for (let i = 0; i < 180; i++) { p.tick(); peak = Math.max(peak, p.frame().rollRad) }
    // 놓은 뒤에도 조금 더 기울어 목표를 지나지만 1초를 지키지 못한다.
    expect(peak).toBeGreaterThan(15 * DEG)
    expect(p.coach.index).toBe(0)
  })

  test('모든 단계를 넘겨도 끝까지 가고 한 번만 마친다', () => {
    const p = pupil('landing')
    for (const _ of lessonOf('landing').steps) p.coach.skip()
    expect(p.coach.step).toBeNull()
    expect(p.coach.view(p.see())).toBeNull()
    expect(p.tick()).toBe(true)
    expect(p.tick()).toBe(false)
  })

  test('조종석을 쓸 수 없으면 시점을 다루는 단계를 건너뛴다', () => {
    const p = pupil('cockpit', false), { gauges, map, flap, power, idle, brake } = COCKPIT
    expect(take(p, { look: {}, gauges, map, flap, power, idle, brake }, 120).passed.slice(-6)).toEqual(['gauges', 'map', 'flap', 'power', 'idle', 'brake'])
  })

  test('바꾼 키와 고른 단위로 안내한다', () => {
    setBindings({ KeyF: 'KeyG', KeyG: 'KeyF' })
    const p = pupil('takeoff')
    expect(p.coach.view(p.see())!.text).toContain('G 키')
    setBindings({})
    p.sight.units = 'aviation'
    for (let i = 0; i < 2; i++) p.coach.skip()
    const { text, now } = p.coach.view(p.see())!
    expect(text).toContain('81 kt')
    expect(now).toContain('kt')
  })

  test('안내의 키 이름은 모두 있는 조작이고, 표시할 조작면은 조종석에 있다', () => {
    const c = cockpitOf('hani12')
    for (const { id, steps } of LESSONS) {
      expect(new Set(steps.map(s => s.id)).size, id).toBe(steps.length)
      for (const s of steps) for (const u of ['metric', 'aviation'] as const) {
        for (const text of [s.say(u), s.hint]) {
          expect(text.length, s.id).toBeGreaterThan(8)
          for (const [, key] of text.matchAll(/\{(\w+)\}/g)) expect(isAction(key), key).toBe(true)
          expect(withKeys(text)).not.toMatch(/[{}]/)
        }
        for (const m of s.mark ?? []) expect(c.outlineOf(m), m).toHaveLength(4)
      }
    }
  })

  test('교습에서 입문 보조에 맡기면 활주로로 돌아가 내려앉고 멈춘다', () => {
    for (const id of ['assist', 'landing'] as const) {
      const p = pupil(id)
      // 방향을 돌려 활주로에서 멀어진 곳에서 맡긴다.
      p.hold('ArrowRight')
      for (let i = 0; i < 15 * 60; i++) p.tick()
      p.hold()
      p.input.engageAuto()
      for (let i = 0; i < 900 * 60 && p.host.state.assist.phase !== 'stopped' && !p.host.done; i++) p.tick()
      expect([id, p.host.state.assist.phase, p.host.done]).toEqual([id, 'stopped', false])
      const [east, north] = p.frame().localM
      expect(Math.abs(east)).toBeLessThan(20)
      expect(north).toBeGreaterThan(0)
      expect(north).toBeLessThan(2400)
    }
  })

  test('교습의 비행장에는 순회 목표가 없고, 착륙 수업은 활주로 앞 활강로에서 시작한다', () => {
    for (const { id } of LESSONS) {
      const p = pupil(id)
      expect(p.frame().chart.route, id).toEqual([])
      expect(p.frame().chart.last.name).toBe('활주로')
    }
    const f = pupil('landing').frame()
    expect(f.localM[1]).toBe(-5000)
    expect(Math.abs(f.heightM! - path(f))).toBeLessThan(15)
    // 시험 비행은 그대로다.
    expect(worldOf({ sessionId: 's', wind: { windEnuMps: [0, 0, 0], gustMps: 0 }, start: { place: 'runway', assist: 'auto', payloadKg: 0, fuelKg: 100, seed: 0 } }).env(pupil('takeoff').host.state).goals).toHaveLength(4)
  })
})

const save = (over: { xp?: number; credits?: number; hangar?: boolean; plane?: boolean; status?: string }) => ({
  pilot: { xp: over.xp ?? 0, credits: over.credits ?? 3000 }, hangar: over.hangar ? {} : null, airframes: over.plane ? [{}] : [], contract: over.status ? { status: over.status } : null,
}) as unknown as Save

describe('경력 안내', () => {
  test('실제로 진행한 만큼 넘어간다', () => {
    const steps = [save({}), save({ status: 'accepted' }), save({ status: 'flying' }), save({ status: 'pending' }), save({ xp: 55, credits: 6000 }), save({ xp: 110, credits: 6000, status: 'accepted' }), save({ xp: 220, credits: 9000, hangar: true }), save({ xp: 220, credits: 1000, hangar: true, plane: true })]
    expect(steps.map(careerStep)).toEqual(['accept', 'depart', 'depart', 'settle', 'hangar', 'hangar', 'plane', null])
    expect(CAREER.map(s => s.id)).toEqual(['accept', 'depart', 'settle', 'hangar', 'plane'])
    for (const s of steps.slice(0, -1)) expect(careerText(s)!.length).toBeGreaterThan(10)
    expect(careerText(steps.at(-1)!)).toBeNull()
  })
  test('남은 우수 운항 횟수를 지금 잔액으로 센다', () => {
    expect(careerText(save({ xp: 55, credits: 6000 }))).toContain('세 번')
    expect(careerText(save({ xp: 165, credits: 12_000 }))).toContain('한 번')
    expect(careerText(save({ xp: 220, credits: 15_000 }))).toContain('‘격납고 구매’')
    expect(careerText(save({ xp: 220, credits: 3000, hangar: true }))).toContain('두 번')
    expect(careerText(save({ xp: 220, credits: 9000, hangar: true }))).toContain('‘기체 구매’')
  })
  test('첫 출발에는 단축 운항을 권하고, 비행을 멈추고 나왔으면 이어 가게 한다', () => {
    expect(careerText(save({ status: 'accepted' }))).toContain('‘단축 운항’')
    expect(careerText(save({ status: 'flying' }))).toContain('‘이어서 비행’')
  })
})

describe('첫 실지형 운항 안내', () => {
  const at = (over: Partial<Moment>): Moment => ({ stage: 'parked', asking: false, auto: true, limited: true, rate: 1, ...over })
  test('필요한 순간에 하나씩, 한 번만 알린다', () => {
    let seen: readonly TipId[] = [], now: TipId | null = null
    const see = (m: Moment) => { const r = nextTip(now, seen, m); now = r.now; seen = r.seen; return now }
    const close = () => { seen = [...seen, now!]; now = null }
    expect(see(at({}))).toBe('services')
    expect(see(at({ stage: 'servicing' }))).toBeNull()
    expect(see(at({ stage: 'ready', asking: true }))).toBe('answer')
    expect(see(at({ stage: 'moving' }))).toBeNull()
    expect(see(at({ stage: 'airborne' }))).toBeNull()
    expect(see(at({ stage: 'airborne', limited: false }))).toBe('rate')
    expect(see(at({ stage: 'airborne', limited: false, rate: 2 }))).toBe('takeOver')
    expect(see(at({ stage: 'airborne', limited: false, rate: 2 }))).toBe('takeOver')
    close()
    expect(see(at({ stage: 'airborne', limited: false, rate: 2 }))).toBe('leave')
    close()
    expect(see(at({ stage: 'airborne', limited: false }))).toBeNull()
    expect(see(at({ stage: 'ready', asking: true }))).toBeNull()
    expect(new Set(seen)).toEqual(new Set(TIPS.map(t => t.id)))
  })
  test('안내의 키 이름은 모두 있는 조작이다', () => {
    for (const { text } of TIPS) { expect(withKeys(text)).not.toMatch(/[{}]/); for (const [, key] of text.matchAll(/\{(\w+)\}/g)) expect(isAction(key), key).toBe(true) }
  })
})

describe('진행 저장', () => {
  test('저장한 값을 되살리고, 읽을 수 없는 항목만 처음 값이 된다', () => {
    const kept = { passed: ['cockpit', 'turn'], tips: ['services'], greeted: true, guide: true }
    expect(parseProgress(JSON.stringify(kept))).toEqual(kept)
    for (const bad of [null, '', '{', 'null', '[]', '3']) expect(parseProgress(bad)).toEqual(FRESH)
    expect(parseProgress(JSON.stringify({ passed: ['cockpit', 'cockpit', 'warp', 3], tips: 'services', greeted: 'yes', guide: true }))).toEqual({ passed: ['cockpit'], tips: [], greeted: false, guide: true })
  })
})
