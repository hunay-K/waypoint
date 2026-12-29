import { useState } from 'react'
import { listOffers } from '../domain/contracts'
import { aircraft, level, money } from '../domain/pilot'
import { withKeys } from '../input/keys'
import type { ContractRecord, ReceiptRecord, Save } from '../domain/types'
import { hasRealRoute } from '../world/routePlan'
import { airportName } from '../world/regions'
import { Confirm, Facts, type Screen } from './parts'
import { Preflight } from './Preflight'
import { contractStops, duration, jobName, jobText, roughly, routeText, SHAPE } from './text'
import type { RouteChoice } from './voyage'

export type Outcome =
  | { kind: 'paid'; receipt: ReceiptRecord; duplicate: boolean; contract: ContractRecord }
  | { kind: 'failed'; contract: ContractRecord }

/** 진행 중인 의뢰 하나를 상태에 맞게 보여 준다. 새 의뢰는 이 운항을 마친 뒤에 받는다. */
export function Operation({ career, save, busy, run, contract: c, onDepart, onPaid }: Screen & {
  contract: ContractRecord; onDepart(route: RouteChoice | null, aid?: boolean): void; onPaid(o: Outcome): void
}) {
  const [asking, setAsking] = useState(false)
  const [short, setShort] = useState(false)
  const leg = c.legs[c.activeIndex]
  const text = jobText(c.kind, leg.from)

  if (c.status === 'pending') {
    return (
      <article className="sheet">
        <h1>{airportName(leg.to)}에 도착했습니다</h1>
        <p>{jobName(c.kind)} 운임이 정산을 기다립니다. 창을 닫아도 이 기록은 남습니다.</p>
        <button className="primary" autoFocus disabled={busy} onClick={async () => {
          const paid = await run(() => career.settle(save.pilot.id, c.id, leg.id))
          if (paid) onPaid({ kind: 'paid', receipt: paid.receipt, duplicate: paid.duplicate, contract: c })
        }}>운임 받기</button>
      </article>
    )
  }

  const flying = c.status === 'flying'
  const training = c.world === 'aurora', real = training || hasRealRoute(leg.from, leg.to), urgent = leg.dueSimSec !== null
  return (
    <article className="sheet">
      <h1>{jobName(c.kind)}: {routeText(contractStops(c))}</h1>
      {c.legs.length > 1 && <p>{c.legs.length}구간 중 {c.activeIndex + 1}구간: {airportName(leg.from)}에서 {airportName(leg.to)}까지</p>}
      {flying && <p className="callout">진행 중인 비행이 있습니다. 저장된 지점이 있으면 그곳에서, 없으면 이 구간의 출발지에서 이어집니다.{save.session && ' 다른 창에서 비행하고 있다면 그 창의 조종은 잠깁니다.'}</p>}
      <Facts rows={[
        ['출발과 도착', routeText([leg.from, leg.to])],
        ['탑재', text.load],
        ['기체', `${aircraft(c.aircraft).name} ${c.assignment.kind === 'owned' ? '소유기' : '대여기'}`],
        ...urgent ? [['납기', `출발 준비부터 ${roughly(leg.dueSimSec!)}, 넘기면 우수 수당 없음`]] as [string, string][] : [],
        ...flying || (real && !short) ? []
          : [['날씨', '맑은 낮 (고정)'], ['예상 시간', `약 ${duration(text.seconds)} (1배속)`]] as [string, string][],
        ['이 구간 순수입', `${money(leg.baseCR + (c.assignment.kind === 'owned' ? c.ownedCR : 0))}, 우수 운항이면 +${money(c.qualityCR)}`],
      ]} />
      {!flying && real && !urgent && (
        <div className="actions" role="group" aria-label="비행 방식">
          <button aria-pressed={!short} onClick={() => setShort(false)}>{training ? '훈련 공역' : '실지형 운항'}</button>
          <button aria-pressed={short} onClick={() => setShort(true)}>단축 운항</button>
        </div>
      )}
      {!flying && real && !short ? <Preflight save={save} busy={busy} onDepart={choice => onDepart(choice)} /> : <>
        {!flying && <p className="hint">합성 풍경을 쓰는 시제품의 단축 코스로 비행합니다. 보수는 같습니다.</p>}
        <div className="actions">
          <button className="primary" autoFocus disabled={busy} onClick={() => onDepart(null)}>{flying ? '이어서 비행' : '보조 조종으로 출발'}</button>
          {!flying && <button disabled={busy} onClick={() => onDepart(null, false)}>직접 조종으로 출발</button>}
        </div>
        {!flying && <Keys />}
      </>}
      <button disabled={busy} onClick={() => setAsking(true)}>운항 중단</button>
      {asking && (
        <Confirm title="운항을 중단할까요?" action="운항 중단" busy={busy} onClose={() => setAsking(false)} onConfirm={async () => {
          await run(() => career.cancel(save.pilot.id, c.id))
          setAsking(false)
        }}>
          <CancelLoss save={save} contract={c} />
        </Confirm>
      )}
    </article>
  )
}

