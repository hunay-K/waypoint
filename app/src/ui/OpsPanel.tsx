import { boundName, withKeys } from '../input/keys'
import type { Message, Stage, TaskId } from '../ops/operation'
import { BOARDING, spentSec, taskProgress, unfinished } from '../ops/operation'
import type { SimState } from '../sim/state'
import { FIXED, type FixedId, type Weather } from '../weather/weather'
import { portOf } from '../world/airport/port'
import type { RoutePlan } from '../world/routePlan'
import { localDate, localTime } from './voyage'

/** 지상 서비스와 관제 창에 보일 값. 매 틱 바뀌는 상태에서 화면에 필요한 것만 뽑는다. */
export interface OpsView {
  stage: Stage
  tasks: { id: TaskId; name: string; percent: number | null }[]
  left: string[]
  messages: readonly Message[]
  guide: boolean | null
  /** 지금 지상 이동을 생략할 수 있으면 버튼 이름 */
  skip: string | null
  clock: string
  weather: string
  /** 긴급 화물편의 남은 납기(분). 지났으면 음수다. */
  dueMin: number | null
}
const TASKS = [['board', ''], ['fuel', '급유'], ['check', '기체 점검']] as const
const PRECIPITATION = { none: '', rain: ', 비', snow: ', 눈' }

const weatherName = (w: Weather) => {
  if (w.source === 'fixed') return `${FIXED[w.id.slice(6) as FixedId]?.name ?? '고정 날씨'} (고정)`
  const speed = Math.hypot(w.windEnuMps[0], w.windEnuMps[1])
  return `온라인${w.source === 'estimated' ? ' (일부 추정)' : ''}: 바람 ${speed.toFixed(0)} m/s, 가시거리 ${(w.visibilityM / 1000).toFixed(0)} km${PRECIPITATION[w.precipitation]}. 자료 ${new Date(w.validUtcMs).toISOString().slice(11, 16)} UTC, 상층 바람은 추정`
}

export function opsView(s: SimState, weather: Weather | null, { fromId, toId, kind = 'pax', dueSec }: Pick<RoutePlan, 'fromId' | 'toId' | 'kind' | 'dueSec'>): OpsView {
  const o = s.ops!, { stage } = o, port = portOf(stage === 'parked' || stage === 'servicing' || stage === 'ready' || stage === 'moving' ? fromId : toId)!
  const slow = Math.hypot(...s.velMps) < 20
  return {
    stage, tasks: TASKS.map(([id, name]) => ({ id, name: name || BOARDING[kind], percent: o.tasks[id] ? Math.round(taskProgress(o.tasks[id]) * 100) : null })),
    left: unfinished(o, kind), dueMin: dueSec ? Math.floor((dueSec - spentSec(o, s.tick)) / 60) : null, messages: o.messages, guide: o.taxi ? o.guide : null,
    skip: stage === 'ready' || stage === 'moving' ? '지상 이동 생략' : stage !== 'landed' || !slow ? null : o.ground === 'stopped' ? '출발 활주로로 이동' : o.touched ? '주기장 이동' : null,
    clock: `${port.name} 현지 ${localDate(port.timezone, s.simUtcMs)} ${localTime(port.timezone, s.simUtcMs)}`, weather: weather ? weatherName(weather) : '',
  }
}

export function OpsPanel({ view, tip, onOrder, onTip }: { view: OpsView; tip: string | null; onOrder(edge: string): void; onTip(): void }) {
  const { stage } = view, ask = view.messages.findLast(m => m.action), last = view.messages.at(-1)
  const waiting = stage === 'parked' || stage === 'servicing'
  return (
    <section className="ops" aria-label="지상 서비스와 관제" onMouseDown={e => e.preventDefault()}>
      <p className="ops-now"><b>{view.clock}</b><small>{view.weather}</small>{view.dueMin !== null && <small className={view.dueMin < 0 ? 'late' : undefined}>{view.dueMin < 0 ? '납기를 넘겼습니다. 기본 운임만 받습니다.' : `납기까지 ${view.dueMin}분`}</small>}</p>
      {tip && <div className="ops-tip"><p role="status">{withKeys(tip)}</p><button aria-label="안내 닫기" onClick={onTip}>×</button></div>}
      {waiting && <>
        <ul className="ops-tasks">
          {view.tasks.map(t => (
            <li key={t.id}>
              <span>{t.name}</span>
              {t.percent === null ? <button onClick={() => onOrder(`ops:${t.id}`)}>시작</button>
                : t.percent === 100 ? <b>완료</b> : <progress max={100} value={t.percent} aria-label={`${t.name} 진행`} />}
            </li>))}
        </ul>
        {view.tasks.some(t => t.percent === null)
          ? <button className="primary" onClick={() => view.tasks.forEach(t => { if (t.percent === null) onOrder(`ops:${t.id}`) })}>모두 시작</button>
          : <small>이동 전에 남은 준비: {view.left.join(', ')}</small>}
      </>}
      <p className="ops-last" role="status">{(ask ?? last)?.text}</p>
      {view.messages.length > 1 && (
        <details><summary>지난 알림 {view.messages.length - 1}건</summary>
          <ol>{view.messages.filter(m => m !== (ask ?? last)).toReversed().map(m => <li key={m.id}>{m.text}</li>)}</ol>
        </details>
      )}
      <div className="actions">
        {ask && <button className="primary" onClick={() => onOrder('ops:respond')}>{{ move: '이동 요청', guide: '안내선 표시', skip: view.skip ?? '지상 이동 생략' }[ask.action!]} ({boundName('KeyE')})</button>}
        {view.guide !== null && ask?.action !== 'guide' && <button onClick={() => onOrder('ops:guide')}>{view.guide ? '안내선 끄기' : '안내선 켜기'}</button>}
        {view.skip && ask?.action !== 'skip' && <button onClick={() => onOrder('ops:skip')}>{view.skip}</button>}
      </div>
    </section>
  )
}
