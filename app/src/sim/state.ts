import type { AircraftSpec } from '../aircraft/hani12'
import type { Traffic } from '../atc/traffic'
import type { Controls, Quat, V3 } from '../domain/types'
import type { JobKind } from '../domain/types'
import type { Operation } from '../ops/operation'
import type { WeatherState } from '../weather/weather'
import type { Shape, TrainingState } from '../world/aurora'
import { aerodynamics, densityAt, elevatorFor } from './aero'
import { add, clamp, fromAttitude, length, lookup, sub } from './math'
import { step } from './step'

/** altitudeM은 그 세계의 높이 기준면(시험장 0m, 실지형은 평균 해면)부터 잰다. */
export interface Surface { id: string; altitudeM: number; friction: number; water?: boolean }
export interface Goal {
  id: string
  name?: string
  /** 지역 좌표 */
  centerM: V3
  radiusM: number
  /**
   * 통과를 판정하는 방법. 없으면 두 틱의 이동 선분이 구에 닿는지 본다. leave와 enter는 높이와 관계없이 원을 벗어나거나 들어온 것,
   * pass는 원에 들어오거나 course 방향으로 옆을 지난 것이다.
   */
  rule?: 'leave' | 'enter' | 'pass'
  course?: V3
  /** 보조가 이 지점까지 유지할 고도와 속도 */
  altitudeM?: number
  speedMps?: number
}
/** 활주로에서 본 기체의 위치. 앞으로 along, 오른쪽으로 right만큼 떨어져 있다. */
export interface RunwayView { along: number; right: number; headingRad: number; lengthM: number; altitudeM: number }
/** 지상 이동 경로. limitM까지만 허가됐다. */
export interface TaxiView { points: readonly V3[]; alongM: readonly number[]; doneM: number; limitM: number }

export interface Place { name: string; centerM: V3 }
/** 계기와 화면이 보여 주는 길. 비행 계산은 읽지 않는다. */
export interface Chart {
  altitudeLabel: string
  routeName: string
  route: readonly (Goal & { name: string })[]
  /** 길을 다 지난 뒤의 목적지 */
  last: Place
  /** 지상에서 향하는 곳. 있으면 길보다 앞선다. */
  now: Place | null
  runways: readonly { from: V3; to: V3; widthM: number }[]
  taxi: readonly V3[]
  /** 지도에서 화면 높이에 담는 거리 */
  spanM: number
  mission?: MissionView
  /** 화물편의 무게와 상태 */
  cargo?: { kg: number; state: string }
}
/** 임무 전용 계기와 안내가 읽는 진행 상황 */
export interface MissionView {
  kind: JobKind
  done: number
  total: number
  target: string
  inside: boolean
  progress01: number
  steady: boolean
  misses: number
  sign: { shape: Shape; color: string } | null
  note: string
  /** E로 응답할 수 있다. */
  action: boolean
  /** 가상 상대와 견준 점령 수. 기록 비교에만 쓴다. */
  score?: { mine: number; rival: number }
}

/** 비행 계산이 바깥 세계에 묻는 것 전부. 지도나 화면을 직접 읽지 않는다. */
export interface Environment {
  windEnuMps: V3
  gustMps: number
  /** 젖거나 눈 쌓인 노면이면 1보다 작다. */
  grip01: number
  gravityMps2: number
  /** 그 위치의 위쪽과 기준면부터의 높이 */
  at(posM: V3): { up: V3; altitudeM: number }
  /** 자료가 없으면 null. 0m로 바꾸지 않는다. */
  surface(posM: V3): Surface | null
  /** 지면 자료를 나눠 받는 단위 */
  tileId(posM: V3): string
  /** 지면과 닿을 수 없는 높이면 false. 이때는 자료가 없어도 진행한다. */
  mayTouch(posM: V3, altitudeM: number): boolean
  goals: readonly Goal[]
  /** 보조가 따라가는 지점. 없으면 목표를 차례로 따라간다. */
  nav?: readonly Goal[]
  /** 입문 보조가 정해진 항로 대신 조종사가 고른 방향과 고도를 따라간다. */
  chosenCourse?: boolean
  /** 입문 보조가 이륙하고 착륙하는 활주로 */
  runway(posM: V3, use: 'departure' | 'arrival'): RunwayView
  taxi: TaxiView | null
  chart: Chart
}

