import { specOf } from '../aircraft/specs'
import { legEstimate } from '../world/estimate'
import { AURORA, REGIONS, regionOf } from '../world/regions'
import { balance, level, Rejection, requireNoSession, revise } from './pilot'
import type {
  AircraftId, Assignment, ContractRecord, FlightEvent, JobKind, Pilot, ReceiptRecord, Save, World,
} from './types'

/** 구간마다 순서대로 지나야 하는 목표 수 */
const GOALS: Record<JobKind, number> = { pax: 2, freight: 2, survey: 3, control: 4, light: 3, assist: 4 }
const SHAPE_LEVEL = { single: 1, round: 2, via: 3, urgent: 4 }
/** 긴급 화물편의 납기는 예정 시간의 이 배수다. */
const DUE_TIMES = 1.3

export const goalIdsFor = (kind: JobKind) => Array.from({ length: GOALS[kind] }, (_, i) => `goal-${i + 1}`)

export interface Offer {
  id: string
  kind: JobKind
  world: World
  aircraft: AircraftId
  stops: readonly string[]
  shape: keyof typeof SHAPE_LEVEL
  goalIds: readonly string[]
  fee: number
  xp: number
  rep: number
  /** 1배속으로 한 구간을 나는 예상 시간. 훈련은 단축 코스의 시간을 화면에서 따로 적는다. */
  seconds: number
  /** 긴급 화물편의 납기. 다른 의뢰는 null */
  dueSimSec: number | null
  /** 아직 확인하지 않은 공항을 오가는 노선. 지도와 목록에는 남기고 수락은 막는다. */
  closed: boolean
  /** 모자란 XP와 평판, 필요한 레벨. 열린 의뢰는 null */
  lock: { xp: number; reputation: number; level: number } | null
}

/** last는 마지막으로 다닌 구간이다. 갈 수 있는 다른 곳이 있으면 같은 노선을 맨 아래로 내린다. */
export function listOffers(pilot: Pick<Pilot, 'airportId' | 'xp' | 'reputation'>, regions = REGIONS, last?: readonly [from: string, to: string]): Offer[] {
  const here = pilot.airportId, airports = regionOf(here, regions)?.airports ?? [], checked = (id: string) => airports.find(a => a.id === id)!.check !== 'pending'
  const again = (id: string) => !!last && last.includes(here) && last.includes(id)
  const others = airports.map(a => a.id).filter(id => id !== here).sort((a, b) => +again(a) - +again(b))
  const routes: [Offer['shape'], string[]][] = [
    ...others.map((b): [Offer['shape'], string[]] => ['single', [here, b]]),
    ...others.map((b): [Offer['shape'], string[]] => ['round', [here, b, here]]),
    // 경유편은 서로 다른 검수 공항 세 곳이 있어야 만든다.
    ...others.flatMap(b => others.filter(c => c !== b && [here, b, c].every(checked)).map((c): [Offer['shape'], string[]] => ['via', [here, b, c]])),
  ]
  const offer = (job: (typeof balance.jobs)[number], shape: Offer['shape'], stops: string[]): Offer => {
    const lock = {
      xp: Math.max(0, job.minXP - pilot.xp),
      reputation: Math.max(0, job.minRep - pilot.reputation),
      level: level(pilot.xp) < SHAPE_LEVEL[shape] ? SHAPE_LEVEL[shape] : 0,
    }
    const kind = job.id as JobKind, earth = job.world === 'earth', urgent = shape === 'urgent'
    const seconds = earth ? legEstimate(stops[0], stops[1], specOf(job.spec as AircraftId), 0, 0, regions).seconds : 0
    return {
      id: `${kind}${urgent ? '!' : ''}:${stops.join('>')}`, seconds, dueSimSec: urgent ? Math.round(seconds * DUE_TIMES) : null, closed: earth && !stops.every(checked), kind, world: job.world as World, aircraft: job.spec as AircraftId, stops, shape,
      goalIds: goalIdsFor(kind),
      fee: job.fee, xp: job.xp, rep: job.rep,
      lock: lock.xp || lock.reputation || lock.level ? lock : null,
    }
  }
  const civil = balance.jobs.filter(j => j.world === 'earth')
  const training = balance.jobs.filter(j => j.world === 'aurora')
  const freight = civil.find(j => j.id === 'freight')!
  // 직전 노선은 어떤 형태든 다른 목적지의 의뢰보다 뒤에 둔다.
  const flown = (o: Offer) => +(others.length > 1 && again(o.stops[1]))
  return [
    ...[...routes.flatMap(([shape, stops]) => civil.map(job => offer(job, shape, stops))), ...others.map(b => offer(freight, 'urgent', [here, b]))].sort((a, b) => flown(a) - flown(b)),
    ...training.map(job => offer(job, 'single', [AURORA.id, AURORA.id])),
  ]
}

