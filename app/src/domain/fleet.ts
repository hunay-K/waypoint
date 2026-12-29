import { specOf } from '../aircraft/specs'
import { airportOf, distanceKm, REGIONS } from '../world/regions'
import { requireSession } from './contracts'
import { aircraft, balance, jobFor, money, Rejection, requireNoSession, resaleCR, revise } from './pilot'
import type { AircraftId, Airframe, Save } from './types'

export const newAirframe = (id: string, spec: AircraftId, pilotId: string, hangarId: string, airportId: string): Airframe => ({
  id, spec, pilotId, hangarId, airportId, purchaseCR: aircraft(spec).price,
  fuelKg: specOf(spec).fuelCapacityKg, operatingSeconds: 0, service: 'ready',
})

function requireChecked(airportId: string, regions: typeof REGIONS) {
  const check = airportOf(airportId, regions)?.check
  if (!check) throw new Rejection('airport', '등록되지 않은 공항입니다.')
  if (check === 'pending') throw new Rejection('unverified', '아직 검수하지 않은 공항입니다.')
}
/** 여기서 받을 수 있는 민간 의뢰가 없을 때 권할, 의뢰가 있는 가장 가까운 검수 공항. 여기에 의뢰가 있으면 null이다. */
export function nearestOpen(airportId: string, regions = REGIONS) {
  const open = regions.flatMap(r => { const checked = r.airports.filter(a => a.check !== 'pending'); return checked.length > 1 ? checked : [] })
  const here = airportOf(airportId, regions)!
  return open.includes(here) ? null : open.sort((a, b) => distanceKm(here.at, a.at) - distanceKm(here.at, b.at))[0] ?? null
}

function requireCredits(save: Save, price: number) {
  if (save.pilot.credits < price) throw new Rejection('credits', `${money(price - save.pilot.credits)} 부족합니다.`)
}

/** 살 수 없는 이유. 살 수 있으면 null. 화면과 거래가 같은 검사를 쓴다. */
export function purchaseBlock(save: Save, spec: AircraftId): Rejection | null {
  const job = jobFor(spec)
  if (!save.hangar) return new Rejection('no-hangar', '격납고를 먼저 구매하세요.')
  if (save.airframes.some(a => a.spec === spec)) return new Rejection('duplicate', '같은 기종을 이미 보유하고 있습니다.')
  if (save.pilot.xp < job.minXP || save.pilot.reputation < job.minRep) {
    return new Rejection('locked', `구매 자격이 부족합니다. ${job.minXP} XP와 평판 ${job.minRep}이 필요합니다.`)
  }
  if (save.airframes.length >= save.hangar.capacity) return new Rejection('full', '격납고에 빈 자리가 없습니다. 한 대를 매각하면 구매할 수 있습니다.')
  return null
}

export function buyHangar(save: Save, hangarId: string, airportId: string, regions = REGIONS): Save {
  requireNoSession(save)
  if (save.hangar) throw new Rejection('has-hangar', '이미 격납고가 있습니다.')
  requireChecked(airportId, regions)
  requireCredits(save, balance.hangarCR)
  return {
    ...revise(save, { credits: save.pilot.credits - balance.hangarCR, hangarId }),
    hangar: { id: hangarId, pilotId: save.pilot.id, airportId, capacity: 3 },
  }
}

export function buyAirframe(save: Save, airframeId: string, spec: AircraftId): Save {
  requireNoSession(save)
  const block = purchaseBlock(save, spec)
  if (block) throw block
  const { price } = aircraft(spec)
  requireCredits(save, price)
  const hangar = save.hangar!
  return {
    ...revise(save, { credits: save.pilot.credits - price }),
    airframes: [...save.airframes, newAirframe(airframeId, spec, save.pilot.id, hangar.id, hangar.airportId)],
  }
}

export function sellAirframe(save: Save, airframeId: string): Save {
  requireNoSession(save)
  const a = save.airframes.find(a => a.id === airframeId)
  if (!a) throw new Rejection('gone', '이미 매각된 기체입니다.')
  const { contract } = save
  if (contract?.assignment.kind === 'owned' && contract.assignment.airframeId === airframeId) {
    throw new Rejection('assigned', '진행 중인 운항에 배정한 기체는 매각할 수 없습니다.')
  }
  return {
    ...revise(save, { credits: save.pilot.credits + resaleCR(a.purchaseCR) }),
    airframes: save.airframes.filter(x => x !== a),
  }
}

export function movePilot(save: Save, airportId: string, regions = REGIONS): Save {
  requireNoSession(save)
  if (save.contract) throw new Rejection('busy', '진행 중인 운항을 마친 뒤 이동할 수 있습니다.')
  requireChecked(airportId, regions)
  return revise(save, { airportId })
}

/** 자유비행은 세션만 만든다. 조종사, 계약, 기체 기록에는 손대지 않는다. */
export function startFree(save: Save, airframeId: string, sessionId: string): Save {
  requireNoSession(save)
  if (!save.airframes.some(a => a.id === airframeId)) throw new Rejection('not-owner', '보유한 기체가 아닙니다.')
  return { ...save, session: { pilotId: save.pilot.id, mode: 'free', id: sessionId, airframeId, contractId: null } }
}

export function endFree(save: Save, sessionId: string): Save {
  if (!save.session) return save
  requireSession(save, sessionId)
  return { ...save, session: null }
}