export type AssistMode = 'auto' | 'stable' | 'manual'
export type Phase = 'parked' | 'taxi' | 'takeoff' | 'route' | 'final' | 'rollout' | 'stopped'
export interface Surfaces { elevator: number; aileron: number; rudder: number }

export interface AssistState {
  mode: AssistMode
  hdgOn: boolean
  altOn: boolean
  hdgRad: number
  altM: number
  pitchRad: number
  pitchInt: number
  climbInt: number
  speedInt: number
  phase: Phase
  navIndex: number
  /** 조종 주체가 바뀐 직후 이전 출력에서 넘어가는 중이면 남은 틱 */
  blend: { from: Surfaces; left: number } | null
}

export interface Landing { tick: number; lastTick: number; peakMps: number }
export interface Refusal { control: 'GEAR'; seq: number; reason: string }

export interface SimState {
  tick: number
  simUtcMs: number
  posM: V3
  qBodyToLocal: Quat
  velMps: V3
  omegaRadps: V3
  fuelKg: number
  payloadKg: number
  throttle01: number
  thrust01: number
  surfaces: Surfaces
  trim: number
  gearDown: boolean
  gear01: number
  flapTarget: number
  flap01: number
  brake01: number
  compressionM: readonly number[]
  onGround: boolean
  lastGroundTick: number
  landings: readonly Landing[]
  alphaRad: number
  airMps: V3
  stall: boolean
  assist: AssistState
  goalIndex: number
  gustEnuMps: V3
  rng: number
  acknowledgedSeq: number
  rejection: Refusal | null
  /** 비행이 끝났으면 더 진행하지 않는다. */
  ended: boolean
  /** 기체 아래 지면의 높이. 자료가 없으면 null이다. */
  groundM: number | null
  /** 지역 좌표의 원점(ECEF). 합성 시험장은 지구 위에 있지 않아 null이다. */
  originM: V3 | null
  /** 극점 둘레에서 북쪽 대신 쓰는 지역 좌표의 축(ECEF 방향). 다른 곳에서는 null이고 진북이 축이다. */
  axisM: V3 | null
  /** 이 자리에 기체를 내려놓을 차례. 지면 자료가 있어야 진행한다. */
  placing: { posM: V3; headingRad: number } | null
  /** 실지형 의뢰 비행에만 있다. */
  weather: WeatherState | null
  ops: Operation | null
  traffic: Traffic | null
  /** 오로라 훈련에만 있다. */
  training: TrainingState | null
}

export interface Start {
  place: 'runway' | 'air'
  assist: AssistMode
  payloadKg: number
  fuelKg: number
  seed: number
  altitudeM?: number
  speedMps?: number
  gearDown?: boolean
  startUtcMs?: number
}

export const massOf = (spec: AircraftSpec, s: Pick<SimState, 'fuelKg' | 'payloadKg'>) => spec.dryMassKg + s.payloadKg + s.fuelKg

/** 조종간은 놓고 출력과 장치는 지금 확인된 위치에 둔 입력. 창을 떠나거나 다시 연결할 때 쓴다. */
export const neutral = (s: SimState, sessionId: string): Controls => ({
  sessionId, seq: s.acknowledgedSeq, tick: s.tick, pitch: 0, roll: 0, yaw: 0, throttle01: s.throttle01, brake01: 0,
  flap01: s.flapTarget, gearDown: s.gearDown, trim: s.trim, edges: [],
})

/** 실을 수 있는 양인지 확인한다. 넘으면 이유를 던진다. */
export function requireLoad(spec: AircraftSpec, payloadKg: number, fuelKg: number) {
  if (!(payloadKg >= 0 && payloadKg <= spec.payloadLimitKg)) throw new Error(`적재량은 0~${spec.payloadLimitKg}kg이어야 합니다.`)
  if (!(fuelKg >= 0 && fuelKg <= spec.fuelCapacityKg)) throw new Error(`연료는 0~${spec.fuelCapacityKg}kg이어야 합니다.`)
  if (spec.dryMassKg + payloadKg + fuelKg > spec.maxMassKg) throw new Error(`최대 중량 ${spec.maxMassKg}kg을 넘었습니다.`)
}

