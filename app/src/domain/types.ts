import type { Airframe, Contract, Hangar, Pilot, Receipt, Session } from '../../../spec/contracts'

export type * from '../../../spec/contracts'

export interface PilotRecord extends Pilot {
  activeContractId: string | null
  createdMs: number
  /** 가장 최근에 선택한 조종사가 현재 조종사다. */
  activatedMs: number
}

/** 정산에 필요한 도착 증거. 금액은 담지 않는다. */
export interface Evidence {
  legId: string; eventId: string; tick: number; quality: boolean
  /** 도착할 때 남은 연료. 연료를 계산하지 않는 단축 운항에는 없다. */
  fuelKg?: number
}

export interface ContractRecord extends Contract {
  /** 수락 시점에 고정한 수당 */
  qualityCR: number
  ownedCR: number
  evidence: Evidence | null
  closedMs: number | null
  closedRevision: number | null
  endTick: number | null
  /** 비행 중 끝난 사유. 있으면 일지에 미완료로 표시한다. */
  note: string | null
}

export type SessionRecord = Session & { pilotId: string }
export interface ReceiptRecord extends Receipt { settledMs: number }

export interface TradeRecord {
  pilotId: string
  requestId: string
  type: 'buyHangar' | 'buyAirframe' | 'sellAirframe'
  subject: string
  amountCR: number
  balanceAfterCR: number
  revision: number
  tradedMs: number
}

/** 한 조종사의 현재 상태. 모든 규칙은 이 값을 받아 새 값을 돌려준다. */
export interface Save {
  pilot: PilotRecord
  hangar: Hangar | null
  airframes: readonly Airframe[]
  contract: ContractRecord | null
  session: SessionRecord | null
}
