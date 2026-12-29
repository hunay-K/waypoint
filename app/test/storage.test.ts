import { readFileSync } from 'node:fs'
import { describe, expect, test, vi } from 'vitest'
import scenarios from '../../spec/scenarios.json'
import { buyFirstAircraft, flyLeg, flyOffer, flyPax, newCareer, tabs } from './helpers'

const legacyText = readFileSync(new URL('../../spec/legacy-save.json', import.meta.url), 'utf8')
const scenario = (id: string) => scenarios.find(s => s.id === id)!

describe('인수 시나리오', () => {
  test('Q01 여객 우수 운항 4회 → 격납고와 하늬 12 구매', async () => {
    const { career, id } = await newCareer()
    await flyPax(career, id, 4)
    expect((await career.load())!.pilot).toMatchObject({ credits: 15_000, xp: 220, reputation: 20 })
    const { career: c2, id: id2 } = await newCareer()
    const save = await buyFirstAircraft(c2, id2)
    const q = scenario('Q01')
    expect(save.pilot).toMatchObject({ credits: q.credits, xp: q.xp, reputation: q.rep })
    expect(save.airframes.map(a => a.spec)).toEqual([q.aircraft])
  })

  test('Q02 두 탭에서 동시에 정산해도 영수증 한 장, 보상 한 번', async () => {
    const [a, b] = await tabs(2)
    const id = (await a.createPilot()).pilot.id
    await a.accept(id, 'c1', 'pax:gimpo>jeju', { kind: 'rental' })
    await flyLeg(a, id)
    const results = await Promise.all([a.settle(id, 'c1', 'leg-1'), b.settle(id, 'c1', 'leg-1')])
    expect(results.map(r => r.duplicate).sort()).toEqual([false, true])
    expect(results[0].receipt).toEqual(results[1].receipt)
    expect((await b.load())!.pilot).toMatchObject({ credits: 3000 + 3000, xp: 55, reputation: 5 })
    expect((await b.journal(id)).filter(e => e.receipt)).toHaveLength(1)
    expect((await a.settle(id, 'c1', 'leg-1')).duplicate).toBe(true)
  })

  test('Q03 기체를 소유해도 대여기는 3,000 CR, 소유기는 3,500 CR', async () => {
    const { career, id } = await newCareer()
    const save = await buyFirstAircraft(career, id)
    const total = (r: { baseCR: number; qualityCR: number; ownedCR: number }) => r.baseCR + r.qualityCR + r.ownedCR
    const rental = await flyOffer(career, id, 'pax:gimpo>jeju')
    await career.movePilot(id, 'gimpo')
    const owned = await flyOffer(career, id, 'pax:gimpo>jeju', { kind: 'owned', airframeId: save.airframes[0].id })
    expect([total(rental.receipt), total(owned.receipt)]).toEqual([scenario('Q03').rentalCR, scenario('Q03').ownedCR])
    expect((await career.load())!.airframes[0]).toMatchObject({ airportId: 'jeju', operatingSeconds: 79 })
  })

  test('Q08 첫 구간을 정산하고 둘째 구간을 중단하면 첫 수입만 남는다', async () => {
    const { career, id } = await newCareer()
    await flyPax(career, id, 2)
    const before = (await career.load())!.pilot
    await flyOffer(career, id, 'freight:gimpo>jeju>gimpo')
    await career.depart(id)
    const contractId = (await career.load())!.contract!.id
    await career.cancel(id, contractId)
    const after = (await career.load())!
    const q = scenario('Q08')
    expect(after.pilot.credits - before.credits).toBe(q.deltaCR)
    expect(after.pilot.xp - before.xp).toBe(q.deltaXP)
    expect(after.pilot.reputation - before.reputation).toBe(q.deltaRep)
    expect(after.contract).toBeNull()
    await expect(career.settle(id, contractId, 'leg-2')).rejects.toThrow()
    expect((await career.settle(id, contractId, 'leg-1')).duplicate).toBe(true)
    expect((await career.load())!.pilot).toEqual(after.pilot)
  })

  test('자유비행은 계약을 만들지 않고 경력과 기체를 그대로 둔다', async () => {
    const { career, id } = await newCareer()
    const before = await buyFirstAircraft(career, id)
    const { session } = await career.startFree(id, before.airframes[0].id)
    expect(session.contractId).toBeNull()
    await expect(career.buyAirframe(id, 'r', before.pilot.revision, 'maru40')).rejects.toThrow(/비행/)
    await career.endFree(id, session.id)
    expect(await career.load()).toEqual(before)
  })
})

