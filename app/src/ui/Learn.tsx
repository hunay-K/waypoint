import { useSyncExternalStore } from 'react'
import type { Save } from '../domain/types'
import { CAREER, careerStep, careerText } from '../tutorial/guide'
import { LESSONS, type LessonId } from '../tutorial/lessons'
import { changeProgress, onProgress, progress } from '../tutorial/progress'

export const useProgress = () => useSyncExternalStore(onProgress, progress)

/** 교습과 경력 안내를 언제든 다시 여는 화면 */
export function Learn({ save, onLesson, onBoard }: { save: Save; onLesson(id: LessonId): void; onBoard(): void }) {
  const { passed, tips, guide } = useProgress()
  const next = LESSONS.find(l => !passed.includes(l.id))?.id, step = careerStep(save), at = CAREER.findIndex(s => s.id === step)
  return (
    <article className="sheet wide">
      <h1>튜토리얼</h1>
      <h2>비행 교습</h2>
      <p>하늬 12를 직접 조종하며 익힙니다. 합성 시험 비행장에서 하는 연습이라 돈과 경험치, 기록이 바뀌지 않습니다. 순서와 관계없이 고를 수 있습니다.</p>
      <ol className="lessons">
        {LESSONS.map(l => {
          const done = passed.includes(l.id)
          return (
            <li key={l.id}>
              <div><b>{l.name}</b><small>{l.about}</small></div>
              <span>{done ? '마침' : `약 ${l.minutes}분`}</span>
              <button className={l.id === next ? 'primary' : undefined} aria-label={`${l.name} ${done ? '다시 하기' : '수업 시작'}`} onClick={() => onLesson(l.id)}>{done ? '다시 하기' : '수업 시작'}</button>
            </li>)
        })}
      </ol>
      <h2>경력 안내</h2>
      <p>의뢰를 받아 첫 기체를 살 때까지, 메뉴 위쪽에 다음 할 일을 한 줄씩 알려 줍니다.</p>
      <ol className="milestones">
        {CAREER.map((s, i) => <li key={s.id} aria-current={i === at ? 'step' : undefined}>{s.name}{at < 0 || i < at ? <small>마침</small> : i === at && <small>지금</small>}</li>)}
      </ol>
      {step && <div className="actions">
        <button aria-pressed={guide} onClick={() => changeProgress({ guide: !guide, greeted: true })}>{guide ? '경력 안내 끄기' : '경력 안내 켜기'}</button>
        <button onClick={onBoard}>의뢰 게시판으로</button>
      </div>}
      <h2>첫 실지형 운항 안내</h2>
      <p>실제 지형으로 처음 비행할 때 탑승과 급유, 관제 응답, 배속, 조종 인수를 필요한 순간에 한 번씩 알립니다.</p>
      <div className="actions"><button disabled={!tips.length} onClick={() => changeProgress({ tips: [] })}>처음부터 다시 알리기</button>{!tips.length && <small>아직 보지 않은 안내부터 차례로 나옵니다.</small>}</div>
    </article>
  )
}

/** 처음 온 조종사에게만 한 번 권하고, 안내를 켰으면 다음 할 일을 보인다. */
export function Guide({ save, invite, onLesson }: { save: Save; invite: boolean; onLesson(id: LessonId): void }) {
  const { greeted, guide, passed } = useProgress(), step = careerStep(save)
  const text = guide && careerText(save)
  if (text) {
    return (
      <section className="guide" aria-label="경력 안내">
        <b>{CAREER.findIndex(s => s.id === step) + 1}/{CAREER.length}</b><span role="status">{text}</span>
        <button onClick={() => changeProgress({ guide: false })}>안내 그만 보기</button>
      </section>)
  }
  if (!invite || greeted || step !== 'accept' || passed.length) return null
  return (
    <section className="guide" aria-label="튜토리얼 권유">
      <span>처음이신가요? 3분 교습으로 조종석부터 익히고 떠날 수 있습니다. 나중에 ‘튜토리얼’에서 열어도 됩니다.</span>
      <button className="primary" onClick={() => { changeProgress({ greeted: true, guide: true }); onLesson('cockpit') }}>교습 시작</button>
      <button onClick={() => changeProgress({ greeted: true, guide: true })}>경력 안내만 켜기</button>
      <button onClick={() => changeProgress({ greeted: true })}>괜찮습니다</button>
    </section>
  )
}
