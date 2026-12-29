import { describe, expect, test } from 'vitest'
import { jets, jobs as v1Jobs, regions as v1Regions } from 'virtual:v1'
import balance from '../../spec/balance.json'
import { listOffers } from '../src/domain/contracts'
import { newSave } from '../src/domain/pilot'
import type { FlightEvent, JobKind } from '../src/domain/types'
import { sampleControls } from '../src/input/controls'
import { createTickClock } from '../src/sim/clock'
import { createV1Flight, type V1Setup } from '../src/sim/v1Flight'
import { REGIONS } from '../src/world/regions'

const pilot = { ...newSave('p', 0).pilot, xp: 9999, reputation: 999 }
const setup = (kind: JobKind, patch: Partial<V1Setup> = {}): V1Setup => {
  const offer = listOffers(pilot).find(o => o.kind === kind)!
  return {
    sessionId: 's1', aircraft: offer.aircraft, regionIndex: 0, aid: true,
    goalIds: offer.goalIds, toAirportId: offer.stops[1], ...patch,
  }
}

function fly(flight: ReturnType<typeof createV1Flight>, maxTicks = 18_000, hold = false) {
  const events: FlightEvent[] = []
  for (let i = 0; i < maxTicks; i++) {
    const r = flight.read()
    const pressed = r.respond && !hold ? ['KeyE'] : i === 0 && hold ? ['KeyE'] : []
    const out = flight.step(sampleControls(new Set(hold ? ['KeyE'] : []), pressed, r, 's1'))
    events.push(...out)
    if (out.some(e => e.type === 'arrived' || e.type === 'failed')) break
  }
  return events
}

test('지역과 기종 목록이 시제품 및 기준표와 같은 순서다', () => {
  expect(REGIONS.map(r => r.id)).toEqual(balance.regionsInLegacyOrder)
  expect(REGIONS.map(r => [r.name, ...r.airports.map(a => a.name)])).toEqual(v1Regions.map(r => r.slice(0, 3)))
  expect(balance.aircraft.map(a => a.name)).toEqual(jets.map(j => j[0]))
})

describe('단축 비행 어댑터', () => {
  test.each<JobKind>(['pax', 'freight', 'survey', 'control', 'light', 'assist'])('%s: 보조 조종으로 목표를 차례로 지나 우수 도착한다', kind => {
    const s = setup(kind)
    expect(s.goalIds).toHaveLength(v1Jobs[balance.jobs.findIndex(j => j.id === kind)][8].length)
    const events = fly(createV1Flight(s))
    expect(events.filter(e => e.type === 'goal').map(e => e.goalId)).toEqual(s.goalIds)
    expect(events.at(-1)).toMatchObject({ type: 'arrived', airportId: s.toAirportId, quality: true })
    expect(new Set(events.map(e => e.id)).size).toBe(events.length)
  })

  test('중간 저장에서 이어 비행해도 끊지 않은 비행과 결과가 같다', () => {
    const whole = fly(createV1Flight(setup('pax')))
    const first = createV1Flight(setup('pax'))
    fly(first, 1800)
    const resumed = createV1Flight(setup('pax'), structuredClone(first.snapshot()))
    expect(fly(resumed).at(-1)).toEqual(whole.at(-1))
  })

  test('저장한 지점은 이후 비행의 영향을 받지 않는다', () => {
    const flight = createV1Flight(setup('pax'))
    fly(flight, 60)
    const saved = flight.snapshot()
    const copy = structuredClone(saved)
    fly(flight, 60)
    expect(saved).toEqual(copy)
  })

  test('상승률은 고도 변화와 같다', () => {
    const flight = createV1Flight(setup('pax'))
    fly(flight, 1200)
    const before = flight.read().altitudeM
    fly(flight, 1)
    expect(flight.read().climbMps).toBeCloseTo((flight.read().altitudeM - before) * 60, 6)
    expect(flight.read().climbMps).not.toBe(0)
  })

  test('E를 누른 채 유지하면 신호를 기록하지 않는다', () => {
    const events = fly(createV1Flight(setup('light')), 18_000, true)
    expect(events.filter(e => e.type === 'goal')).toEqual([])
    expect(events.at(-1)?.type).toBe('failed')
  })

  test('직접 조종: 키를 눌러도 기수와 날개가 천천히 움직이고, 계속 누르면 끝까지 간다', () => {
    const flight = createV1Flight(setup('pax'))
    fly(flight, 1200)
    flight.step({ ...sampleControls(new Set(), ['KeyH'], flight.read(), 's1') })
    const { f } = flight.state, DEG = Math.PI / 180
    let pitch = 0, roll = 0
    for (let i = 0; i < 180; i++) {
      const before = { pitch: f.pitch, roll: f.roll }
      flight.step(sampleControls(new Set(['ArrowDown', 'ArrowRight']), [], flight.read(), 's1'))
      pitch = Math.max(pitch, Math.abs(f.pitch - before.pitch) * 60 / DEG)
      roll = Math.max(roll, Math.abs(f.roll - before.roll) * 60 / DEG)
    }
    expect(pitch).toBeLessThan(12)
    expect(roll).toBeLessThan(40)
    expect(f.pitch).toBeGreaterThan(14 * DEG)
    expect(f.roll).toBeGreaterThan(48 * DEG)
  })
  test('직접 조종에서 급선회를 유지하면 우수 판정을 잃는다', () => {
    const flight = createV1Flight(setup('pax'))
    fly(flight, 1200)
    flight.step({ ...sampleControls(new Set(), ['KeyH'], flight.read(), 's1') })
    for (let i = 0; i < 240; i++) flight.step(sampleControls(new Set(['ArrowRight']), [], flight.read(), 's1'))
    expect(flight.read().aid).toBe(false)
    expect(flight.read().quality).toBe(false)
  })
})

describe('조작', () => {
  const reading = createV1Flight(setup('pax')).read()
  test('축의 부호: 오른쪽, 기수 올림이 양수다', () => {
    expect(sampleControls(new Set(['ArrowRight', 'ArrowDown', 'KeyD']), [], reading, 's')).toMatchObject({ roll: 1, pitch: 1, yaw: 1 })
    expect(sampleControls(new Set(['ArrowLeft', 'ArrowUp', 'KeyA']), [], reading, 's')).toMatchObject({ roll: -1, pitch: -1, yaw: -1 })
  })
  test('G와 F는 눌린 순간에만 전환한다', () => {
    expect(sampleControls(new Set(['KeyG', 'KeyF']), [], reading, 's')).toMatchObject({ gearDown: true, flap01: 1 })
    expect(sampleControls(new Set(), ['KeyG', 'KeyF'], reading, 's')).toMatchObject({ gearDown: false, flap01: 0 })
  })
})

describe('고정 틱', () => {
  test.each([30, 60, 120])('%i FPS로 60초를 그려도 3,600틱이다', fps => {
    const clock = createTickClock()
    let ticks = 0
    for (let i = 0; i < 60 * fps; i++) ticks += clock.advance(1000 / fps, 1)
    expect(Math.abs(ticks - 3600)).toBeLessThanOrEqual(1)
  })
  test('한 번에 최대 8틱만 진행하고 밀린 시간을 쌓지 않는다', () => {
    const clock = createTickClock()
    expect(clock.advance(5000, 4)).toBe(8)
    expect(clock.advance(1000 / 60, 1)).toBeLessThanOrEqual(2)
  })
})
