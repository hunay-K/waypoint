import { AURORA_FIELD, COURSES, type Shape, type TrainingKind } from '../world/aurora'

/** 신호의 모양. 색만으로 구분하지 않도록 언제나 모양과 함께 그린다. */
const OUTLINE: Record<Shape, string> = { triangle: 'M0-1.15L1 .75H-1Z', square: 'M-.85-.85H.85V.85H-.85Z', diamond: 'M0-1.15L1 0 0 1.15-1 0Z', circle: 'M-1 0A1 1 0 0 1 1 0 1 1 0 0 1-1 0Z' }
export const Sign = ({ sign, size = 1 }: { sign: { shape: Shape; color: string }; size?: number }) => <path d={OUTLINE[sign.shape]} fill={sign.color} transform={`scale(${size})`} />

/** 오로라 훈련의 목표 배치. 가상의 공역이므로 지구본에 놓지 않는다. */
export function CourseMap({ kind }: { kind: TrainingKind }) {
  const { goals } = COURSES[kind], km = goals.map(g => [g.centerM[0] / 1000, -g.centerM[1] / 1000] as const)
  const [xs, ys] = [[0, ...km.map(p => p[0])], [0, -AURORA_FIELD.lengthM / 1000, ...km.map(p => p[1])]]
  const [left, top] = [Math.min(...xs) - 3, Math.min(...ys) - 3], [w, h] = [Math.max(...xs) + 5.5 - left, Math.max(...ys) + 3 - top]
  return (
    <figure className="course">
      <svg viewBox={`${left} ${top} ${w} ${h}`} role="img" aria-label={`훈련 목표 ${goals.map((g, i) => `${i + 1}번 ${g.name}`).join(', ')}`}>
        <path className="trail" d={`M0 ${-AURORA_FIELD.lengthM / 1000}L${km.map(p => p.join(' ')).join('L')}L0 0`} />
        <path className="strip-line" d={`M0 0V${-AURORA_FIELD.lengthM / 1000}`} />
        <text x={0.4} y={0.2}>활주로</text>
        {goals.map((g, i) => (
          <g key={g.name} transform={`translate(${km[i].join(' ')})`}>
            {g.sign ? <Sign sign={g.sign} size={0.62} /> : <circle r={0.55} className={g.ringM ? 'ring' : 'zone'} />}
            <text x={0.95} y={-0.05}>{i + 1}. {g.name}</text><text x={0.95} y={0.6} className="dim">고도 {g.centerM[2]} m</text>
          </g>))}
      </svg>
      <figcaption>오로라 훈련 공역<small>지구 위에 있지 않은 가상의 훈련입니다. 실제 장소나 자료를 쓰지 않습니다.</small></figcaption>
    </figure>
  )
}
