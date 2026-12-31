import { useLayoutEffect, useRef, useState } from 'react'
import { specOf } from '../aircraft/specs'
import { aircraft } from '../domain/pilot'
import type { Airframe } from '../domain/types'
import { canStartAt } from '../world/freeWorld'
import { airportName, REGIONS } from '../world/regions'
import { Globe } from './Globe'
import { Facts, Split } from './parts'
import { AssistPick, isTime, TimePick, WeatherPick } from './Preflight'
import { freeFuelKg, type FreeChoice } from './voyage'

const PICKED = 'picked'
const place = ({ from }: FreeChoice) => 'airportId' in from ? airportName(from.airportId)
  : `${from.latDeg >= 0 ? '북위' : '남위'} ${Math.abs(from.latDeg).toFixed(1)}°, ${from.lonDeg >= 0 ? '동경' : '서경'} ${Math.abs(from.lonDeg).toFixed(1)}°`

/** 자유비행을 어디서 어떤 조건으로 시작할지 고른다. 공항이면 활주로에서, 지도에서 고른 곳이면 공중에서 시작한다. */
export function FreePlanner({ airframe, base, busy, onStart, onClose }: {
  airframe: Airframe; base: string; busy: boolean; onStart(choice: FreeChoice): void; onClose(): void
}) {
  const spec = specOf(airframe.spec), { name } = aircraft(airframe.spec)
  const [choice, setChoice] = useState<FreeChoice>({ from: { airportId: base }, weather: 'clear', time: '11:00', assist: 'auto', fuelKg: Math.round(freeFuelKg(airframe.fuelKg, airframe.spec)) })
  const set = (patch: Partial<FreeChoice>) => setChoice(old => ({ ...old, ...patch }))
  const { from } = choice, air = !('airportId' in from), go = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => go.current?.focus({ preventScroll: true }), [])
  const block = isTime(choice.time) ? null : '출발 시각을 입력하세요.'
  return (
    <Split view="지도"
      list={<>
        <h1>{name} 자유비행</h1>
        <p className="hint">지도의 공항을 누르거나 빈 곳을 눌러 시작할 위치를 고르세요. 지구 어디에서나 시작할 수 있습니다.</p>
        <div className="filters">
          <label>출발 위치
            <select value={air ? PICKED : from.airportId} onChange={e => set({ from: { airportId: e.target.value } })}>
              {air && <option value={PICKED}>지도에서 고른 곳</option>}
              {REGIONS.map(r => <optgroup key={r.id} label={r.name}>{r.airports.map(a => <option key={a.id} value={a.id} disabled={!canStartAt(a.id)}>{a.name}{a.id === base ? ' (거점)' : ''}</option>)}</optgroup>)}
            </select>
          </label>
          <WeatherPick value={choice.weather} onChange={weather => set({ weather })} />
          <TimePick value={choice.time} onChange={time => set({ time })} />
        </div>
        <AssistPick value={choice.assist} auto="고른 방향과 고도를 지키며 앞의 산은 넘거나 돌아갑니다. 비행 중에 방향은 , .으로, 고도는 [ ]로 바꿉니다. 착륙은 직접 합니다." onChange={assist => set({ assist })} />
        <label className="fuel">연료 <b>{choice.fuelKg.toLocaleString('ko-KR')} kg</b>
          <input type="range" min={Math.ceil(spec.fuelCapacityKg / 10)} max={spec.fuelCapacityKg} value={choice.fuelKg} onChange={e => set({ fuelKg: +e.target.value })} />
        </label>
      </>}
      preview={<Globe here={base} route={air ? [] : [from.airportId]} picked={air ? [from.lonDeg, from.latDeg] : null}
        onAirport={id => { if (canStartAt(id)) set({ from: { airportId: id } }) }} onPick={([lonDeg, latDeg]) => set({ from: { lonDeg, latDeg } })} />}
      detail={<>
        <h2>{place(choice)}</h2>
        <Facts rows={[['시작', air ? '공중에서 시작' : '활주로에서 시작'], ['기체', name], ['연료', `${choice.fuelKg.toLocaleString('ko-KR')} / ${spec.fuelCapacityKg.toLocaleString('ko-KR')} kg`]]} />
        <p className="hint">기체의 복사본으로 비행합니다. 기체의 위치와 연료, 경력은 바뀌지 않습니다.</p>
        <div className="actions">
          <button ref={go} className="primary" disabled={busy || !!block} onClick={() => onStart(choice)}>비행 시작</button>
          <button onClick={onClose}>취소</button>
          {block && <span role="status">{block}</span>}
        </div>
      </>}
    />
  )
}
