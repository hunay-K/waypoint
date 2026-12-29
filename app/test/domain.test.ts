import { describe, expect, test } from 'vitest'
import { comfortStep } from '../src/domain/comfort'
import { accept, arrive, cancel, depart, listOffers, settle } from '../src/domain/contracts'
import { buyAirframe, buyHangar, movePilot, nearestOpen, sellAirframe, startFree } from '../src/domain/fleet'
import { newSave } from '../src/domain/pilot'
import type { Save } from '../src/domain/types'
import { AIRCRAFT } from '../src/aircraft/specs'
import { REGIONS, type Region } from '../src/world/regions'

const pilot = (patch: Partial<Save['pilot']> = {}): Save => {
  const save = newSave('p1', 0)
  return { ...save, pilot: { ...save.pilot, ...patch } }
}
const rich = (patch: Partial<Save['pilot']> = {}) => pilot({ credits: 1_000_000, xp: 1000, reputation: 100, ...patch })
const offer = (save: Save, id: string, regions?: readonly Region[]) => listOffers(save.pilot, regions).find(o => o.id === id)!

describe('자격', () => {
  test.each([
    [99, 10, true], [100, 9, true], [100, 10, false],
  ])('정찰 의뢰: XP %i, 평판 %i → 잠김 %s', (xp, reputation, locked) => {
    expect(offer(pilot({ xp, reputation }), 'survey:aurora>aurora').lock !== null).toBe(locked)
  })

  test('잠긴 의뢰는 부족한 XP와 평판을 각각 알려 준다', () => {
    expect(offer(pilot({ xp: 55, reputation: 5 }), 'survey:aurora>aurora').lock).toEqual({ xp: 45, reputation: 5, level: 0 })
  })

  test('여객 8회(440 XP, 평판 40)만으로 지원 의뢰가 열린다', () => {
    expect(offer(pilot({ xp: 440, reputation: 40 }), 'assist:aurora>aurora').lock).toBeNull()
  })

  test('왕복편은 레벨 2부터 열린다', () => {
    expect(offer(pilot({ xp: 99 }), 'freight:gimpo>jeju>gimpo').lock?.level).toBe(2)
    expect(offer(pilot({ xp: 100 }), 'freight:gimpo>jeju>gimpo').lock).toBeNull()
  })

  test('잠긴 의뢰는 화면을 우회해도 수락할 수 없다', () => {
    expect(() => accept(pilot(), 'c1', 'survey:aurora>aurora', { kind: 'rental' })).toThrow(/자격/)
  })

  test.each(REGIONS.flatMap(r => r.airports.map(a => [r.name, a.name, a.id] as const)))('Q04 자격이 모두 열려도 %s %s에는 민간과 구호 운송만, 훈련은 오로라에서만 제안한다', (_, __, airportId) => {
    const offers = listOffers(rich({ airportId }).pilot)
    expect(offers.every(o => o.lock === null)).toBe(true)
    for (const o of offers) {
      expect(o.world).toBe(['pax', 'freight'].includes(o.kind) ? 'earth' : 'aurora')
      expect(o.stops.every(s => (s === 'aurora') === (o.world === 'aurora'))).toBe(true)
    }
    expect(new Set(offers.filter(o => o.stops[0] === airportId).map(o => o.kind))).toEqual(new Set(['pax', 'freight']))
    expect(offers.filter(o => o.world === 'aurora').map(o => o.kind)).toEqual(['survey', 'control', 'light', 'assist'])
  })
})

const triangle: Region[] = [{
  id: 'test', name: '가상 시험 지역', relief: false,
  airports: [['ta', '가', 0], ['tb', '나', 1], ['tc', '다', 3]].map(([id, name, lon]) => ({ id: `${id}`, name: `${name}`, country: '시험', timezone: 'UTC', at: [+lon, 0] as const, check: 'synthetic' as const })),
}]
const pending = (...ids: string[]): Region[] => triangle.map(r => ({ ...r, airports: r.airports.map(a => ids.includes(a.id) ? { ...a, check: 'pending' as const } : a) }))

