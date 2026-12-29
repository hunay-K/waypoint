import * as contracts from '../domain/contracts'
import * as fleet from '../domain/fleet'
import { newSave, Rejection } from '../domain/pilot'
import type {
  Airframe, AircraftId, Assignment, ContractRecord, FlightEvent, Hangar, PilotRecord, ReceiptRecord, Save, SessionRecord,
  TradeRecord,
} from '../domain/types'
import { request, transact, type Stores } from './db'
import { fromLegacy, parseSaveFile, type LegacyLog, type SaveFile } from './saveFile'

export interface Snapshot { tick: number; state: unknown }
interface SnapshotRecord extends Snapshot { pilotId: string; kind: 'flight'; contractId: string; legId: string }
interface LegacyRecord { pilotId: string; kind: 'legacy'; raw: string; log: LegacyLog[] }

export interface JournalEntry {
  id: string
  jobIndex: number
  from: string
  to: string
  seconds: number
  endedMs: number | null
  receipt: ReceiptRecord | null
  note: string | null
  /** 시제품에서 옮긴 기록. 새 보상을 만들지 않는다. */
  legacy: { ok: boolean; feeCR: number } | null
}

export interface Arrival { sessionId: string; event: Extract<FlightEvent, { type: 'arrived' }>; goals: readonly string[]; fuelKg?: number }

export type Career = ReturnType<typeof createCareer>

const JOB_ORDER = ['pax', 'freight', 'survey', 'control', 'light', 'assist']
const all = (pilotId: string) => IDBKeyRange.bound([pilotId], [pilotId, []])