/** 바퀴를 내려놓기 전의 출발 상태 */
export function initialState(spec: AircraftSpec, start: Start, gravityMps2: number, windEnuMps: V3): SimState {
  const { payloadKg, fuelKg } = start
  requireLoad(spec, payloadKg, fuelKg)
  const inAir = start.place === 'air'
  const gearDown = start.gearDown ?? !inAir
  const altitudeM = start.altitudeM ?? 600
  const speedMps = start.speedMps ?? 75
  const trimmed = inAir ? trimLevel(spec, spec.dryMassKg + payloadKg + fuelKg, altitudeM, speedMps, gearDown, gravityMps2) : { alphaRad: 0, elevator: 0, throttle01: 0 }
  const wheels = spec.gearContacts[0].positionM[2]
  // 직접 조종으로 이륙하면 떠오른 뒤의 속도에 맞춘 트림으로 시작한다. 0이면 손을 놓는 순간 기수가 떨어진다.
  const takeoff = inAir || start.assist !== 'manual' ? 0
    : clamp(Math.round(50 * elevatorFor(spec, spec.dryMassKg + payloadKg + fuelKg, gravityMps2, 1.2 * spec.autopilot.rotateMps, 1.225, 0.5, 1)) / 50, 0, 1)
  return {
    tick: 0, simUtcMs: start.startUtcMs ?? 0,
    posM: inAir ? [0, 0, altitudeM] : [0, 60, wheels],
    qBodyToLocal: fromAttitude(0, trimmed.alphaRad, 0),
    velMps: inAir ? [windEnuMps[0], speedMps + windEnuMps[1], 0] : [0, 0, 0],
    omegaRadps: [0, 0, 0], fuelKg, payloadKg,
    throttle01: trimmed.throttle01, thrust01: trimmed.throttle01,
    surfaces: { elevator: trimmed.elevator, aileron: 0, rudder: 0 }, trim: inAir ? trimmed.elevator : takeoff,
    gearDown, gear01: gearDown ? 1 : 0, flapTarget: 0, flap01: 0, brake01: 0,
    compressionM: spec.gearContacts.map(() => 0), onGround: !inAir, lastGroundTick: inAir ? -1e9 : 0, landings: [],
    alphaRad: trimmed.alphaRad, airMps: [0, 0, 0], stall: false,
    assist: {
      mode: start.assist, hdgOn: false, altOn: false, hdgRad: 0, altM: inAir ? altitudeM : 300,
      pitchRad: trimmed.alphaRad, pitchInt: start.assist === 'manual' ? 0 : trimmed.elevator, climbInt: 0, speedInt: 0,
      phase: inAir ? 'route' : 'takeoff', navIndex: 0, blend: null,
    },
    goalIndex: 0, gustEnuMps: [0, 0, 0], rng: start.seed >>> 0, acknowledgedSeq: 0, rejection: null, ended: false,
    groundM: null, originM: null, axisM: null, placing: null, weather: null, ops: null, traffic: null, training: null,
  }
}

/** 출발 상태와, 그 상태를 유지하는 조종 입력을 만든다. */
export function createFlight(spec: AircraftSpec, start: Start, env: Environment): { state: SimState; controls: Controls } {
  const state = initialState(spec, start, env.gravityMps2, env.windEnuMps)
  state.groundM = env.surface(state.posM)?.altitudeM ?? null
  const controls = neutral(state, '')
  if (start.place === 'air') return { state, controls }
  return { controls, state: settle(spec, state, state.posM, 0, env)! }
}