describe('검수하지 않은 공항', () => {
  const at = rich({ airportId: 'ta' })
  test('그 공항을 오가는 의뢰는 닫힌 채로 보이고 수락할 수 없다', () => {
    const offers = listOffers(at.pilot, pending('tb'))
    expect(offers.find(o => o.id === 'pax:ta>tb')!.closed).toBe(true)
    expect(offers.find(o => o.id === 'pax:ta>tc')!.closed).toBe(false)
    expect(() => accept(at, 'c1', 'pax:ta>tb', { kind: 'rental' }, pending('tb'))).toThrow(/검수/)
  })
  test('경유편은 서로 다른 검수 공항 세 곳이 있을 때만 제안한다', () => {
    expect(listOffers(at.pilot, triangle).some(o => o.shape === 'via')).toBe(true)
    expect(listOffers(at.pilot, pending('tc')).some(o => o.shape === 'via')).toBe(false)
  })
  test('받을 의뢰가 없는 곳에서는 의뢰가 있는 가장 가까운 검수 공항을 알려 준다', () => {
    expect(nearestOpen('ta', triangle)).toBeNull()
    const far: Region = { id: 'far', name: '먼 지역', relief: false, airports: [['fa', 9], ['fb', 10]].map(([id, lon]) => ({ id: `${id}`, name: '', country: '', timezone: 'UTC', at: [+lon, 0] as const, check: 'operational' as const })) }
    expect(nearestOpen('ta', [...pending('tb', 'tc'), far])?.id).toBe('fa')
  })
  test('격납고를 두거나 이동할 수 없다', () => {
    expect(() => buyHangar(at, 'h1', 'tb', pending('tb'))).toThrow(/검수/)
    expect(() => movePilot(at, 'tb', pending('tb'))).toThrow(/검수/)
  })
})

describe('긴급 화물편', () => {
  test('레벨 4부터 열리고 납기는 예정 시간의 1.3배로 계약에 고정한다', () => {
    expect(offer(pilot({ xp: 299 }), 'freight!:gimpo>jeju').lock?.level).toBe(4)
    const open = pilot({ xp: 300 }), o = offer(open, 'freight!:gimpo>jeju')
    expect(o).toMatchObject({ lock: null, kind: 'freight', stops: ['gimpo', 'jeju'], fee: 3300 })
    expect(o.dueSimSec).toBe(Math.round(o.seconds * 1.3))
    expect(accept(open, 'c1', o.id, { kind: 'rental' }).contract!.legs[0].dueSimSec).toBe(o.dueSimSec)
    expect(accept(open, 'c1', 'freight:gimpo>jeju', { kind: 'rental' }).contract!.legs[0].dueSimSec).toBeNull()
  })
})

test('다른 목적지가 있으면 직전에 다닌 노선을 맨 아래로 내리고, 없으면 그대로 둔다', () => {
  const at = rich({ airportId: 'tb' }).pilot, first = (last?: readonly [string, string]) => listOffers(at, triangle, last).filter(o => o.world === 'earth').map(o => o.stops[1])
  expect(first()[0]).toBe('ta')
  expect(first(['ta', 'tb'])[0]).toBe('tc')
  expect(first(['ta', 'tb']).at(-1)).toBe('ta')
  const jeju = rich({ airportId: 'jeju' }).pilot
  expect(listOffers(jeju, undefined, ['gimpo', 'jeju'])).toEqual(listOffers(jeju))
})

describe('경유편', () => {
  test('공항이 둘뿐인 지역에는 경유편을 만들지 않는다', () => {
    expect(listOffers(rich().pilot).filter(o => o.shape === 'via')).toEqual([])
  })

  test('세 공항이 연결되면 레벨 3부터 구간별로 정산한다', () => {
    expect(offer(pilot({ airportId: 'ta', xp: 299 - 100 }), 'freight:ta>tb>tc', triangle).lock?.level).toBe(3)
    let save = pilot({ airportId: 'ta', xp: 200 })
    save = accept(save, 'c1', 'freight:ta>tb>tc', { kind: 'rental' }, triangle)
    save = depart(save, 's1')
    save = arrive(save, 's1', { type: 'arrived', id: 'e1', tick: 60, airportId: 'tb', quality: true }, save.contract!.legs[0].goalIds)
    const paid = settle(save, 'c1', 'leg-1', 0)
    expect(paid.receipt).toMatchObject({ baseCR: 3300, qualityCR: 300, ownedCR: 0, xp: 60, reputation: 5 })
    expect(paid.save.contract).toMatchObject({ status: 'between', activeIndex: 1 })
    expect(paid.save.pilot.airportId).toBe('tb')
  })
})

