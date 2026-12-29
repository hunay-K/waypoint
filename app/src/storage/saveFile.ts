import { goalIdsFor } from '../domain/contracts'
import { specOf } from '../aircraft/specs'
import { newAirframe } from '../domain/fleet'
import { balance, newSave } from '../domain/pilot'
import type {
  Airframe, AircraftId, Assignment, ContractRecord, Hangar, JobKind, PilotRecord, ReceiptRecord, TradeRecord,
} from '../domain/types'
import { AURORA, REGIONS, regionOf } from '../world/regions'

export interface LegacyLog {
  id: number; i: number; r: number; ok: boolean; fee: number; xp: number; rep: number; secs: number
  route: { from: string; to: string }
}
export interface LegacySave { credits: number; xp: number; rep: number; base: number | null; owned: number[]; serial: number; log: LegacyLog[] }

export interface SaveFile {
  format: 'waypoint-save'
  version: 2
  exportedMs: number
  pilot: PilotRecord
  hangar: Hangar | null
  airframes: readonly Airframe[]
  contracts: readonly ContractRecord[]
  receipts: readonly ReceiptRecord[]
  trades: readonly TradeRecord[]
  legacyRaw: string | null
}

export class SaveFileError extends Error {
  constructor(where: string) { super(`저장 파일을 읽을 수 없습니다. 문제가 있는 항목: ${where}`) }
}

// 파일은 신뢰하지 않는다. 아래 검사기는 확인한 값만 새 객체로 옮긴다.
type Raw = Record<string, unknown>
const check = (ok: boolean, where: string) => { if (!ok) throw new SaveFileError(where) }
const obj = (v: unknown, where: string) => { check(typeof v === 'object' && v !== null && !Array.isArray(v), where); return v as Raw }
const arr = (v: unknown, where: string, max = 100_000) => { check(Array.isArray(v) && v.length <= max, where); return v as unknown[] }
const int = (v: unknown, where: string, max = Number.MAX_SAFE_INTEGER, min = 0) => { check(Number.isSafeInteger(v) && (v as number) >= min && (v as number) <= max, where); return v as number }
const num = (v: unknown, where: string) => { check(Number.isFinite(v) && (v as number) >= 0, where); return v as number }
const bool = (v: unknown, where: string) => { check(typeof v === 'boolean', where); return v as boolean }
const str = (v: unknown, where: string) => { check(typeof v === 'string' && v.length > 0 && v.length <= 200, where); return v as string }
const oneOf = <T extends string>(v: unknown, options: readonly T[], where: string) => { check(options.includes(v as T), where); return v as T }
const nullable = <T>(v: unknown, parse: (v: unknown) => T) => (v === null ? null : parse(v))
const unique = (values: readonly unknown[], where: string) => check(new Set(values).size === values.length, where)

const SPECS = balance.aircraft.map(a => a.id as AircraftId)
const KINDS = balance.jobs.map(j => j.id as JobKind)
const airport = (v: unknown, where: string) => { const id = str(v, where); check(!!regionOf(id), where); return id }
const stop = (v: unknown, where: string) => (v === AURORA.id ? AURORA.id : airport(v, where))

export type ParsedSave = { version: 1; value: LegacySave } | { version: 2; value: SaveFile }

export function parseSaveFile(text: string): ParsedSave {
  let raw: unknown
  try { raw = JSON.parse(text) } catch { throw new SaveFileError('JSON 형식') }
  const file = obj(raw, '파일')
  if (file.version === 1) return { version: 1, value: parseLegacy(file) }
  check(file.version === 2 && file.format === 'waypoint-save', '버전')
  return { version: 2, value: parseV2(file) }
}

function parseLegacy(f: Raw): LegacySave {
  const base = nullable(f.base, v => int(v, '거점', REGIONS.length - 1))
  const owned = arr(f.owned, '보유 기체', balance.slots).map(v => int(v, '보유 기체', SPECS.length - 1))
  unique(owned, '중복 기체')
  check(base !== null || owned.length === 0, '거점 없는 기체')
  const log = arr(f.log, '비행 일지', 20).map(v => {
    const l = obj(v, '비행 일지')
    const i = int(l.i, '일지 의뢰', KINDS.length - 1)
    const r = int(l.r, '일지 지역', REGIONS.length - 1)
    const [from, to] = i > 1 ? [AURORA.id, AURORA.id] : REGIONS[r].airports.map(a => a.id)
    return {
      id: int(l.id, '일지 번호'), i, r, ok: bool(l.ok, '일지 결과'), fee: int(l.fee, '일지 운임'),
      xp: int(l.xp, '일지 XP'), rep: int(l.rep, '일지 평판'), secs: int(l.secs, '일지 시간'), route: { from, to },
    }
  })
  unique(log.map(l => l.id), '일지 번호')
  return { credits: int(f.credits, '잔액'), xp: int(f.xp, 'XP'), rep: int(f.rep, '평판'), base, owned, serial: int(f.serial, '운항 번호'), log }
}

