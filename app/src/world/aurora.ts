import type { FlightEvent, JobKind, V3 } from '../domain/types'
import type { AircraftSpec } from '../aircraft/hani12'
import type { FlightConfig, World } from '../sim/host'
import { attitude } from '../sim/math'
import { createFlight, crossed, type Chart, type Environment, type Goal, type MissionView, type SimState } from '../sim/state'
import { flatEnvironment } from './testField'

/**
 * 오로라 훈련 공역. 지구 위에 있지 않은 가상의 평면이며 실제 장소나 자료를 쓰지 않는다.
 * 원점은 활주로 남쪽 끝의 중심이고 활주로는 북쪽으로 뻗는다. 목표는 빛나는 고리와 색이 있는 도형뿐이다.
 */
export type TrainingKind = Exclude<JobKind, 'pax' | 'freight'>
export interface TrainingPlan { kind: TrainingKind; goalIds: readonly string[] }
export interface TrainingState {
  /** 지금 목표의 구역 안에 있다. */
  inside: boolean
  /** 관측을 모은 양. 놓쳐도 지점마다 남는다. */
  progress01: number
  /** 지금 목표를 놓친 횟수 */
  misses: number
  /** 목표를 이룬 틱 */
  marks: readonly number[]
  stillTicks: number
  note: string
}

export const AURORA_SCENE = 'aurora'
export const AURORA_FIELD = { lengthM: 3000, widthM: 60 }
export const AURORA_WIND: FlightConfig['wind'] = { windEnuMps: [2, -2, 0], gustMps: 0.4 }
const EDGE_M = 40_000
const STILL_TICKS = 180, STILL_MPS = 0.5
/** 화물과 훈련의 우수 판정에 쓰는 접지 속력. ECONOMY_SYSTEM의 초기값이다. */
export const SOFT_LANDING_MPS = 5
const OBSERVE_TICKS = 10 * 60
const STEADY_ROLL = 15 * Math.PI / 180, STEADY_CLIMB_MPS = 4

export type Shape = 'triangle' | 'square' | 'circle' | 'diamond'
export interface TrainingGoal {
  name: string
  centerM: V3
  /** 판정 구역의 반지름과, 가운데 높이에서 위아래로 허용하는 폭 */
  zoneM: number
  tallM: number
  /** 고리의 반지름. 있으면 고리를 지나야 한다. */
  ringM?: number
  /** 고리를 지나는 방향 [동, 북] */
  course: readonly [number, number]
  /** 신호의 모양과 색. 색만으로 구분하지 않도록 둘을 함께 쓴다. */
  sign?: { shape: Shape; color: string }
}
interface Course { goals: readonly TrainingGoal[]; /** 활주로로 들어오는 쪽. 1은 동쪽, -1은 서쪽이다. */ side: 1 | -1 }

const N = [0, 1] as const, E = [1, 0] as const, S = [0, -1] as const, W = [-1, 0] as const
const spot = (name: string, centerM: V3, course: TrainingGoal['course'], shape?: Shape, color = ''): TrainingGoal => ({ name, centerM, zoneM: 900, tallM: 250, course, ...(shape ? { sign: { shape, color } } : {}) })
const ring = (name: string, centerM: V3, course: TrainingGoal['course']): TrainingGoal => ({ name, centerM, zoneM: 900, tallM: 900, ringM: 220, course })
export const COURSES: Record<TrainingKind, Course> = {
  survey: { side: -1, goals: [spot('상층 관측 1', [0, 7000, 700], N), spot('상층 관측 2', [-5500, 9500, 1000], W), spot('상층 관측 3', [-8000, 2500, 800], S)] },
  control: { side: 1, goals: [ring('점령 고리 1', [0, 6500, 500], N), ring('점령 고리 2', [4500, 10_000, 800], E), ring('점령 고리 3', [8000, 5500, 1000], S), ring('점령 고리 4', [6500, 0, 700], S)] },
  light: { side: -1, goals: [spot('주황 세모', [0, 8500, 500], N, 'triangle', '#ff9b4a'), spot('청록 네모', [-6500, 12_000, 500], W, 'square', '#4fd8cf'), spot('보라 동그라미', [-10_000, 3500, 500], S, 'circle', '#b48cff')] },
  assist: { side: 1, goals: [spot('첫째 호출', [0, 6500, 400], N, 'diamond', '#ffd24a'), spot('둘째 호출', [4500, 9500, 400], E, 'triangle', '#ff9b4a'), spot('셋째 호출', [7500, 4500, 400], S, 'square', '#4fd8cf'), spot('넷째 호출', [6000, -1500, 400], S, 'circle', '#b48cff')] },
}

