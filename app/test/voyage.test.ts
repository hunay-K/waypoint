import { describe, expect, test } from 'vitest'
import { accept, depart } from '../src/domain/contracts'
import { buyAirframe, buyHangar } from '../src/domain/fleet'
import { newSave } from '../src/domain/pilot'
import type { Save } from '../src/domain/types'
import { createHost, worldOf } from '../src/sim/host'
import { MAX_TAIL_MPS, defaultChoice, departBlock, fuelNeedKg, loadBlock, localTime, rateReason, routeSnapshot, startFuelKg, utcAt, voyageOf } from '../src/ui/voyage'
import { AIRCRAFT } from '../src/aircraft/specs'
import { portOf } from '../src/world/airport/port'
import { REGIONS } from '../src/world/regions'
import { opsView } from '../src/ui/OpsPanel'
import { fixedWeather, windFrom, FIXED, type FixedId } from '../src/weather/weather'
import { NOON_KST } from './route.helpers'

const LEG = { from: 'gimpo', to: 'jeju' }
const accepted = (offerId: string, patch: Partial<Save['pilot']> = {}) => {
  const save = newSave('p1', 0)
  return depart(accept({ ...save, pilot: { ...save.pilot, xp: 999, reputation: 99, ...patch } }, 'c1', offerId, { kind: 'rental' }), 's1')
}
const flying = (owned: boolean): Save => {
  let save = newSave('p1', 0)
  if (owned) save = buyAirframe(buyHangar({ ...save, pilot: { ...save.pilot, credits: 99_999, xp: 999, reputation: 99 } }, 'h1', 'gimpo'), 'a1', 'hani12')
  return depart(accept(save, 'c1', 'pax:gimpo>jeju', owned ? { kind: 'owned', airframeId: 'a1' } : { kind: 'rental' }), 's1')
}

const CHOICE = defaultChoice(flying(false))

test('출발 시각은 출발 공항의 지역 시각으로 고르고 UTC로 저장한다', () => {
  // 한국 시각 2026-12-29 00:30에는 UTC 날짜가 아직 28일이다.
  const now = Date.UTC(2026, 11, 28, 15, 30)
  expect(new Date(utcAt('Asia/Seoul', '11:00', now)).toISOString()).toBe('2026-12-29T02:00:00.000Z')
  expect(new Date(utcAt('Europe/Paris', '11:00', Date.UTC(2026, 6, 1))).toISOString()).toBe('2026-07-01T09:00:00.000Z')
  expect(localTime('Asia/Seoul', NOON_KST)).toBe('12:00')
})

