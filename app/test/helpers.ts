import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import type { Assignment, FlightEvent, Save } from '../src/domain/types'
import { createCareer, type Career } from '../src/storage/career'
import { openDb } from '../src/storage/db'

export type Arrived = Extract<FlightEvent, { type: 'arrived' }>

/** 같은 DB에 연결한 두 탭을 흉내 낸다. */
export async function tabs(count = 1) {
  const factory = new IDBFactory()
  const dbs = await Promise.all(Array.from({ length: count }, () => openDb(factory)))
  return dbs.map(db => createCareer(db))
}

export async function newCareer() {
  const [career] = await tabs()
  const save = await career.createPilot()
  return { career, id: save.pilot.id }
}

/** 의뢰를 수락하고 현재 구간을 비행해 정산 대기까지 진행한다. */
export async function flyLeg(career: Career, id: string, quality = true) {
  const { session, save } = await career.depart(id)
  const c = save.contract!
  const leg = c.legs[c.activeIndex]
  const event: Arrived = {
    type: 'arrived', id: `${session.id}:arrived`, tick: 4740, airportId: leg.to, quality,
  }
  await career.arrive(id, session.id, event, leg.goalIds)
  return { contractId: c.id, legId: leg.id, sessionId: session.id, event }
}

export async function flyOffer(
  career: Career, id: string, offerId: string, assignment: Assignment = { kind: 'rental' }, quality = true,
) {
  await career.accept(id, crypto.randomUUID(), offerId, assignment)
  const flown = await flyLeg(career, id, quality)
  return career.settle(id, flown.contractId, flown.legId)
}

/** 현재 공항에서 출발하는 첫 단일 구간 의뢰 */
export const single = (save: Save, kind: 'pax' | 'freight') =>
  save.pilot.airportId === 'gimpo' ? `${kind}:gimpo>jeju` : `${kind}:jeju>gimpo`

export async function flyPax(career: Career, id: string, times: number) {
  for (let i = 0; i < times; i++) {
    await flyOffer(career, id, single((await career.load())!, 'pax'))
  }
}

export async function buyFirstAircraft(career: Career, id: string) {
  await flyPax(career, id, 4)
  let save = (await career.load())!
  await career.buyHangar(id, crypto.randomUUID(), save.pilot.revision, 'gimpo')
  save = (await career.load())!
  await career.buyAirframe(id, crypto.randomUUID(), save.pilot.revision, 'hani12')
  return (await career.load())!
}