const lead = (g: TrainingGoal, m: number): V3 => [g.centerM[0] - g.course[0] * m, g.centerM[1] - g.course[1] * m, g.centerM[2]]
/** 목표마다 진입점과 가운데, 그 뒤에 활주로로 들어오는 두 지점 */
const nav = ({ goals, side }: Course): (Goal & { name: string })[] => [
  ...goals.flatMap((g, i) => [
    { id: `lead-${i + 1}`, name: `${g.name} 진입`, centerM: lead(g, 2600), radiusM: 700 },
    { id: `nav-${i + 1}`, name: g.name, centerM: g.centerM, radiusM: 180 },
  ]),
  { id: 'base', name: '귀환', centerM: [side * 3500, -8500, 440], radiusM: 900 }, { id: 'final', name: '최종 접근', centerM: [0, -8800, 440], radiusM: 1000 },
]
const NAV = Object.fromEntries(Object.entries(COURSES).map(([kind, c]) => [kind, nav(c)])) as Record<TrainingKind, ReturnType<typeof nav>>

/** 가상 상대가 고리를 차지하는 시각. 기록을 견주는 데만 쓰고 보상과 판정에는 넣지 않는다. */
const RIVAL_TICKS = [85, 140, 190, 240].map(s => s * 60)
export function rivalScore(marks: readonly number[], tick: number) {
  const rival = RIVAL_TICKS.filter((t, i) => t <= tick && !(marks[i] <= t)).length
  return { mine: marks.filter((t, i) => t <= RIVAL_TICKS[i]).length, rival }
}

export function missionOf(s: SimState, { kind }: TrainingPlan): MissionView {
  const { goals } = COURSES[kind], t = s.training!, goal = goals[s.goalIndex] as TrainingGoal | undefined
  return {
    kind, done: s.goalIndex, total: goals.length, target: goal?.name ?? '활주로', inside: t.inside, progress01: t.progress01, misses: t.misses, sign: goal?.sign ?? null,
    steady: steady(s), note: t.note, action: t.inside && (kind === 'light' || kind === 'assist'), ...(kind === 'control' ? { score: rivalScore(t.marks, s.tick) } : {}),
  }
}
const steady = (s: SimState) => Math.abs(attitude(s.qBodyToLocal).rollRad) < STEADY_ROLL && Math.abs(s.velMps[2]) < STEADY_CLIMB_MPS

// {KeyE}는 화면에 보일 때 지정한 키의 이름으로 바뀐다.
const START: Record<TrainingKind, string> = {
  survey: '관측 구역에서 기체를 수평으로 두면 자료가 모입니다.', control: '빛나는 고리를 번호 순서대로 통과하세요.',
  light: '색 도형 위에서 {KeyE} 키를 새로 눌러 빛 표식을 남기세요.', assist: '구조팀의 호출이 뜨면 {KeyE} 키로 응답하세요.',
}