describe('운항 상태 전이', () => {
  const flying = () => depart(accept(pilot(), 'c1', 'pax:gimpo>jeju', { kind: 'rental' }), 's1')
  const event = { type: 'arrived', id: 'e1', tick: 60, airportId: 'jeju', quality: true } as const

  test('목표를 빠뜨리거나 순서가 다르면 도착으로 인정하지 않는다', () => {
    const goals = flying().contract!.legs[0].goalIds
    expect(() => arrive(flying(), 's1', event, goals.slice(1))).toThrow(/목표/)
    expect(() => arrive(flying(), 's1', event, goals.toReversed())).toThrow(/목표/)
  })

  test('다른 세션이나 다른 공항의 도착은 거부한다', () => {
    const goals = flying().contract!.legs[0].goalIds
    expect(() => arrive(flying(), 'old', event, goals)).toThrow()
    expect(() => arrive(flying(), 's1', { ...event, airportId: 'nice' }, goals)).toThrow(/공항/)
  })

  test('같은 도착 사건을 다시 받아도 상태가 바뀌지 않는다', () => {
    const goals = flying().contract!.legs[0].goalIds
    const pending = arrive(flying(), 's1', event, goals)
    expect(arrive(pending, 's1', event, goals)).toBe(pending)
  })

  test('정산 대기에서는 중단할 수 없다', () => {
    const pending = arrive(flying(), 's1', event, flying().contract!.legs[0].goalIds)
    expect(() => cancel(pending, 'c1', 0)).toThrow(/정산/)
  })

  test('운항 하나를 진행하는 동안 다른 의뢰를 받거나 이동할 수 없다', () => {
    const save = accept(pilot(), 'c1', 'pax:gimpo>jeju', { kind: 'rental' })
    expect(() => accept(save, 'c2', 'freight:gimpo>jeju', { kind: 'rental' })).toThrow()
    expect(() => movePilot(save, 'nice')).toThrow()
  })

  test('수락할 때 운임과 수당을 계약에 고정한다', () => {
    const c = flying().contract!
    expect([c.termsVersion, c.legs[0].baseCR, c.qualityCR, c.ownedCR]).toEqual([2, 2700, 300, 500])
  })
})

describe('기체 배정', () => {
  const withPlane = () => buyAirframe(buyHangar(rich(), 'h1', 'gimpo'), 'a1', 'hani12')

  test('소유하지 않은 기체나 다른 기종은 배정할 수 없다', () => {
    expect(() => accept(withPlane(), 'c1', 'pax:gimpo>jeju', { kind: 'owned', airframeId: 'zz' })).toThrow()
    expect(() => accept(withPlane(), 'c1', 'freight:gimpo>jeju', { kind: 'owned', airframeId: 'a1' })).toThrow()
  })

  test('다른 공항에 있는 소유기는 민간 의뢰에 배정할 수 없다', () => {
    const save = movePilot(withPlane(), 'jeju')
    expect(() => accept(save, 'c1', 'pax:jeju>gimpo', { kind: 'owned', airframeId: 'a1' })).toThrow(/공항/)
  })

  test('가상 훈련은 소유 수당을 주되 기체와 조종사의 지구 위치를 바꾸지 않는다', () => {
    let save = buyAirframe(buyHangar(rich(), 'h1', 'gimpo'), 'a1', 'lumenS')
    save = depart(accept(save, 'c1', 'survey:aurora>aurora', { kind: 'owned', airframeId: 'a1' }), 's1')
    save = arrive(save, 's1', { type: 'arrived', id: 'e', tick: 600, airportId: 'aurora', quality: false }, save.contract!.legs[0].goalIds)
    const paid = settle(save, 'c1', 'leg-1', 0)
    expect(paid.receipt).toMatchObject({ baseCR: 4200, qualityCR: 0, ownedCR: 500 })
    expect(paid.save.pilot.airportId).toBe('gimpo')
    expect(paid.save.airframes[0]).toMatchObject({ airportId: 'gimpo', operatingSeconds: 10 })
  })

  test('실지형 비행을 마친 소유기에는 도착할 때 남은 연료를 적고, 연료를 모르는 비행은 그대로 둔다', () => {
    const land = (fuelKg?: number) => {
      const save = depart(accept(withPlane(), 'c1', 'pax:gimpo>jeju', { kind: 'owned', airframeId: 'a1' }), 's1')
      return settle(arrive(save, 's1', { type: 'arrived', id: 'e', tick: 60, airportId: 'jeju', quality: true }, save.contract!.legs[0].goalIds, fuelKg), 'c1', 'leg-1', 0).save.airframes[0]
    }
    expect(land(123.4)).toMatchObject({ airportId: 'jeju', fuelKg: 123.4 })
    expect(land()).toMatchObject({ airportId: 'jeju', fuelKg: withPlane().airframes[0].fuelKg })
  })
})

