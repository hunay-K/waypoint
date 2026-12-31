import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { specOf } from '../aircraft/specs'
import { withKeys } from '../input/keys'
import type { Save } from '../domain/types'
import type { AssistMode } from '../sim/state'
import { FIXED, type FixedId } from '../weather/weather'
import { legEstimate } from '../world/estimate'
import { airportOf } from '../world/regions'
import type { TrainingKind } from '../world/aurora'
import { Facts } from './parts'
import { roughly, TRAINING_SEC } from './text'
import { CARGO_KG, defaultChoice, fuelNeedKg, loadBlock, localDate, localTime, payloadOf, startFuelKg, takeoffMassKg, utcAt, type RouteChoice } from './voyage'

const WEATHERS = [...(Object.keys(FIXED) as FixedId[]).map(id => [id, FIXED[id].name] as const), ['online', '온라인 (현재 날씨)'] as const]
const TRAFFIC = [['off', '끔'], ['low', '낮음'], ['normal', '보통']] as const
const kg = (n: number) => `${Math.round(n).toLocaleString('ko-KR')} kg`

export const WeatherPick = ({ value, onChange }: { value: RouteChoice['weather']; onChange(v: RouteChoice['weather']): void }) => (
  <label>날씨
    <select value={value} onChange={e => onChange(e.target.value as RouteChoice['weather'])}>{WEATHERS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
  </label>
)
export const TimePick = ({ value, onChange }: { value: string; onChange(v: string): void }) => (
  <label>출발 시각 (현지)<input type="time" required value={value} onChange={e => onChange(e.target.value)} /></label>
)
/** auto는 입문 보조가 이 비행에서 해 주는 일이다. */
export function AssistPick({ value, auto, onChange }: { value: AssistMode; auto: string; onChange(v: AssistMode): void }) {
  const rows = [['auto', '입문', `${auto} 언제든 인수할 수 있습니다.`], ['stable', '자세 안정', '입력을 놓으면 기울기를 되돌립니다. 항로는 직접 정합니다.'], ['manual', '직접 조종', '조종 입력이 조종면을 움직입니다. 빠를수록 조종간이 무거워집니다.']] as const
  return (
    <fieldset><legend>조종 보조</legend>
      {rows.map(([id, name, text]) => (
        <label key={id} className="check"><input type="radio" name="assist" checked={value === id} onChange={() => onChange(id)} /><span>{name}<small>{text}</small></span></label>))}
    </fieldset>
  )
}
export const isTime = (time: string) => /^\d\d:\d\d$/.test(time)

/** 날씨, 시각, 적재와 보조를 고르고 예상 중량과 도착 시각을 확인한다. 고를 때마다 출발할 수 있는지 다시 본다. */
export function Preflight({ save, busy, onDepart }: { save: Save; busy: boolean; onDepart(choice: RouteChoice): void }) {
  const c = save.contract!, leg = c.legs[c.activeIndex], spec = specOf(c.aircraft), training = c.world === 'aurora', startKg = startFuelKg(save)
  const [choice, setChoice] = useState<RouteChoice>(() => defaultChoice(save))
  const set = (patch: Partial<RouteChoice>) => setChoice(old => ({ ...old, ...patch }))
  // 출발 버튼에 초점을 주되 화면이 아래로 밀려 의뢰 내용이 가려지지 않게 한다. 그린 뒤에 주면 그사이 누른 Tab의 초점을 빼앗는다.
  const go = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => go.current?.focus({ preventScroll: true }), [])
  const frame = (block: string | null, label: string, children: ReactNode) => (
    <form className="preflight" onSubmit={e => { e.preventDefault(); if (!block) onDepart(choice) }}>
      {children}
      <div className="actions">
        <button ref={go} className="primary" disabled={busy || !!block}>{label}</button>
        {block && <span role="status">{block}</span>}
      </div>
    </form>
  )
  if (training) return frame(null, '훈련 시작', <>
    <AssistPick value={choice.assist} auto={withKeys('이륙과 목표 순회, 착륙을 보조가 조종합니다. {KeyE} 키 응답은 직접 합니다.')} onChange={assist => set({ assist })} />
    <Facts rows={[['예상 시간', `${roughly(TRAINING_SEC[c.kind as TrainingKind])} (1배속)`], ['연료', `${kg(startKg)} / ${kg(spec.fuelCapacityKg)}`]]} />
  </>)

  const payloadKg = payloadOf(c.kind, choice.cargoKg), estimate = legEstimate(leg.from, leg.to, spec, payloadKg), to = airportOf(leg.to)!, zone = airportOf(leg.from)!.timezone
  const arriveMs = isTime(choice.time) ? utcAt(zone, choice.time, Date.now()) + estimate.seconds * 1000 : null
  const block = loadBlock(leg, c.aircraft, payloadKg, choice.fuelKg) ?? (arriveMs === null ? '출발 시각을 입력하세요.' : null)
  return frame(block, '실지형으로 출발', <>
    <div className="filters">
      <WeatherPick value={choice.weather} onChange={weather => set({ weather })} />
      <TimePick value={choice.time} onChange={time => set({ time })} />
      <label>주변 항공기
        <select value={choice.traffic} onChange={e => set({ traffic: e.target.value as RouteChoice['traffic'] })}>{TRAFFIC.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
      </label>
      {c.kind === 'freight' && <label>화물
        <select value={choice.cargoKg} onChange={e => set({ cargoKg: +e.target.value })}>{CARGO_KG.map(v => <option key={v} value={v}>{kg(v)}</option>)}</select>
      </label>}
    </div>
    <AssistPick value={choice.assist} auto="지상 이동부터 착륙까지 보조가 조종합니다." onChange={assist => set({ assist })} />
    <label className="fuel">출발 연료 <b>{kg(choice.fuelKg)}</b>
      <input type="range" min={Math.ceil(startKg / 10) * 10} max={spec.fuelCapacityKg} step={10} value={choice.fuelKg} onChange={e => set({ fuelKg: +e.target.value })} />
      <small>기체에 남은 연료 {kg(startKg)}, 이 구간에 필요한 연료 {kg(fuelNeedKg(leg, c.aircraft, payloadKg))}</small>
    </label>
    <Facts rows={[
      ['예상 이륙 중량', `${kg(takeoffMassKg(c.aircraft, payloadKg, choice.fuelKg))} / ${kg(spec.maxMassKg)}`],
      ['예상 시간', `${roughly(estimate.seconds)} (1배속), 순항 구간은 4배속까지`],
      ['도착 예정', arriveMs === null ? '출발 시각을 입력하세요' : `${to.name} 현지 ${localDate(to.timezone, arriveMs)} ${localTime(to.timezone, arriveMs)}`],
    ]} />
  </>)
}