describe('복구', () => {
  test('정산 전에 창이 닫혀도 다시 열어 정산할 수 있다', async () => {
    const [a, b] = await tabs(2)
    const id = (await a.createPilot()).pilot.id
    await a.accept(id, 'c1', 'pax:gimpo>jeju', { kind: 'rental' })
    await flyLeg(a, id, false)
    const reopened = (await b.load())!
    expect(reopened.contract?.status).toBe('pending')
    expect(reopened.pilot.credits).toBe(3000)
    expect((await b.settle(id, 'c1', 'leg-1')).receipt).toMatchObject({ baseCR: 2700, qualityCR: 0 })
  })

  test('정산 도중 쓰기가 실패하면 전부 취소되고 재시도하면 한 번만 지급한다', async () => {
    const { career, id } = await newCareer()
    await career.accept(id, 'c1', 'pax:gimpo>jeju', { kind: 'rental' })
    await flyLeg(career, id)
    const before = await career.load()
    const { IDBObjectStore } = await import('fake-indexeddb')
    const put = IDBObjectStore.prototype.put
    const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
      if (this.name === 'contracts') throw new DOMException('가득 참', 'QuotaExceededError')
      return put.apply(this, args)
    } as typeof put)
    await expect(career.settle(id, 'c1', 'leg-1')).rejects.toThrow('가득 참')
    spy.mockRestore()
    expect(await career.load()).toEqual(before)
    expect((await career.settle(id, 'c1', 'leg-1')).duplicate).toBe(false)
    expect((await career.load())!.pilot.credits).toBe(6000)
  })

  test('다른 탭이 이어받으면 이전 세션은 저장도 도착 처리도 할 수 없다', async () => {
    const [a, b] = await tabs(2)
    const id = (await a.createPilot()).pilot.id
    await a.accept(id, 'c1', 'pax:gimpo>jeju', { kind: 'rental' })
    const first = await a.depart(id)
    await a.saveSnapshot(id, first.session.id, { tick: 1800, state: { x: 1 } })
    const second = await b.depart(id)
    expect(second.snapshot).toMatchObject({ tick: 1800, state: { x: 1 } })
    await expect(a.saveSnapshot(id, first.session.id, { tick: 3600, state: {} })).rejects.toMatchObject({ code: 'session-lost' })
    const leg = second.save.contract!.legs[0]
    const event = { type: 'arrived', id: 'e', tick: 1, airportId: 'jeju', quality: true } as const
    await expect(a.arrive(id, first.session.id, event, leg.goalIds)).rejects.toMatchObject({ code: 'session-lost' })
    await b.arrive(id, second.session.id, event, leg.goalIds)
    expect((await b.load())!.contract?.status).toBe('pending')
  })

  test('저장 후 나가면 거래 잠금이 풀리고 같은 지점에서 이어진다', async () => {
    const { career, id } = await newCareer()
    await career.accept(id, 'c1', 'pax:gimpo>jeju', { kind: 'rental' })
    const { session } = await career.depart(id)
    await career.saveSnapshot(id, session.id, { tick: 90, state: 'here' }, true)
    expect((await career.load())!.session).toBeNull()
    expect((await career.depart(id)).snapshot).toMatchObject({ tick: 90, state: 'here' })
  })

  test('다음 구간은 이전 구간의 비행 지점을 이어받지 않는다', async () => {
    const { career, id } = await newCareer()
    await flyPax(career, id, 2)
    await career.accept(id, 'c9', 'pax:gimpo>jeju>gimpo', { kind: 'rental' })
    const { session } = await career.depart(id)
    await career.saveSnapshot(id, session.id, { tick: 60, state: 'leg-1' }, true)
    const flown = await flyLeg(career, id)
    await career.settle(id, 'c9', flown.legId)
    expect((await career.depart(id)).snapshot).toBeNull()
  })

  test('실패하면 보상이 없고 기존 경력은 유지되며 일지에 남는다', async () => {
    const { career, id } = await newCareer()
    await flyPax(career, id, 1)
    const before = (await career.load())!.pilot
    await career.accept(id, 'c2', 'pax:jeju>gimpo', { kind: 'rental' })
    const { session } = await career.depart(id)
    await career.fail(id, session.id, { type: 'failed', id: 'f', tick: 120, reason: '고리를 놓쳤습니다.' })
    const after = (await career.load())!
    expect(after.pilot).toMatchObject({ credits: before.credits, xp: before.xp, reputation: before.reputation, airportId: 'jeju' })
    expect((await career.journal(id))[0]).toMatchObject({ receipt: null, note: '고리를 놓쳤습니다.', seconds: 2 })
  })
})