/** 시제품 기록을 본편 형식으로 바꾼다. 없던 연료와 기체 위치는 초기 상태와 거점으로 채운다. */
export function fromLegacy(old: LegacySave, pilotId: string): Omit<SaveFile, 'format' | 'version' | 'exportedMs' | 'legacyRaw'> {
  const home = old.base === null ? null : REGIONS[old.base].airports[0].id
  const hangarId = home && crypto.randomUUID()
  const { pilot } = newSave(pilotId, Date.now())
  return {
    pilot: { ...pilot, credits: old.credits, xp: old.xp, reputation: old.rep, airportId: home ?? pilot.airportId, hangarId },
    hangar: hangarId && home ? { id: hangarId, pilotId, airportId: home, capacity: 3 } : null,
    airframes: old.owned.map(i => newAirframe(crypto.randomUUID(), SPECS[i], pilotId, hangarId!, home!)),
    contracts: [], receipts: [], trades: [],
  }
}

function parseV2(f: Raw): SaveFile {
  const p = obj(f.pilot, '조종사')
  const id = str(p.id, '조종사 ID')
  const mine = (v: unknown, where: string) => { check(v === id, where); return id }
  const pilot: PilotRecord = {
    id, revision: int(p.revision, '변경 번호'), credits: int(p.credits, '잔액'), xp: int(p.xp, 'XP'), reputation: int(p.reputation, '평판'),
    airportId: airport(p.airportId, '현재 공항'), hangarId: nullable(p.hangarId, v => str(v, '격납고 ID')),
    activeContractId: nullable(p.activeContractId, v => str(v, '진행 중 계약')),
    createdMs: num(p.createdMs, '생성 시각'), activatedMs: num(p.activatedMs, '선택 시각'),
  }
  const hangar = nullable(f.hangar, v => {
    const h = obj(v, '격납고')
    return { id: str(h.id, '격납고 ID'), pilotId: mine(h.pilotId, '격납고 소유자'), airportId: airport(h.airportId, '거점'), capacity: 3 } satisfies Hangar
  })
  check((hangar?.id ?? null) === pilot.hangarId, '격납고 연결')

  const airframes = arr(f.airframes, '기체', balance.slots).map((v): Airframe => {
    const a = obj(v, '기체')
    check(hangar !== null && a.hangarId === hangar.id, '기체 보관 위치')
    check(num(a.fuelKg, '연료') <= specOf(oneOf(a.spec, SPECS, '기종')).fuelCapacityKg, '연료 용량')
    return {
      id: str(a.id, '기체 ID'), spec: oneOf(a.spec, SPECS, '기종'), pilotId: mine(a.pilotId, '기체 소유자'), hangarId: hangar!.id,
      airportId: airport(a.airportId, '기체 위치'), purchaseCR: int(a.purchaseCR, '구매 원가'), fuelKg: num(a.fuelKg, '연료'),
      operatingSeconds: num(a.operatingSeconds, '사용 시간'), service: oneOf(a.service, ['ready', 'due', 'busy'], '정비 상태'),
    }
  })
  unique(airframes.map(a => a.id), '기체 ID')
  unique(airframes.map(a => a.spec), '중복 기종')

  const contracts = arr(f.contracts, '계약').map(v => parseContract(obj(v, '계약'), mine))
  unique(contracts.map(c => c.id), '계약 ID')
  const active = contracts.filter(c => !['settled', 'failed', 'cancelled'].includes(c.status))
  check(active.length <= 1 && (active[0]?.id ?? null) === pilot.activeContractId, '진행 중 계약')
  const assigned = active[0]?.assignment
  check(assigned?.kind !== 'owned' || airframes.some(a => a.id === assigned.airframeId), '배정 기체')

  const receipts = arr(f.receipts, '영수증').map((v): ReceiptRecord => {
    const r = obj(v, '영수증')
    const [owner, contractId, legId] = arr(r.key, '영수증 키', 3)
    check(contracts.some(c => c.id === contractId && c.legs.some(l => l.id === legId)), '영수증 계약')
    return {
      key: [mine(owner, '영수증 소유자'), contractId as string, legId as string],
      baseCR: int(r.baseCR, '기본 운임'), qualityCR: int(r.qualityCR, '우수 수당'), ownedCR: int(r.ownedCR, '소유 수당'),
      xp: int(r.xp, '영수증 XP'), reputation: int(r.reputation, '영수증 평판'), balanceAfterCR: int(r.balanceAfterCR, '영수증 잔액'),
      revision: int(r.revision, '영수증 변경 번호'), tick: int(r.tick, '영수증 틱'), settledMs: num(r.settledMs, '정산 시각'),
    }
  })
  unique(receipts.map(r => r.key.join('\n')), '중복 영수증')
  // 지나온 구간에만 영수증이 있어야 한다. 어긋나면 정산도 중단도 할 수 없는 계약이 된다.
  for (const c of contracts) {
    const done = c.status === 'settled' ? c.legs : c.legs.slice(0, c.activeIndex)
    const paid = receipts.filter(r => r.key[1] === c.id).map(r => r.key[2])
    check(paid.length === done.length && done.every(l => paid.includes(l.id)), '구간 정산 기록')
  }

  const trades = arr(f.trades, '거래').map((v): TradeRecord => {
    const t = obj(v, '거래')
    return {
      pilotId: mine(t.pilotId, '거래 소유자'), requestId: str(t.requestId, '거래 ID'),
      type: oneOf(t.type, ['buyHangar', 'buyAirframe', 'sellAirframe'], '거래 종류'), subject: str(t.subject, '거래 대상'),
      amountCR: int(t.amountCR, '거래 금액', Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER), balanceAfterCR: int(t.balanceAfterCR, '거래 후 잔액'),
      revision: int(t.revision, '거래 변경 번호'), tradedMs: num(t.tradedMs, '거래 시각'),
    }
  })
  unique(trades.map(t => t.requestId), '거래 ID')

  const legacyRaw = nullable(f.legacyRaw, v => {
    check(typeof v === 'string', '시제품 원문')
    check(parseSaveFile(v as string).version === 1, '시제품 원문')
    return v as string
  })
  return { format: 'waypoint-save', version: 2, exportedMs: num(f.exportedMs, '내보낸 시각'), pilot, hangar, airframes, contracts, receipts, trades, legacyRaw }
}

