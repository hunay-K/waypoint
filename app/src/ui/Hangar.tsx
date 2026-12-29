import { useState } from 'react'
import { specOf } from '../aircraft/specs'
import { purchaseBlock } from '../domain/fleet'
import { aircraft, balance, money, resaleCR } from '../domain/pilot'
import type { AircraftId } from '../domain/types'
import { paintColor } from '../sim/v1View'
import { airportName, REGIONS } from '../world/regions'
import { FreePlanner } from './FreePlanner'
import { Apron, Confirm, Facts, Split, type Screen } from './parts'
import { duration, jobName, routeText } from './text'
import type { FreeChoice } from './voyage'

interface Deal { title: string; action: string; deltaCR: number; go(requestId: string): Promise<unknown> }

export function Hangar({ career, save, busy, run, focus, onFree, onTrial }: Screen & {
  focus: AircraftId | null; onFree(airframeId: string, choice: FreeChoice): void; onTrial(): void
}) {
  const { pilot, hangar, airframes, contract } = save
  const [selected, setSelected] = useState<AircraftId>(focus ?? airframes[0]?.spec ?? 'hani12')
  const [base, setBase] = useState(pilot.airportId)
  const [deal, setDeal] = useState<(Deal & { requestId: string }) | null>(null)
  const [planning, setPlanning] = useState(false)
  const ask = (d: Deal) => setDeal({ ...d, requestId: crypto.randomUUID() })
  const spec = aircraft(selected)
  const owned = airframes.find(a => a.spec === selected)
  const assigned = owned && contract?.assignment.kind === 'owned' && contract.assignment.airframeId === owned.id
  const block = purchaseBlock(save, selected)
  const short = spec.price - pilot.credits

  if (planning && owned) return <FreePlanner airframe={owned} base={hangar!.airportId} busy={busy} onStart={choice => onFree(owned.id, choice)} onClose={() => setPlanning(false)} />
  return (
    <>
      <Split
        list={<>
          <h1>{hangar ? `${airportName(hangar.airportId)} 격납고` : '격납고와 기체'}</h1>
          <p>{hangar ? `${hangar.capacity}자리 중 ${airframes.length}자리를 쓰고 있습니다.` : '격납고를 사면 기체를 세 대까지 보관할 수 있습니다.'}</p>
          <ul className="strips">
            {balance.aircraft.map(a => {
              const id = a.id as AircraftId
              const mine = airframes.find(x => x.spec === id)
              return (
                <li key={id}>
                  <button className="strip" aria-pressed={id === selected} autoFocus={id === focus} onClick={() => setSelected(id)} style={{ borderLeftColor: paintColor(a.legacy) }}>
                    <span><b>{a.name}</b><small>{jobName(balance.jobs.find(j => j.spec === id)!.id as never)}용</small></span>
                    <span className="fee">{mine ? '보유' : money(a.price)}<small>{mine ? airportName(mine.airportId) : ' '}</small></span>
                  </button>
                </li>
              )
            })}
          </ul>
          <div className="trial">
            <button onClick={onTrial}>시험 비행</button>
            <p className="hint">격납고가 없어도 하늬 12의 조종석과 비행을 연습할 수 있습니다. 경력에는 영향을 주지 않습니다.</p>
          </div>
        </>}
        preview={<Apron id={selected} />}
        detail={owned ? <>
          <h2>{spec.name}</h2>
          <Facts rows={[
            ['현재 위치', airportName(owned.airportId)],
            ['상태', assigned ? '운항에 배정됨' : '사용 가능'],
            ['정비', '정상 (무료)'],
            ['연료', `${Math.round(owned.fuelKg).toLocaleString('ko-KR')} / ${specOf(selected).fuelCapacityKg.toLocaleString('ko-KR')} kg`],
            ['다음 의뢰', assigned ? routeText([contract.legs[contract.activeIndex].from, contract.legs[contract.activeIndex].to]) : '없음'],
            ['사용 시간', duration(owned.operatingSeconds)],
            ['구매 원가', money(owned.purchaseCR)],
            ['매각 금액', money(resaleCR(owned.purchaseCR))],
          ]} />
          <div className="actions">
            <button className="primary" disabled={busy} onClick={() => setPlanning(true)}>자유비행</button>
            <button disabled={busy || assigned} onClick={() => ask({
              title: `${spec.name}를 매각할까요?`, action: '매각', deltaCR: resaleCR(owned.purchaseCR),
              go: id => career.sellAirframe(pilot.id, id, pilot.revision, owned.id),
            })}>매각</button>
          </div>
          <p className="hint">자유비행은 기체의 복사본으로 진행합니다. 위치와 연료, 경력은 바뀌지 않습니다.</p>
        </> : hangar ? <>
          <h2>{spec.name}</h2>
          <Facts rows={[['가격', money(spec.price)], ['구매 후 잔액', short > 0 ? `${money(short)} 부족` : money(-short)]]} />
          {block && <p className="callout">{block.message}</p>}
          <button className="primary" disabled={busy || !!block || short > 0} onClick={() => ask({
            title: `${spec.name}를 구매할까요?`, action: '구매', deltaCR: -spec.price,
            go: id => career.buyAirframe(pilot.id, id, pilot.revision, selected),
          })}>기체 구매</button>
          <p className="hint">소유한 기체로 의뢰를 마치면 구간마다 {money(balance.ownedCR)}을 더 받습니다.</p>
        </> : <>
          <h2>첫 거점 선택</h2>
          <label>격납고를 둘 공항
            <select value={base} onChange={e => setBase(e.target.value)}>
              {REGIONS.map(r => <optgroup key={r.id} label={r.name}>{r.airports.map(a => <option key={a.id} value={a.id} disabled={a.check === 'pending'}>{a.name}</option>)}</optgroup>)}
            </select>
          </label>
          <Facts rows={[
            ['격납고 가격', money(balance.hangarCR)],
            ['구매 후 잔액', pilot.credits < balance.hangarCR ? `${money(balance.hangarCR - pilot.credits)} 부족` : money(pilot.credits - balance.hangarCR)],
            ['보관 한도', `기체 ${balance.slots}대`],
          ]} />
          <button className="primary" disabled={busy || pilot.credits < balance.hangarCR} onClick={() => ask({
            title: `${airportName(base)} 격납고를 구매할까요?`, action: '구매', deltaCR: -balance.hangarCR,
            go: id => career.buyHangar(pilot.id, id, pilot.revision, base),
          })}>격납고 구매</button>
          <p className="hint">기체는 격납고를 구매한 뒤에 살 수 있습니다.</p>
        </>}
      />
      {deal && (
        <Confirm title={deal.title} action={deal.action} busy={busy} onClose={() => setDeal(null)} onConfirm={async () => {
          await run(() => deal.go(deal.requestId))
          setDeal(null)
        }}>
          <Facts rows={[
            [deal.deltaCR < 0 ? '가격' : '받는 금액', money(Math.abs(deal.deltaCR))],
            ['현재 잔액', money(pilot.credits)],
            ['거래 후 잔액', money(pilot.credits + deal.deltaCR)],
          ]} />
        </Confirm>
      )}
    </>
  )
}