const update = (save: Save, patch: Partial<ContractRecord>): Save =>
  ({ ...save, contract: { ...save.contract!, ...patch } })

const close = (save: Save, status: 'settled' | 'failed' | 'cancelled', nowMs: number, patch: Partial<ContractRecord> = {}): Save => {
  const next = revise(save, { activeContractId: null })
  return update({ ...next, session: null }, { ...patch, status, closedMs: nowMs, closedRevision: next.pilot.revision })
}

function active(save: Save, contractId?: string): ContractRecord {
  const c = save.contract
  if (!c || (contractId !== undefined && c.id !== contractId)) {
    throw new Rejection('no-contract', '진행 중인 의뢰가 아닙니다. 게시판을 새로 확인하세요.')
  }
  return c
}

/** 배정한 기체가 조종사 소유이고 출발지에 있는지 확인한다. */
function requireAssignment(save: Save, assignment: Assignment, spec: AircraftId, from: string) {
  if (assignment.kind === 'rental') return
  const a = save.airframes.find(a => a.id === assignment.airframeId)
  if (!a || a.pilotId !== save.pilot.id) throw new Rejection('not-owner', '보유한 기체가 아닙니다.')
  if (a.spec !== spec) throw new Rejection('wrong-aircraft', '이 의뢰에 맞는 기종이 아닙니다.')
  if (from !== AURORA.id && a.airportId !== from) {
    throw new Rejection('aircraft-away', '기체가 출발 공항에 없습니다. 대여기를 선택하거나 기체가 있는 공항으로 이동하세요.')
  }
}

export function accept(save: Save, contractId: string, offerId: string, assignment: Assignment, regions = REGIONS): Save {
  requireNoSession(save)
  if (save.contract) throw new Rejection('busy', '진행 중인 운항을 먼저 마치거나 중단하세요.')
  const offer = listOffers(save.pilot, regions).find(o => o.id === offerId)
  if (!offer) throw new Rejection('no-offer', '현재 공항에서 출발하는 의뢰가 아닙니다.')
  if (offer.closed) throw new Rejection('unverified', '아직 검수하지 않은 공항이라 이 노선의 의뢰를 받을 수 없습니다.')
  if (offer.lock) throw new Rejection('locked', '의뢰 자격이 부족합니다. 필요한 XP와 평판을 확인하세요.')
  requireAssignment(save, assignment, offer.aircraft, offer.stops[0])
  return {
    ...revise(save, { activeContractId: contractId }),
    contract: {
      id: contractId, pilotId: save.pilot.id, world: offer.world, kind: offer.kind, aircraft: offer.aircraft,
      assignment, termsVersion: balance.version, activeIndex: 0, weatherId: 'fixed-clear', status: 'accepted',
      legs: offer.stops.slice(1).map((to, i) => ({
        id: `leg-${i + 1}`, from: offer.stops[i], to, baseCR: offer.fee, xp: offer.xp, rep: offer.rep,
        goalIds: offer.goalIds, dueSimSec: offer.dueSimSec,
      })),
      qualityCR: balance.qualityCR, ownedCR: balance.ownedCR,
      evidence: null, closedMs: null, closedRevision: null, endTick: null, note: null,
    },
  }
}