export function CancelLoss({ save, contract: c }: { save: Save; contract: ContractRecord }) {
  const left = c.legs.length - c.activeIndex
  return (
    <>
      <p>남은 {left}구간의 운임 {money(c.legs[c.activeIndex].baseCR * left)}과 수당을 받지 못합니다.{c.activeIndex > 0 && ' 이미 정산한 구간의 수입은 유지됩니다.'}</p>
      <p>중단 후 잔액은 {money(save.pilot.credits)}입니다.</p>
    </>
  )
}

export function Result({ save, outcome: o, busy, onRetry, onNext, onHangar }: Screen & {
  outcome: Outcome; onRetry(): void; onNext(): void; onHangar(): void
}) {
  const { pilot } = save
  if (o.kind === 'failed') {
    return (
      <article className="sheet">
        <h1>운항을 마치지 못했습니다</h1>
        <p>{o.contract.note}</p>
        <p>이 구간의 보상은 없습니다. 잔액 {money(pilot.credits)}과 경력은 그대로입니다.</p>
        <div className="actions">
          <button className="primary" autoFocus disabled={busy} onClick={onRetry}>다시 도전</button>
          <button onClick={onNext}>의뢰 게시판</button>
        </div>
      </article>
    )
  }
  const r = o.receipt
  const total = r.baseCR + r.qualityCR + r.ownedCR
  const open = (xp: number, reputation: number) => listOffers({ ...pilot, xp, reputation }).filter(x => !x.lock)
  const known = new Set(open(pilot.xp - r.xp, pilot.reputation - r.reputation).map(x => x.id))
  const opened = o.duplicate ? [] : open(pilot.xp, pilot.reputation).filter(x => !known.has(x.id))
  const more = save.contract?.id === o.contract.id
  return (
    <article className="sheet">
      <h1>{o.duplicate ? '이미 정산한 구간입니다' : `${money(total)}을 받았습니다`}</h1>
      {o.duplicate && <p className="callout">처음 정산할 때 {money(total)}을 받았습니다. 다시 지급하지 않습니다.</p>}
      <Facts rows={[
        ['기본 운임', money(r.baseCR)],
        ['우수 운항 수당', r.qualityCR ? money(r.qualityCR) : '없음'],
        ['소유 기체 수당', r.ownedCR ? money(r.ownedCR) : '없음'],
        ['경험치와 평판', `${r.xp} XP, 평판 ${r.reputation}`],
        ['현재 잔액', money(pilot.credits)],
        ['현재 경력', `레벨 ${level(pilot.xp)}, ${pilot.xp} XP, 평판 ${pilot.reputation}`],
      ]} />
      {opened.length > 0 && <p className="callout">새 의뢰가 열렸습니다: {[...new Set(opened.map(x => `${jobName(x.kind)}${x.shape === 'single' ? '' : ` ${SHAPE[x.shape]}`}`))].join(', ')}</p>}
      <div className="actions">
        <button className="primary" autoFocus onClick={onNext}>{more ? '다음 구간 준비' : '다음 의뢰'}</button>
        <button onClick={onHangar}>격납고</button>
      </div>
    </article>
  )
}

export function Keys() {
  return (
    <details>
      <summary>조작 키</summary>
      <Facts rows={([
        ['{KeyW}, {KeyS}', '출력 올리기, 내리기'], ['{ArrowDown}, {ArrowUp}', '기수 올리기, 내리기'], ['{ArrowLeft}, {ArrowRight}', '좌우 기울이기'], ['{KeyA}, {KeyD}', '방향 조절'],
        ['{KeyG}', '착륙 장치'], ['{KeyF}', '플랩'], ['{Space}', '지상 제동'], ['{KeyH}', '보조 조종 전환'], ['{KeyE}', '신호 응답'], ['{KeyT}', '배속'], ['{KeyP}', '일시 정지'],
      ] as const).map(([keys, what]) => [withKeys(keys), what])} />
    </details>
  )
}