/** onCommit은 기록이 확정된 뒤에만 부른다. 화면은 이때 다른 창에 변경을 알린다. */
export function createCareer(db: IDBDatabase, onCommit: () => void = () => {}) {
  const read = <T>(body: (s: Stores) => Promise<T>) => transact(db, 'readonly', body)
  const write = async <T>(body: (s: Stores) => Promise<T>) => {
    const value = await transact(db, 'readwrite', body)
    onCommit()
    return value
  }
  const get = <T>(s: Stores, store: Parameters<Stores>[0], key: IDBValidKey) =>
    request(s(store).get(key)) as Promise<T | undefined>
  const list = <T>(s: Stores, store: Parameters<Stores>[0], pilotId: string) =>
    request(s(store).getAll(all(pilotId))) as Promise<T[]>

  async function readSave(s: Stores, pilotId: string): Promise<Save> {
    const pilot = await get<PilotRecord>(s, 'pilots', pilotId)
    if (!pilot) throw new Rejection('no-pilot', '조종사 기록을 찾을 수 없습니다.')
    const [hangar, airframes, contract, session] = await Promise.all([
      pilot.hangarId ? get<Hangar>(s, 'hangars', [pilotId, pilot.hangarId]) : undefined,
      list<Airframe>(s, 'airframes', pilotId),
      pilot.activeContractId ? get<ContractRecord>(s, 'contracts', [pilotId, pilot.activeContractId]) : undefined,
      get<SessionRecord>(s, 'sessions', pilotId),
    ])
    return { pilot, hangar: hangar ?? null, airframes, contract: contract ?? null, session: session ?? null }
  }

  function writeSave(s: Stores, before: Save, after: Save) {
    const id = after.pilot.id
    s('pilots').put(after.pilot)
    if (after.hangar) s('hangars').put(after.hangar)
    if (after.contract) s('contracts').put(after.contract)
    for (const a of after.airframes) s('airframes').put(a)
    for (const a of before.airframes) {
      if (!after.airframes.some(x => x.id === a.id)) s('airframes').delete([id, a.id])
    }
    if (after.session) s('sessions').put(after.session)
    else s('sessions').delete(id)
    if (after.contract?.status !== 'flying') s('snapshots').delete([id, 'flight'])
  }

  /** 최신 기록을 트랜잭션 안에서 다시 읽고 규칙을 적용한다. */
  const change = (pilotId: string, rule: (save: Save) => Save) => write(async s => {
    const before = await readSave(s, pilotId)
    const after = rule(before)
    writeSave(s, before, after)
    return after
  })

  const trade = (
    pilotId: string, requestId: string, expectedRevision: number,
    type: TradeRecord['type'], subject: string, rule: (save: Save) => Save,
  ) => write(async s => {
    const prior = await get<TradeRecord>(s, 'trades', [pilotId, requestId])
    if (prior) return { trade: prior, duplicate: true }
    const before = await readSave(s, pilotId)
    const after = rule(before)
    if (before.pilot.revision !== expectedRevision) {
      throw new Rejection('stale', '다른 창에서 기록이 바뀌었습니다. 새 잔액을 확인하고 다시 진행하세요.')
    }
    const record: TradeRecord = {
      pilotId, requestId, type, subject, amountCR: after.pilot.credits - before.pilot.credits,
      balanceAfterCR: after.pilot.credits, revision: after.pilot.revision, tradedMs: Date.now(),
    }
    s('trades').add(record)
    writeSave(s, before, after)
    return { trade: record, duplicate: false }
  })

  const currentPilot = async (s: Stores) =>
    (await request(s('pilots').getAll()) as PilotRecord[]).sort((a, b) => b.activatedMs - a.activatedMs)[0]

  return {
    /** pilotId가 없으면 가장 최근에 선택한 조종사를 읽는다. */
    load: (pilotId?: string) => read(async s => {
      const id = pilotId ?? (await currentPilot(s))?.id
      return id ? readSave(s, id) : null
    }),

    pilots: () => read(async s => (await request(s('pilots').getAll()) as PilotRecord[]).sort((a, b) => b.activatedMs - a.activatedMs)),

    sessionOf: (pilotId: string) => read(async s => (await get<SessionRecord>(s, 'sessions', pilotId))?.id ?? null),

    /** 첫 실행. 이미 조종사가 있으면 만들지 않는다. */
    ensurePilot: () => write(async s => {
      const current = await currentPilot(s)
      if (current) return readSave(s, current.id)
      const save = newSave(crypto.randomUUID(), Date.now())
      s('pilots').add(save.pilot)
      return save
    }),

    createPilot: () => write(async s => {
      const current = await currentPilot(s)
      const save = newSave(crypto.randomUUID(), Math.max(Date.now(), (current?.activatedMs ?? 0) + 1))
      s('pilots').add(save.pilot)
      return save
    }),

    activate: (pilotId: string) => write(async s => {
      const [current, pilot] = [await currentPilot(s), await get<PilotRecord>(s, 'pilots', pilotId)]
      if (!pilot) throw new Rejection('no-pilot', '조종사 기록을 찾을 수 없습니다.')
      s('pilots').put({ ...pilot, activatedMs: Math.max(Date.now(), current.activatedMs + 1) })
    }),

    movePilot: (pilotId: string, airportId: string) => change(pilotId, save => fleet.movePilot(save, airportId)),

    accept: (pilotId: string, contractId: string, offerId: string, assignment: Assignment) =>
      change(pilotId, save => save.contract?.id === contractId ? save : contracts.accept(save, contractId, offerId, assignment)),

    /**
     * 출발 또는 이어서 비행. 같은 구간의 저장 지점이 있으면 함께 돌려준다.
     * 없으면 first가 만든 첫 지점을 출발 기록과 함께 저장한다. 화면이 열리기 전에 끊겨도 같은 비행으로 이어진다.
     */
    depart: (pilotId: string, first?: (save: Save, sessionId: string) => Snapshot) => write(async s => {
      const before = await readSave(s, pilotId)
      const after = contracts.depart(before, crypto.randomUUID())
      const session = after.session as Extract<SessionRecord, { mode: 'career' }>
      const snap = await get<SnapshotRecord>(s, 'snapshots', [pilotId, 'flight'])
      writeSave(s, before, after)
      const same = snap?.contractId === session.contractId && snap.legId === session.legId
      if (same) return { save: after, session, snapshot: { tick: snap.tick, state: snap.state } }
      const point = first?.(after, session.id) ?? null
      if (point) s('snapshots').put({ pilotId, kind: 'flight', contractId: session.contractId, legId: session.legId, ...point } satisfies SnapshotRecord)
      return { save: after, session, snapshot: point }
    }),

    /** release는 ‘저장 후 나가기’다. 지점을 남기고 세션 잠금을 푼다. */
    saveSnapshot: (pilotId: string, sessionId: string, snapshot: Snapshot, release = false) => write(async s => {
      const save = await readSave(s, pilotId)
      contracts.requireSession(save, sessionId)
      if (save.session?.mode !== 'career') return
      const { contractId, legId } = save.session
      s('snapshots').put({ pilotId, kind: 'flight', contractId, legId, ...snapshot } satisfies SnapshotRecord)
      if (release) s('sessions').delete(pilotId)
    }),

    arrive: (pilotId: string, sessionId: string, event: Arrival['event'], goals: readonly string[], fuelKg?: number) =>
      change(pilotId, save => contracts.arrive(save, sessionId, event, goals, fuelKg)),

    fail: (pilotId: string, sessionId: string, event: Extract<FlightEvent, { type: 'failed' }>) =>
      change(pilotId, save => contracts.fail(save, sessionId, event, Date.now())),

    cancel: (pilotId: string, contractId: string) => change(pilotId, save => contracts.cancel(save, contractId, Date.now())),

    /** 영수증을 먼저 찾고, 없을 때만 지급한다. 금액은 계약과 도착 증거로만 계산한다. */
    settle: (pilotId: string, contractId: string, legId: string) => write(async s => {
      const before = await readSave(s, pilotId)
      const prior = await get<ReceiptRecord>(s, 'receipts', [pilotId, contractId, legId])
      if (prior) return { receipt: prior, duplicate: true, save: before }
      const { save, receipt } = contracts.settle(before, contractId, legId, Date.now())
      s('receipts').add(receipt)
      writeSave(s, before, save)
      return { receipt, duplicate: false, save }
    }),

    buyHangar: (pilotId: string, requestId: string, revision: number, airportId: string) =>
      trade(pilotId, requestId, revision, 'buyHangar', airportId, save => fleet.buyHangar(save, crypto.randomUUID(), airportId)),
    buyAirframe: (pilotId: string, requestId: string, revision: number, spec: AircraftId) =>
      trade(pilotId, requestId, revision, 'buyAirframe', spec, save => fleet.buyAirframe(save, crypto.randomUUID(), spec)),
    sellAirframe: (pilotId: string, requestId: string, revision: number, airframeId: string) =>
      trade(pilotId, requestId, revision, 'sellAirframe', airframeId, save => fleet.sellAirframe(save, airframeId)),

    startFree: async (pilotId: string, airframeId: string) => {
      const save = await change(pilotId, save => fleet.startFree(save, airframeId, crypto.randomUUID()))
      return { save, session: save.session as Extract<SessionRecord, { mode: 'free' }> }
    },
    endFree: (pilotId: string, sessionId: string) => change(pilotId, save => fleet.endFree(save, sessionId)),

    journal: (pilotId: string) => read(async s => {
      const [receipts, records, legacy] = await Promise.all([
        list<ReceiptRecord>(s, 'receipts', pilotId),
        list<ContractRecord>(s, 'contracts', pilotId),
        get<LegacyRecord>(s, 'snapshots', [pilotId, 'legacy']),
      ])
      const byId = new Map(records.map(c => [c.id, c]))
      const row = (c: ContractRecord, legId: string) => {
        const leg = c.legs.find(l => l.id === legId)!
        return { id: `${c.id}/${legId}`, jobIndex: JOB_ORDER.indexOf(c.kind), from: leg.from, to: leg.to, legacy: null }
      }
      const entries: (JournalEntry & { revision: number })[] = [
        ...receipts.map(r => ({
          ...row(byId.get(r.key[1])!, r.key[2]), revision: r.revision, receipt: r, note: null,
          seconds: Math.round(r.tick / 60), endedMs: r.settledMs,
        })),
        ...records.filter(c => c.note).map(c => ({
          ...row(c, c.legs[c.activeIndex].id), revision: c.closedRevision!, receipt: null, note: c.note,
          seconds: Math.round((c.endTick ?? 0) / 60), endedMs: c.closedMs,
        })),
        ...(legacy?.log ?? []).map(l => ({
          id: `legacy/${l.id}`, revision: l.id - 1e9, jobIndex: l.i, ...l.route, seconds: l.secs, endedMs: null,
          receipt: null, note: l.ok ? null : '미완료', legacy: { ok: l.ok, feeCR: l.fee },
        })),
      ]
      return entries.sort((a, b) => b.revision - a.revision).map(({ revision: _, ...e }): JournalEntry => e)
    }),

    /** unsaved는 저장소가 거부한 도착 기록이다. 파일에는 정산 대기로 반영한다. */
    exportSave: (pilotId: string, unsaved?: Arrival) => read(async s => {
      let save = await readSave(s, pilotId)
      if (unsaved) save = contracts.arrive(save, unsaved.sessionId, unsaved.event, unsaved.goals, unsaved.fuelKg)
      const [records, receipts, trades, legacy] = await Promise.all([
        list<ContractRecord>(s, 'contracts', pilotId), list<ReceiptRecord>(s, 'receipts', pilotId),
        list<TradeRecord>(s, 'trades', pilotId), get<LegacyRecord>(s, 'snapshots', [pilotId, 'legacy']),
      ])
      const file: SaveFile = {
        format: 'waypoint-save', version: 2, exportedMs: Date.now(),
        pilot: save.pilot, hangar: save.hangar, airframes: save.airframes,
        contracts: records.map(c => c.id === save.contract?.id ? save.contract : c), receipts, trades,
        legacyRaw: legacy?.raw ?? null,
      }
      return JSON.stringify(file)
    }),

    /** 검사를 통과한 파일만 새 조종사로 추가한다. 기존 조종사의 기록과 금액은 건드리지 않는다. */
    importSave: async (text: string) => {
      const parsed = parseSaveFile(text)
      const pilotId = crypto.randomUUID()
      const legacy = parsed.version === 1 ? { raw: text, log: parsed.value.log }
        : parsed.value.legacyRaw ? { raw: parsed.value.legacyRaw, log: legacyLog(parsed.value.legacyRaw) } : null
      const file = parsed.version === 1 ? fromLegacy(parsed.value, pilotId) : parsed.value
      return write(async s => {
        const current = await currentPilot(s)
        s('pilots').add({ ...file.pilot, id: pilotId, activatedMs: Math.max(Date.now(), (current?.activatedMs ?? 0) + 1) })
        if (file.hangar) s('hangars').add({ ...file.hangar, pilotId })
        for (const a of file.airframes) s('airframes').add({ ...a, pilotId })
        // 파일에는 비행 지점이 없다. 비행 중이던 구간은 출발 전으로 되돌려 조건을 다시 고르게 한다.
        for (const c of file.contracts) s('contracts').add({ ...c, pilotId, status: c.status !== 'flying' ? c.status : c.activeIndex ? 'between' : 'accepted' })
        for (const r of file.receipts) s('receipts').add({ ...r, key: [pilotId, r.key[1], r.key[2]] })
        for (const t of file.trades) s('trades').add({ ...t, pilotId })
        if (legacy) s('snapshots').add({ pilotId, kind: 'legacy', ...legacy } satisfies LegacyRecord)
        return { pilotId, fromPrototype: parsed.version === 1 }
      })
    },
  }
}

function legacyLog(raw: string): LegacyLog[] {
  const parsed = parseSaveFile(raw)
  return parsed.version === 1 ? parsed.value.log : []
}