/** 출발하거나 중단된 비행을 이어받는다. 새 세션 ID가 이전 창의 세션을 무효로 만든다. */
export function depart(save: Save, sessionId: string): Save {
  const c = active(save)
  if (save.session?.mode === 'free') requireNoSession(save)
  if (!['accepted', 'between', 'flying'].includes(c.status)) {
    throw new Rejection('not-ready', '정산을 마친 뒤 출발할 수 있습니다.')
  }
  const leg = c.legs[c.activeIndex]
  if (c.world === 'earth' && save.pilot.airportId !== leg.from) {
    throw new Rejection('away', '출발 공항에 있지 않습니다.')
  }
  requireAssignment(save, c.assignment, c.aircraft, leg.from)
  return {
    ...update(revise(save, {}), { status: 'flying' }),
    session: { pilotId: save.pilot.id, mode: 'career', id: sessionId, contractId: c.id, legId: leg.id },
  }
}

export function requireSession(save: Save, sessionId: string) {
  if (save.session?.id !== sessionId) {
    throw new Rejection('session-lost', '다른 창에서 이 운항을 이어받았거나 이미 끝난 비행입니다.')
  }
}

export function arrive(
  save: Save, sessionId: string, event: Extract<FlightEvent, { type: 'arrived' }>, goals: readonly string[], fuelKg?: number,
): Save {
  const c = active(save)
  if (c.status === 'pending' && c.evidence?.eventId === event.id) return save
  requireSession(save, sessionId)
  const leg = c.legs[c.activeIndex]
  if (goals.join() !== leg.goalIds.join()) throw new Rejection('goals', '목표를 순서대로 모두 지나지 않았습니다.')
  if (event.airportId !== leg.to) throw new Rejection('wrong-airport', '계약한 도착 공항이 아닙니다.')
  return {
    ...update(revise(save, {}), {
      status: 'pending', evidence: { legId: leg.id, eventId: event.id, tick: event.tick, quality: event.quality, ...fuelKg === undefined ? {} : { fuelKg } },
    }),
    session: null,
  }
}

export function fail(save: Save, sessionId: string, event: Extract<FlightEvent, { type: 'failed' }>, nowMs: number): Save {
  active(save)
  requireSession(save, sessionId)
  return close(save, 'failed', nowMs, { endTick: event.tick, note: event.reason })
}

export function cancel(save: Save, contractId: string, nowMs: number): Save {
  const c = active(save, contractId)
  if (c.status === 'pending') throw new Rejection('pending', '도착한 구간의 정산을 먼저 마쳐 주세요.')
  return close(save, 'cancelled', nowMs, { note: c.status === 'flying' ? '비행 중 중단했습니다.' : null })
}

export function settle(save: Save, contractId: string, legId: string, nowMs: number): { save: Save; receipt: ReceiptRecord } {
  const c = active(save, contractId)
  const leg = c.legs[c.activeIndex]
  const { evidence, assignment } = c
  if (c.status !== 'pending' || leg.id !== legId || evidence?.legId !== legId) {
    throw new Rejection('not-pending', '정산을 기다리는 구간이 아닙니다.')
  }
  const earth = c.world === 'earth'
  const plane = assignment.kind === 'owned'
    ? save.airframes.find(a => a.id === assignment.airframeId && a.pilotId === c.pilotId)
    : undefined
  const qualityCR = evidence.quality ? c.qualityCR : 0
  const ownedCR = plane ? c.ownedCR : 0
  const paid: Save = {
    ...save,
    pilot: {
      ...save.pilot,
      credits: save.pilot.credits + leg.baseCR + qualityCR + ownedCR,
      xp: save.pilot.xp + leg.xp,
      reputation: save.pilot.reputation + leg.rep,
      airportId: earth ? leg.to : save.pilot.airportId,
    },
    airframes: save.airframes.map(a => a !== plane ? a : {
      ...a, airportId: earth ? leg.to : a.airportId, operatingSeconds: a.operatingSeconds + evidence.tick / 60, fuelKg: evidence.fuelKg ?? a.fuelKg,
    }),
  }
  const last = c.activeIndex === c.legs.length - 1
  const next = last
    ? close(paid, 'settled', nowMs, { evidence: null })
    : update(revise(paid, {}), { status: 'between', activeIndex: c.activeIndex + 1, evidence: null })
  return {
    save: next,
    receipt: {
      key: [save.pilot.id, c.id, legId], baseCR: leg.baseCR, qualityCR, ownedCR, xp: leg.xp, reputation: leg.rep,
      balanceAfterCR: next.pilot.credits, revision: next.pilot.revision, tick: evidence.tick, settledMs: nowMs,
    },
  }
}
