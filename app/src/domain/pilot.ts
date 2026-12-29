import balance from '../../../spec/balance.json'
import type { AircraftId, Save } from './types'

export { balance }

/** 규칙에 따라 거절한 요청. 저장 장애와 구분해 화면에 이유를 보여 준다. */
export class Rejection extends Error {
  constructor(readonly code: string, message: string) { super(message) }
}

export const level = (xp: number) => 1 + Math.floor(xp / balance.levelStepXP)
export const money = (cr: number) => `${cr.toLocaleString('ko-KR')} CR`
export const aircraft = (id: AircraftId) => balance.aircraft.find(a => a.id === id)!
export const jobFor = (id: AircraftId) => balance.jobs.find(j => j.spec === id)!
export const resaleCR = (purchaseCR: number) => Math.floor(purchaseCR * balance.resalePercent / 100)

export const newSave = (id: string, nowMs: number): Save => ({
  pilot: {
    id, revision: 0, credits: balance.startCR, xp: 0, reputation: 0, airportId: 'gimpo',
    hangarId: null, activeContractId: null, createdMs: nowMs, activatedMs: nowMs,
  },
  hangar: null, airframes: [], contract: null, session: null,
})

/** 조종사 기록을 바꾸고 변경 번호를 올린다. */
export const revise = (save: Save, patch: Partial<Save['pilot']>): Save =>
  ({ ...save, pilot: { ...save.pilot, ...patch, revision: save.pilot.revision + 1 } })

export function requireNoSession(save: Save) {
  if (save.session) throw new Rejection('in-flight', '비행이 진행 중입니다. 비행을 마치거나 중단한 뒤 다시 시도하세요.')
}
