import { boundName, withKeys } from '../input/keys'
import type { MissionView } from '../sim/state'
import { Sign } from './CourseMap'

const LABEL = { survey: '관측 진행', control: '점령', light: '빛 표식', assist: '호출 응답' } as Partial<Record<MissionView['kind'], string>>

/** 오로라 훈련의 현재 목표. 매 틱 바뀌는 계기와 달리 글로 읽을 수 있게 한다. */
export function MissionPanel({ mission: m, onRespond }: { mission: MissionView; onRespond(): void }) {
  return (
    <section className="ops mission" aria-label="훈련 임무" onMouseDown={e => e.preventDefault()}>
      <p className="mission-now">
        {m.sign && <svg viewBox="-1.3 -1.3 2.6 2.6" aria-hidden="true"><Sign sign={m.sign} /></svg>}
        <span><b>{m.target}</b><small>{LABEL[m.kind]} {m.done}/{m.total}</small></span>
      </p>
      {m.kind === 'survey' && m.done < m.total && <>
        <progress max={100} value={Math.round(m.progress01 * 100)} aria-label="이 지점의 관측 진행률" />
        <small>자료 {Math.round(m.progress01 * 100)}%, 기체 {m.steady ? '안정' : '흔들림: 수평을 맞추세요'}</small>
      </>}
      {m.score && <small>먼저 차지한 고리 {m.score.mine}곳, 가상 상대 {m.score.rival}곳. 기록 비교에만 씁니다.</small>}
      <p className="ops-last" role="status">{withKeys(m.note)}</p>
      {m.action && <button className="primary" onClick={onRespond}>{m.kind === 'light' ? '빛 표식 남기기' : '호출에 응답'} ({boundName('KeyE')})</button>}
    </section>
  )
}