describe('실지형 비행 설정', () => {
  const weather = { from: fixedWeather('rain', 1, NOON_KST), to: fixedWeather('rain', 1, NOON_KST) }
  test('의뢰의 목표와 고른 조건으로 만들고, 대여기는 150kg, 소유기는 남은 연료에서 시작한다', () => {
    const rental = voyageOf(flying(false), 's1', { ...CHOICE, fuelKg: 480, traffic: 'normal', assist: 'stable' }, weather, NOON_KST)
    expect(rental.config).toMatchObject({
      sessionId: 's1', aircraft: 'hani12', start: { fuelKg: 150, assist: 'stable', startUtcMs: Date.UTC(2026, 11, 28, 2) },
      route: { fromId: 'gimpo', toId: 'jeju', goalIds: ['goal-1', 'goal-2'], fuelKg: 480, payloadKg: 850, traffic: 'normal', weather },
    })
    expect(rental.resume).toBeNull()
    const save = flying(true)
    expect(startFuelKg(save)).toBe(600)
    expect(voyageOf(save, 's1', CHOICE, weather, NOON_KST).config.start.fuelKg).toBe(600)
    expect(createHost(voyageOf(save, 's1', CHOICE, weather, NOON_KST).config).state.ops!.load.fuelKg).toBe(600)
  })
  test('저장 지점은 실지형 비행의 것만 이어받고 새 세션의 ID로 바꾼다', () => {
    const v = voyageOf(flying(false), 's1', CHOICE, weather, NOON_KST), state = createHost(v.config).state
    const again = routeSnapshot(structuredClone({ kind: 'route', config: v.config, state, online: false }), flying(false), 's2')!
    expect(again.config.sessionId).toBe('s2')
    expect(again.resume).toEqual(state)
    // 출발하자마자 끊긴 비행은 아직 계산한 상태가 없다. 같은 조건으로 처음부터 시작한다.
    expect(routeSnapshot({ kind: 'route', config: v.config, state: null, online: true }, flying(false), 's2')).toMatchObject({ resume: null, online: true, config: { sessionId: 's2', route: v.config.route } })
    expect(routeSnapshot({ x: 1, y: 2 }, flying(false), 's2')).toBeNull()
    expect(routeSnapshot(null, flying(false), 's2')).toBeNull()
  })
  test('화물편은 고른 화물과 종류, 긴급편의 납기를 비행에 넘긴다', () => {
    const save = accepted('freight!:gimpo>jeju'), v = voyageOf(save, 's1', { ...defaultChoice(save), cargoKg: 4000 }, weather, NOON_KST)
    expect(v.config).toMatchObject({ aircraft: 'maru40', start: { fuelKg: 550 }, route: { kind: 'freight', payloadKg: 4000, dueSec: save.contract!.legs[0].dueSimSec } })
    expect(v.config.route!.dueSec).toBeGreaterThan(4000)
    expect(voyageOf(accepted('freight:gimpo>jeju'), 's1', CHOICE, weather, NOON_KST).config.route!.dueSec).toBeUndefined()
  })
  test.each(['survey', 'control', 'light', 'assist'] as const)('%s 훈련은 지구 좌표 없이 오로라에서 시작한다', kind => {
    const save = accepted(`${kind}:aurora>aurora`), { config } = voyageOf(save, 's1', defaultChoice(save), null, NOON_KST)
    expect(config).toMatchObject({ aircraft: save.contract!.aircraft, training: { kind, goalIds: save.contract!.legs[0].goalIds } })
    expect(config.route).toBeUndefined()
    const { state } = createHost(config)
    expect(state.originM).toBeNull()
    expect(state.fuelKg).toBe(0.6 * AIRCRAFT[save.contract!.aircraft].fuelCapacityKg)
  })
  test('도착할 수 없는 연료와 한도를 넘는 적재를 이유와 함께 막는다', () => {
    expect(loadBlock(LEG, 'hani12', 850, 450)).toBeNull()
    expect(loadBlock(LEG, 'hani12', 850, 200)).toMatch(/부족/)
    expect(loadBlock(LEG, 'maru40', 4500, 1500)).toMatch(/화물/)
  })
})

test('기본으로 고른 연료와 가장 무거운 화물이면 무풍에서 어느 노선이든 출발할 수 있다', () => {
  for (const r of REGIONS) for (const from of r.airports) for (const to of r.airports) if (from !== to) for (const [kind, kg] of [['pax', 850], ['freight', 4000]] as const) {
    const save = accepted(`${kind}:${from.id}>${to.id}`, { airportId: from.id }), { fuelKg } = defaultChoice(save)
    expect(loadBlock({ from: from.id, to: to.id }, save.contract!.aircraft, kg, fuelKg), `${kind} ${from.id}`).toBeNull()
    expect(fuelKg).toBeGreaterThanOrEqual(fuelNeedKg({ from: from.id, to: to.id }, save.contract!.aircraft, kg))
  }
})
test('쿠스코는 한쪽으로만 드나들므로 뒷바람이 한계를 넘으면 막는다', () => {
  const at = (mps: number) => { const e = portOf('cusco')!.ends.find(e => e.name === '10')!, w = { ...fixedWeather('clear', 1, NOON_KST), windEnuMps: [mps * e.dir[0], mps * e.dir[1], 0] as const }; return { from: w, to: { ...w, windEnuMps: [0, 0, 0] as const } } }
  const leg = { from: 'cusco', to: 'lima' }
  expect(departBlock(at(MAX_TAIL_MPS - 0.1), leg, 'maru40', 1500, 2200)).toBeNull()
  expect(departBlock(at(MAX_TAIL_MPS + 0.1), leg, 'maru40', 1500, 2200)).toMatch(/뒷바람/)
  expect(departBlock(at(-9), leg, 'maru40', 1500, 2200)).toBeNull()
})