describe('거래 경계', () => {
  test.each(['hani12', 'maru40', 'lumenS', 'vectorF', 'atlasB', 'griffinC'] as const)('새로 산 %s는 그 기종의 연료를 가득 채워 둔다', spec => {
    expect(buyAirframe(buyHangar(rich(), 'h1', 'gimpo'), 'a1', spec).airframes[0].fuelKg).toBe(AIRCRAFT[spec].fuelCapacityKg)
  })

  test('5,999 CR이면 격납고를 살 수 없고 6,000 CR이면 잔액이 0이 된다', () => {
    expect(() => buyHangar(pilot({ credits: 5999 }), 'h1', 'gimpo')).toThrow(/부족/)
    expect(buyHangar(pilot({ credits: 6000 }), 'h1', 'gimpo').pilot.credits).toBe(0)
  })

  test('격납고 없이, 자격 없이, 같은 기종으로는 기체를 살 수 없다', () => {
    expect(() => buyAirframe(rich(), 'a1', 'hani12')).toThrow(/격납고/)
    expect(() => buyAirframe(buyHangar(rich({ xp: 0 }), 'h1', 'gimpo'), 'a1', 'lumenS')).toThrow(/자격/)
    const one = buyAirframe(buyHangar(rich(), 'h1', 'gimpo'), 'a1', 'hani12')
    expect(() => buyAirframe(one, 'a2', 'hani12')).toThrow(/같은 기종/)
  })

  test('세 자리가 차면 네 번째 기종은 한 대를 판 뒤에만 살 수 있다', () => {
    let save = buyHangar(rich(), 'h1', 'gimpo')
    for (const spec of ['hani12', 'maru40', 'lumenS'] as const) save = buyAirframe(save, spec, spec)
    expect(() => buyAirframe(save, 'a4', 'vectorF')).toThrow(/자리/)
    expect(buyAirframe(sellAirframe(save, 'maru40'), 'a4', 'vectorF').airframes).toHaveLength(3)
  })

  test('하늬 12 매각 수입은 5,600 CR이고 격납고는 남는다', () => {
    const save = buyAirframe(buyHangar(rich({ credits: 14_000 }), 'h1', 'gimpo'), 'a1', 'hani12')
    const sold = sellAirframe(save, 'a1')
    expect(sold.pilot.credits).toBe(5600)
    expect(sold.airframes).toEqual([])
    expect(sold.hangar).not.toBeNull()
  })

  test('운항에 배정했거나 자유비행 중인 기체는 팔 수 없다', () => {
    const save = buyAirframe(buyHangar(rich(), 'h1', 'gimpo'), 'a1', 'hani12')
    expect(() => sellAirframe(accept(save, 'c1', 'pax:gimpo>jeju', { kind: 'owned', airframeId: 'a1' }), 'a1')).toThrow(/운항/)
    expect(() => sellAirframe(startFree(save, 'a1', 's1'), 'a1')).toThrow(/비행/)
  })
})

describe('쾌적도', () => {
  const run = (ticks: number, roll: number, rate: number, airborne = true) => {
    let c = { ok: true, streak: 0 }
    for (let i = 0; i < ticks; i++) c = comfortStep(c, roll, rate, airborne)
    return c.ok
  }
  test('기준 초과가 29틱이면 유지하고 30틱 연속이면 잃는다', () => {
    expect(run(29, 0.62, 0)).toBe(true)
    expect(run(30, -0.62, 0)).toBe(false)
    expect(run(30, 0, 0.81)).toBe(false)
  })
  test('기준값 자체와 지상 구간은 초과로 보지 않는다', () => {
    expect(run(60, 0.61, 0.8)).toBe(true)
    expect(run(60, 1, 1, false)).toBe(true)
  })
  test('한 번 잃은 쾌적도는 회복되지 않는다', () => {
    let c = { ok: false, streak: 0 }
    c = comfortStep(c, 0, 0, true)
    expect(c.ok).toBe(false)
  })
})