export function auroraWorld(config: FlightConfig, plan: TrainingPlan, spec: AircraftSpec): World {
  const { kind } = plan, { goals } = COURSES[kind], route = NAV[kind], { lengthM, widthM } = AURORA_FIELD
  const chart: Chart = {
    altitudeLabel: '고도 (훈련 기준면)', routeName: '훈련 비행', route, last: { name: '활주로', centerM: [0, 320, 0] }, now: null,
    runways: [{ from: [0, 0, 0], to: [0, lengthM, 0], widthM }], taxi: [], spanM: 14_000,
  }
  // 목표는 고리와 응답으로 판정하므로 비행 계산의 자동 통과 목록에는 넣지 않는다.
  const field: Environment = { ...flatEnvironment(config.wind, AURORA_FIELD), goals: [], nav: route, chart }
  return {
    env: s => ({ ...field, chart: { ...chart, mission: missionOf(s, plan) } }),
    create: () => { const s = createFlight(spec, config.start, field).state; return { ...s, training: { inside: false, progress01: 0, misses: 0, marks: [], stillTicks: 0, note: START[kind] } } },
    after(before, next, input) {
      const s: SimState = { ...next }, events: FlightEvent[] = [], { tick } = s
      const t: TrainingState = s.training = { ...s.training! }
      const goal = goals[s.goalIndex] as TrainingGoal | undefined, pressed = input.edges.includes('ops:respond')
      const fail = (id: string, reason: string) => { events.push({ type: 'failed', id: `${id}:${tick}`, tick, reason }); s.ended = true }
      if (Math.hypot(s.posM[0], s.posM[1]) > EDGE_M) { fail('outside', '훈련 공역을 벗어났습니다.'); return { next: s, events } }

      if (goal) {
        const was = t.inside
        t.inside = !s.onGround && Math.hypot(s.posM[0] - goal.centerM[0], s.posM[1] - goal.centerM[1]) < goal.zoneM && Math.abs(s.posM[2] - goal.centerM[2]) < goal.tallM
        if (t.inside && !was) t.note = kind === 'light' ? `${goal.name} 신호 위입니다. {KeyE} 키를 새로 눌러 표식을 남기세요.` : kind === 'assist' ? `${goal.name}입니다. {KeyE} 키로 응답하세요.` : kind === 'survey' ? '관측을 시작했습니다. 수평을 유지하세요.' : t.note
        if (kind === 'survey' && t.inside && steady(s)) t.progress01 = Math.min(1, t.progress01 + 1 / OBSERVE_TICKS)
        const done = kind === 'survey' ? t.progress01 >= 1 - 1e-9 : kind === 'control' ? crossed(before.posM, s.posM, { id: '', centerM: goal.centerM, radiusM: goal.ringM! }) : t.inside && pressed
        if (done) {
          events.push({ type: 'goal', id: `goal:${plan.goalIds[s.goalIndex]}`, tick, goalId: plan.goalIds[s.goalIndex] })
          s.goalIndex++
          Object.assign(t, { inside: false, progress01: 0, misses: 0, marks: [...t.marks, tick] })
          const left = goals.length - s.goalIndex
          t.note = `${goal.name} 완료. ${left ? `남은 목표 ${left}곳` : '활주로로 돌아가 착륙하세요.'}`
          // 구역을 곧게 벗어나도록 가운데를 지난 뒤에 다음 진입점으로 향한다. 이미 지났으면 바로 넘어간다.
          s.assist = { ...s.assist, navIndex: Math.max(s.assist.navIndex, s.goalIndex * 2) }
        } else if (was && !t.inside) {
          t.misses++
          if (kind === 'assist' && t.misses > 1) { fail('missed', '같은 호출을 두 번 놓쳤습니다.'); return { next: s, events } }
          t.note = kind === 'assist' ? `${goal.name}에 응답하지 못했습니다. 한 번 더 호출합니다.` : kind === 'survey' ? `${goal.name}의 자료가 모자랍니다. 다시 지나가면 이어서 모읍니다.` : `${goal.name}을 놓쳤습니다. 같은 목표로 다시 들어갑니다.`
          s.assist = { ...s.assist, navIndex: s.goalIndex * 2 }
        } else if (pressed && kind === 'light') t.note = '신호 구역 밖에서 눌렀습니다. 도형 위에서 새로 누르세요.'
      }

      // ── 도착. 목표를 모두 이루고 활주로 위에 3초 동안 서 있어야 한다.
      const parked = !goal && s.onGround && s.landings.length > 0 && Math.hypot(...s.velMps) < STILL_MPS && Math.abs(s.posM[0]) < widthM / 2 && s.posM[1] > 0 && s.posM[1] < lengthM
      t.stillTicks = parked ? t.stillTicks + 1 : 0
      if (t.stillTicks >= STILL_TICKS) {
        events.push({ type: 'arrived', id: `${config.sessionId}:arrived`, tick, airportId: 'aurora', quality: s.landings.at(-1)!.peakMps <= SOFT_LANDING_MPS })
        s.ended = true
      } else if (goal && s.onGround && s.landings.length && !before.onGround) t.note = '아직 목표가 남았습니다. 다시 이륙해 이어 가세요.'
      return { next: s, events }
    },
  }
}