test('맞바람이 세면 더 많은 연료를 요구하고, 보조가 감당하지 못할 바람이면 출발을 막는다', () => {
  const wind = (mps: number, fromDeg: number, gustMps = 0) => { const w = { ...fixedWeather('clear', 1, NOON_KST), windEnuMps: windFrom(mps, fromDeg), gustMps }; return { from: w, to: w } }
  const north = (w: ReturnType<typeof wind>, fuelKg: number) => departBlock(w, { from: 'jeju', to: 'gimpo' }, 'hani12', 850, fuelKg)
  // 북쪽으로 가는 비행에서 북풍 10m/s는 379kg, 12m/s는 390kg 넘게 쓴다.
  expect(north(wind(10, 0), 390)).toMatch(/맞바람.*연료/)
  expect(north(wind(12, 0), 450)).toMatch(/연료/)
  expect(north(wind(12, 0), 480)).toBeNull()
  expect(departBlock(wind(10, 0), LEG, 'hani12', 850, 390)).toBeNull()
  expect(north(wind(13, 90), 600)).toMatch(/바람이 .*한계/)
  expect(north(wind(8, 90, 4), 600)).toMatch(/돌풍.*한계/)
  for (const id of Object.keys(FIXED) as FixedId[]) for (const [a, b] of [['gimpo', 'jeju'], ['jeju', 'gimpo']]) {
    const w = fixedWeather(id, 1, NOON_KST)
    expect(departBlock({ from: w, to: w }, { from: a, to: b }, 'hani12', 850, CHOICE.fuelKg), id).toBeNull()
  }
})

test('관제 창은 지역 날짜와 시각을 보이고, 온라인 날씨의 상층 바람이 추정임을 알린다', () => {
  const w = fixedWeather('clear', 1, NOON_KST), { state } = createHost(voyageOf(flying(false), 's1', CHOICE, { from: w, to: w }, NOON_KST).config)
  const at = (stage: 'parked' | 'landed', touched = false) => opsView({ ...state, ops: { ...state.ops!, stage, touched } }, { ...w, source: 'online' }, { fromId: 'gimpo', toId: 'jeju' })
  expect(at('parked').clock).toContain('12월 28일')
  expect(at('parked').weather).toContain('상층 바람은 추정')
  expect(at('landed').skip).toBeNull()
  expect(at('landed', true).skip).toBe('주기장 이동')
})

test('지상과 접근 구간, 응답을 기다리는 동안은 1배속이고 이유를 알린다', () => {
  const v = voyageOf(flying(false), 's1', CHOICE, { from: fixedWeather('clear', 1, NOON_KST), to: fixedWeather('clear', 1, NOON_KST) }, NOON_KST)
  const { state } = createHost(v.config), world = worldOf(v.config), air = { ...state, ops: { ...state.ops!, stage: 'airborne' as const, flown: true } }
  const reason = (s: typeof state) => rateReason(s, world.env(s).chart)
  expect(reason(state)).toMatch(/지상/)
  expect(reason(air)).toBeNull()
  expect(reason({ ...air, posM: [...world.env(air).chart.last.centerM].map((x, i) => x + (i ? 0 : 5000)) as never })).toMatch(/접근/)
  // 자유비행과 시험 비행에는 운항 판정이 없다.
  const { chart } = world.env(state)
  expect(rateReason({ ...state, ops: null }, chart)).toMatch(/지상/)
  expect(rateReason({ ...state, ops: null, onGround: false }, chart)).toBeNull()
  expect(reason({ ...air, ops: { ...air.ops, messages: [{ id: 'skip', tick: 1, text: '…', action: 'skip' }] } })).toMatch(/응답/)
})
