import { useEffect, useState } from 'react'
import { listOffers, type Offer } from '../domain/contracts'
import { nearestOpen } from '../domain/fleet'
import { aircraft, balance, money } from '../domain/pilot'
import type { Assignment } from '../domain/types'
import { paintColor } from '../sim/v1View'
import type { TrainingKind } from '../world/aurora'
import { legEstimate } from '../world/estimate'
import { airportName, REGIONS } from '../world/regions'
import { specOf } from '../aircraft/specs'
import { CourseMap } from './CourseMap'
import { Globe } from './Globe'
import { Facts, Split, type Screen } from './parts'
import { jobName, jobText, lockText, roughly, routeText, SHAPE, TRAINING_SEC } from './text'

export function Board({ career, save, busy, run }: Screen) {
  const { pilot } = save
  const [field, setField] = useState('all')
  const [openOnly, setOpenOnly] = useState(false)
  const [selected, setSelected] = useState('')
  const [airport, setAirport] = useState(pilot.airportId)
  const [last, setLast] = useState<readonly [string, string]>()
  useEffect(() => { career.journal(pilot.id).then(log => { const l = log.find(e => e.from !== 'aurora'); if (l) setLast([l.from, l.to]) }, () => {}) }, [career, pilot.id, pilot.revision])
  const offers = listOffers(pilot, REGIONS, last).filter(o => (field === 'all' || o.world === field) && (!openOnly || !(o.lock || o.closed)))
  const elsewhere = nearestOpen(pilot.airportId)
  const offer = offers.find(o => o.id === selected) ?? offers[0]

  const list = (
    <>
      <h1>운항 의뢰</h1>
      <div className="filters">
        <label>출발 공항
          <select value={airport} onChange={e => setAirport(e.target.value)}>
            {REGIONS.map(r => (
              <optgroup key={r.id} label={r.name}>
                {r.airports.map(a => <option key={a.id} value={a.id} disabled={a.check === 'pending'}>{a.name}{a.check === 'pending' ? ' (검수 중)' : ''}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        {airport !== pilot.airportId &&
          <button disabled={busy} onClick={() => run(() => career.movePilot(pilot.id, airport))}>무료로 이동</button>}
        <label>분야
          <select value={field} onChange={e => setField(e.target.value)}>
            <option value="all">전체</option><option value="earth">민간과 구호</option><option value="aurora">오로라 훈련</option>
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={openOnly} onChange={e => setOpenOnly(e.target.checked)} />수락 가능한 의뢰만</label>
      </div>
      {elsewhere && <p className="callout">이 공항에서는 받을 수 있는 민간 의뢰가 없습니다. 의뢰가 있는 가장 가까운 공항은 {elsewhere.name}입니다. <button disabled={busy} onClick={() => run(() => career.movePilot(pilot.id, elsewhere.id))}>그 공항으로 무료 이동</button></p>}
      <ul className="strips">
        {offers.map(o => (
          <li key={o.id}>
            <button className="strip" aria-pressed={o === offer} data-locked={!!o.lock || o.closed} onClick={() => setSelected(o.id)}
              style={{ borderLeftColor: paintColor(aircraft(o.aircraft).legacy) }}>
              <span><b>{jobName(o.kind)}</b> {o.world === 'earth' && SHAPE[o.shape]}<small>{o.closed ? '닫힘: 검수 중인 공항' : o.lock ? `잠김: ${lockText(o.lock)}` : routeText(o.stops)}</small></span>
              <span className="fee">{money(o.fee * (o.stops.length - 1))}<small>{aircraft(o.aircraft).name}</small></span>
            </button>
          </li>
        ))}
      </ul>
    </>
  )
  return (
    <Split list={list} view={offer?.world === 'aurora' ? '훈련 배치' : '지도'}
      preview={offer?.world === 'aurora' ? <CourseMap kind={offer.kind as TrainingKind} /> : <Globe here={pilot.airportId} route={offer?.stops ?? [pilot.airportId]} onAirport={setAirport} />}
      detail={offer ? <OfferDetail key={offer.id + pilot.airportId} {...{ career, save, busy, run, offer }} /> : <p>조건에 맞는 의뢰가 없습니다. 필터를 바꿔 보세요.</p>} />
  )
}

function OfferDetail({ career, save, busy, run, offer }: Omit<Screen, 'switchPilot'> & { offer: Offer }) {
  const text = jobText(offer.kind, offer.stops[0])
  const owned = save.airframes.find(a => a.spec === offer.aircraft)
  const usable = owned && (offer.world === 'aurora' || owned.airportId === offer.stops[0])
  const [useOwned, setUseOwned] = useState(!!usable)
  const legs = offer.stops.length - 1, earth = offer.world === 'earth', spec = specOf(offer.aircraft)
  const assignment: Assignment = useOwned && usable ? { kind: 'owned', airframeId: owned.id } : { kind: 'rental' }
  const name = aircraft(offer.aircraft).name
  return (
    <>
      <h2>{routeText(offer.stops)}</h2>
      <p>{text.summary}</p>
      <fieldset>
        <legend>배정 기체</legend>
        <label className="check"><input type="radio" name="plane" checked={assignment.kind === 'rental'} onChange={() => setUseOwned(false)} />{name} 대여기 (무료)</label>
        <label className="check"><input type="radio" name="plane" disabled={!usable} checked={assignment.kind === 'owned'} onChange={() => setUseOwned(true)} />
          {name} 소유기 {!owned ? '(보유하지 않음)' : usable ? `(+${money(balance.ownedCR)})` : `(${airportName(owned.airportId)}에 있음)`}
        </label>
      </fieldset>
      <Facts rows={[
        ['기본 운임', legs > 1 ? `${money(offer.fee)} × ${legs}구간` : money(offer.fee)],
        ['우수 운항 수당', `구간마다 ${money(balance.qualityCR)}`],
        ['경험치와 평판', `${offer.xp * legs} XP, 평판 ${offer.rep * legs}`],
        ...earth ? [['거리', `${legs > 1 ? '구간마다 ' : ''}${legEstimate(offer.stops[0], offer.stops[1], spec, 0).km} km`]] as [string, string][] : [],
        ['예상 시간', `${legs > 1 ? '구간마다 ' : ''}${earth ? roughly(offer.seconds) : roughly(TRAINING_SEC[offer.kind as TrainingKind])} (1배속)`],
        ...offer.dueSimSec ? [['납기', `출발 준비부터 ${roughly(offer.dueSimSec)}`]] as [string, string][] : [],
      ]} />
      {offer.dueSimSec && <p className="callout">납기를 넘겨도 기본 운임은 받지만 우수 운항 수당은 받지 못합니다. 관제 대기와 정지한 시간은 세지 않습니다.</p>}
      <p className="hint">우수 운항 수당은 {text.bonus}</p>
      <button className="primary" disabled={busy || !!offer.lock || offer.closed}
        onClick={() => run(() => career.accept(save.pilot.id, crypto.randomUUID(), offer.id, assignment))}>
        {offer.closed ? '검수 중인 공항' : offer.lock ? lockText(offer.lock) : '의뢰 수락'}
      </button>
    </>
  )
}