function parseContract(c: Raw, mine: (v: unknown, where: string) => string): ContractRecord {
  const legs = arr(c.legs, '구간', 10).map(v => {
    const l = obj(v, '구간')
    return {
      id: str(l.id, '구간 ID'), from: stop(l.from, '출발지'), to: stop(l.to, '도착지'), baseCR: int(l.baseCR, '구간 운임'),
      xp: int(l.xp, '구간 XP'), rep: int(l.rep, '구간 평판'), goalIds: arr(l.goalIds, '목표', 20).map(g => str(g, '목표')),
      dueSimSec: nullable(l.dueSimSec, v => num(v, '납기')),
    }
  })
  check(legs.length > 0, '구간')
  unique(legs.map(l => l.id), '구간 ID')
  const world = oneOf(c.world, ['earth', 'aurora'] as const, '계약 지역')
  const kind = oneOf(c.kind, KINDS, '의뢰 종류')
  check(legs.every(l => (l.from === AURORA.id) === (world === 'aurora') && (l.to === AURORA.id) === (world === 'aurora')), '계약 노선')
  check(legs.every(l => l.goalIds.join() === goalIdsFor(kind).join()), '목표')
  // 의뢰마다 정해진 지역과 기종이 있다. 어긋나면 실제 지역에 훈련이 생기거나 비행을 시작할 수 없다.
  const job = balance.jobs.find(j => j.id === kind)!
  check(job.world === world && job.spec === c.aircraft, '의뢰와 지역, 기종')
  check(world === 'aurora' || legs.every((l, i) => l.from !== l.to && regionOf(l.from) === regionOf(l.to) && (!i || legs[i - 1].to === l.from)), '계약 노선')
  const activeIndex = int(c.activeIndex, '현재 구간', legs.length - 1)
  const status = oneOf(c.status, ['accepted', 'flying', 'pending', 'between', 'settled', 'failed', 'cancelled'] as const, '계약 상태')
  const assignment = obj(c.assignment, '배정')
  const evidence = nullable(c.evidence, v => {
    const e = obj(v, '도착 기록')
    if (e.fuelKg !== undefined) check(num(e.fuelKg, '도착 연료') <= specOf(oneOf(c.aircraft, SPECS, '기종')).fuelCapacityKg, '도착 연료')
    return {
      legId: str(e.legId, '도착 구간'), eventId: str(e.eventId, '도착 사건'), tick: int(e.tick, '도착 틱'), quality: bool(e.quality, '우수 판정'),
      ...e.fuelKg === undefined ? {} : { fuelKg: num(e.fuelKg, '도착 연료') },
    }
  })
  check((status === 'pending') === (evidence !== null) && (!evidence || evidence.legId === legs[activeIndex].id), '도착 기록')
  return {
    id: str(c.id, '계약 ID'), pilotId: mine(c.pilotId, '계약 소유자'), world,
    kind, aircraft: oneOf(c.aircraft, SPECS, '계약 기종'),
    assignment: (oneOf(assignment.kind, ['rental', 'owned'], '배정') === 'rental'
      ? { kind: 'rental' } : { kind: 'owned', airframeId: str(assignment.airframeId, '배정 기체') }) satisfies Assignment,
    termsVersion: int(c.termsVersion, '가격 버전'), legs, activeIndex, weatherId: str(c.weatherId, '날씨'), status,
    qualityCR: int(c.qualityCR, '우수 수당'), ownedCR: int(c.ownedCR, '소유 수당'), evidence,
    closedMs: nullable(c.closedMs, v => num(v, '종료 시각')), closedRevision: nullable(c.closedRevision, v => int(v, '종료 변경 번호')),
    endTick: nullable(c.endTick, v => int(v, '종료 틱')), note: nullable(c.note, v => str(v, '종료 사유')),
  }
}
