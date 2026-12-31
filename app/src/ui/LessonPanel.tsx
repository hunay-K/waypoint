import { boundName } from '../input/keys'
import type { LessonView } from '../tutorial/lessons'

/** 수업의 한 단계. ‘°’ 뒤에서 줄이 갈리지 않게 보이지 않는 글자로 잇는다. 지금 값은 비행 화면이 계기를 그릴 때 data-read에 채운다. */
export function LessonPanel({ name, view, onConfirm, onSkip, onLeave }: { name: string; view: Omit<LessonView, 'now'>; onConfirm(): void; onSkip(): void; onLeave(): void }) {
  return (
    <section className="ops lesson" aria-label="수업 안내" onMouseDown={e => e.preventDefault()}>
      <p className="ops-now"><b>{name} {view.index + 1}/{view.total}</b></p>
      <p className="lesson-say" role="status">{view.text.replaceAll('°', '°\u2060')}</p>
      <p className="lesson-now"><small>지금</small> <b data-read="lesson" /></p>
      {view.hint && <p className="ops-last" role="status">{view.hint}</p>}
      <div className="actions">
        {view.confirm && <button className="primary" onClick={onConfirm}>확인했습니다 ({boundName('KeyE')})</button>}
        <button onClick={onSkip}>이 단계 넘기기</button>
        <button onClick={onLeave}>수업 끝내기</button>
      </div>
    </section>
  )
}