describe('첫 실행', () => {
  test('두 탭이 동시에 처음 열려도 조종사는 한 명이다', async () => {
    const [a, b] = await tabs(2)
    const [x, y] = await Promise.all([a.ensurePilot(), b.ensurePilot()])
    expect(x.pilot.id).toBe(y.pilot.id)
    expect(await a.pilots()).toHaveLength(1)
  })

  test('다른 탭이 새 조종사를 골라도 지정한 조종사의 기록을 읽는다', async () => {
    const [a, b] = await tabs(2)
    const first = await a.ensurePilot()
    const second = await b.createPilot()
    expect((await a.load())!.pilot.id).toBe(second.pilot.id)
    expect((await a.load(first.pilot.id))!.pilot.id).toBe(first.pilot.id)
  })

  test('현재 조종 권한을 가진 세션을 조회한다', async () => {
    const { career, id } = await newCareer()
    expect(await career.sessionOf(id)).toBeNull()
    await career.accept(id, 'c1', 'pax:gimpo>jeju', { kind: 'rental' })
    const { session } = await career.depart(id)
    expect(await career.sessionOf(id)).toBe(session.id)
  })
})

describe('거래 중복', () => {
  test('같은 요청을 반복하면 처음 거래 결과만 돌려준다', async () => {
    const { career, id } = await newCareer()
    await flyPax(career, id, 4)
    const { revision } = (await career.load())!.pilot
    const first = await career.buyHangar(id, 'r1', revision, 'gimpo')
    const again = await career.buyHangar(id, 'r1', revision, 'gimpo')
    expect(again).toEqual({ trade: first.trade, duplicate: true })
    expect((await career.load())!.pilot.credits).toBe(9000)
  })

  test('두 창에서 같은 기체를 팔면 한 번만 입금된다', async () => {
    const { career, id } = await newCareer()
    const { pilot, airframes } = await buyFirstAircraft(career, id)
    const sales = await Promise.allSettled([
      career.sellAirframe(id, 'x1', pilot.revision, airframes[0].id),
      career.sellAirframe(id, 'x2', pilot.revision, airframes[0].id),
    ])
    expect(sales.map(s => s.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect((await career.load())!.pilot.credits).toBe(6600)
  })

  test('확인창을 띄운 사이 기록이 바뀌었으면 거래하지 않는다', async () => {
    const { career, id } = await newCareer()
    await flyPax(career, id, 4)
    const { revision } = (await career.load())!.pilot
    await career.movePilot(id, 'nice')
    await expect(career.buyHangar(id, 'r1', revision, 'gimpo')).rejects.toMatchObject({ code: 'stale' })
  })

  test('의뢰 수락 요청을 두 번 보내도 계약은 하나다', async () => {
    const { career, id } = await newCareer()
    await career.accept(id, 'c1', 'pax:gimpo>jeju', { kind: 'rental' })
    await career.accept(id, 'c1', 'pax:gimpo>jeju', { kind: 'rental' })
    expect((await career.load())!.contract?.id).toBe('c1')
  })
})

describe('이관과 백업', () => {
  test('시제품 기록을 고정 ID로 옮기고 원문을 보관한다', async () => {
    const [career] = await tabs()
    await career.importSave(legacyText)
    const save = (await career.load())!
    expect(save.pilot).toMatchObject({ credits: 1000, xp: 220, reputation: 20, airportId: 'gimpo' })
    expect(save.hangar?.airportId).toBe('gimpo')
    expect(save.airframes).toMatchObject([{ spec: 'hani12', airportId: 'gimpo', purchaseCR: 8000 }])
    const file = JSON.parse(await career.exportSave(save.pilot.id))
    expect(file.legacyRaw).toBe(legacyText)
    const journal = await career.journal(save.pilot.id)
    expect(journal).toHaveLength(4)
    expect(journal.every(e => e.legacy && e.receipt === null)).toBe(true)
  })

  test('이관해도 기존 조종사의 기록과 금액은 그대로 남는다', async () => {
    const { career, id } = await newCareer()
    await flyPax(career, id, 1)
    const before = await career.load()
    await career.importSave(legacyText)
    expect((await career.load())!.pilot.credits).toBe(1000)
    await career.activate(id)
    const back = (await career.load())!
    expect({ ...back.pilot, activatedMs: 0 }).toEqual({ ...before!.pilot, activatedMs: 0 })
    expect(await career.pilots()).toHaveLength(2)
  })

  test('내보낸 파일을 가져오면 잔액, 기체, 일지가 같다', async () => {
    const { career, id } = await newCareer()
    const save = await buyFirstAircraft(career, id)
    const text = await career.exportSave(id)
    const [other] = await tabs()
    await other.importSave(text)
    const copy = (await other.load())!
    expect(copy.pilot.id).not.toBe(id)
    expect(copy.pilot).toMatchObject({ credits: 1000, xp: 220, reputation: 20, revision: save.pilot.revision })
    expect(copy.airframes[0].spec).toBe('hani12')
    expect((await other.journal(copy.pilot.id)).map(e => e.receipt?.balanceAfterCR))
      .toEqual((await career.journal(id)).map(e => e.receipt?.balanceAfterCR))
  })

  test('저장하지 못한 도착 기록도 복구 파일에 담겨 한 번만 정산된다', async () => {
    const { career, id } = await newCareer()
    await career.accept(id, 'c1', 'pax:gimpo>jeju', { kind: 'rental' })
    const { session, save } = await career.depart(id)
    const event = { type: 'arrived', id: 'e', tick: 60, airportId: 'jeju', quality: true } as const
    const text = await career.exportSave(id, { sessionId: session.id, event, goals: save.contract!.legs[0].goalIds, fuelKg: 88 })
    expect(JSON.parse(text).contracts.at(-1).evidence.fuelKg).toBe(88)
    const [other] = await tabs()
    await other.importSave(text)
    const copy = (await other.load())!
    expect(copy.contract).toMatchObject({ status: 'pending', evidence: { fuelKg: 88 } })
    await other.settle(copy.pilot.id, 'c1', 'leg-1')
    expect((await other.settle(copy.pilot.id, 'c1', 'leg-1')).duplicate).toBe(true)
    expect((await other.load())!.pilot.credits).toBe(6000)
  })

  test('비행 중에 내보낸 기록은 그 구간의 출발 전으로 들어온다', async () => {
    const { career, id } = await newCareer(), [other] = await tabs()
    await flyPax(career, id, 6)
    await career.accept(id, 'c1', 'pax:gimpo>jeju>gimpo', { kind: 'rental' })
    const copyOf = async () => { const { pilotId } = await other.importSave(await career.exportSave(id)); return (await other.load(pilotId))!.contract }
    await career.depart(id)
    expect(await copyOf()).toMatchObject({ status: 'accepted', activeIndex: 0 })
    await career.cancel(id, 'c1')
    await career.accept(id, 'c2', 'pax:gimpo>jeju>gimpo', { kind: 'rental' })
    await flyLeg(career, id)
    await career.settle(id, 'c2', 'leg-1')
    await career.depart(id)
    expect(await copyOf()).toMatchObject({ status: 'between', activeIndex: 1 })
  })

  test('출발과 첫 지점을 함께 저장해, 화면이 열리기 전에 끊겨도 같은 비행으로 이어진다', async () => {
    const { career, id } = await newCareer()
    await career.accept(id, 'c1', 'pax:gimpo>jeju', { kind: 'rental' })
    const first = await career.depart(id, (save, sessionId) => ({ tick: 0, state: { legId: save.contract!.legs[0].id, sessionId } }))
    const point = { tick: 0, state: { legId: 'leg-1', sessionId: first.session.id } }
    expect(first.snapshot).toEqual(point)
    // 이어받을 때는 새로 만들지 않고 저장한 지점을 쓴다.
    expect((await career.depart(id, () => ({ tick: 9, state: 'new' }))).snapshot).toEqual(point)
    expect((await career.depart(id)).snapshot).toEqual(point)
  })

  test('손상된 파일은 현재 저장을 바꾸지 않는다', async () => {
    const { career } = await newCareer()
    const before = await career.load()
    await expect(career.importSave('{"version":1,"credits":-1}')).rejects.toThrow()
    await expect(career.importSave('not json')).rejects.toThrow()
    expect(await career.load()).toEqual(before)
    expect(await career.pilots()).toHaveLength(1)
  })
})