/** 완충 장치가 하중에 맞게 눌린 자세로 지면에 세운다. 지면 자료가 없으면 null이다. */
export function settle(spec: AircraftSpec, s: SimState, posM: V3, headingRad: number, env: Environment): SimState | null {
  const ground = env.surface(posM)
  if (!ground) return null
  const { up, altitudeM } = env.at(posM)
  const rise = ground.altitudeM - altitudeM + spec.gearContacts[0].positionM[2] - 0.1
  const still: Environment = { ...env, windEnuMps: [0, 0, 0], gustMps: 0 }
  let at: SimState = {
    ...s, posM: add(posM, [up[0] * rise, up[1] * rise, up[2] * rise]), qBodyToLocal: fromAttitude(headingRad, 0, 0), velMps: [0, 0, 0], omegaRadps: [0, 0, 0],
    compressionM: spec.gearContacts.map(() => 0), onGround: true, gearDown: true, gear01: 1, assist: { ...s.assist, mode: 'manual' }, ended: false,
  }
  const controls = { ...neutral(at, ''), throttle01: 0, brake01: 1, gearDown: true }
  for (let i = 0; i < 240; i++) {
    const { next, events } = step(at, controls, still, spec, 1 / 60)
    if (events.some(e => e.type === 'groundMissing')) return null
    at = next
  }
  return {
    ...s, posM: at.posM, qBodyToLocal: at.qBodyToLocal, compressionM: at.compressionM, velMps: [0, 0, 0], omegaRadps: [0, 0, 0], airMps: [0, 0, 0],
    onGround: true, gearDown: true, gear01: 1, groundM: at.groundM, thrust01: 0, throttle01: 0, brake01: 1, stall: false,
  }
}

/** 무풍 수평 직선 비행의 받음각, 승강타, 출력을 찾는다. */
export function trimLevel(spec: AircraftSpec, massKg: number, altitudeM: number, speedMps: number, gearDown: boolean, g: number) {
  const density = densityAt(altitudeM)
  const at = (alphaRad: number, elevator = 0) => aerodynamics(
    spec, [speedMps * Math.cos(alphaRad), 0, speedMps * Math.sin(alphaRad)], [0, 0, 0],
    { elevator, aileron: 0, rudder: 0 }, 0, gearDown ? 1 : 0, density)
  let lo = -0.1, hi = spec.stallRad.warn
  let thrust = 0
  for (let i = 0; i < 50; i++) {
    const a = (lo + hi) / 2
    const { force: [x, , z] } = at(a)
    thrust = Math.max(0, massKg * g * Math.sin(a) - x)
    const lift = -z * Math.cos(a) + (x + thrust) * Math.sin(a)
    if (lift < massKg * g) lo = a
    else hi = a
  }
  const alphaRad = (lo + hi) / 2
  const [m0, m1] = [at(alphaRad, 0).moment[1], at(alphaRad, 1).moment[1]]
  return { alphaRad, elevator: clamp(-m0 / (m1 - m0), -1, 1), throttle01: clamp(thrust / thrustN(spec, 1, density, speedMps), 0, 1) }
}

export const thrustN = (spec: AircraftSpec, thrust01: number, density: number, speedMps: number) =>
  spec.engine.maxThrustN * thrust01 * (density / 1.225) ** 0.8 * Math.max(0, 1 - speedMps / 400)

export const fuelFlowKgps = (spec: AircraftSpec, thrust01: number) => lookup(spec.engine.fuelKgPerHour, thrust01) / 3600

/** 두 틱 사이에 목표를 통과했는지 */
export function reached(from: V3, to: V3, goal: Goal) {
  if (!goal.rule) return crossed(from, to, goal)
  const [e, n] = [to[0] - goal.centerM[0], to[1] - goal.centerM[1]], distance = Math.hypot(e, n)
  if (goal.rule === 'leave') return distance > goal.radiusM
  return distance < goal.radiusM || (goal.rule === 'pass' && !!goal.course && e * goal.course[0] + n * goal.course[1] > 0)
}

/** 두 틱 사이의 이동 선분이 목표 구에 닿았는지 */
export function crossed(from: V3, to: V3, goal: Goal) {
  const path = sub(to, from), d = sub(goal.centerM, from)
  const span = path[0] ** 2 + path[1] ** 2 + path[2] ** 2
  const t = span > 0 ? clamp((path[0] * d[0] + path[1] * d[1] + path[2] * d[2]) / span, 0, 1) : 0
  return length(sub(d, [path[0] * t, path[1] * t, path[2] * t])) <= goal.radiusM
}
