import type { AircraftSpec } from '../aircraft/hani12'
import type { Frame, Quat, V3 } from '../domain/types'
import { frameAt, relocate } from '../world/GeoFrame'
import { AURORA_SCENE } from '../world/aurora'
import { TEST_FIELD } from '../world/testField'
import { attitude, length, mix, normalize, rotate, sub } from './math'
import { massOf, type AssistState, type Chart, type Environment, type Refusal, type SimState, type Surfaces } from './state'

/** 계기, 외부 모델, 조종석이 함께 읽는 한 틱의 상태. 공통 형식의 Frame에 표시값을 더한다. */
export interface SimFrame extends Frame {
  /** 이 프레임의 지역 좌표와 그 원점(ECEF). 합성 시험장이면 원점이 없다. */
  localM: V3
  originM: V3 | null
  axisM: V3 | null
  airspeedMps: number
  groundSpeedMps: number
  /** 바퀴 아래에서 지면까지. 지면 자료가 없으면 null이다. */
  heightM: number | null
  /** 그 세계의 높이 기준면부터 기체 중심까지 */
  altitudeM: number
  climbMps: number
  windEnuMps: V3
  headingRad: number
  pitchRad: number
  rollRad: number
  throttle01: number
  thrust01: number
  surfaces: Surfaces
  trim: number
  brake01: number
  gearDown: boolean
  flapTarget: number
  compressionM: readonly number[]
  stall: boolean
  assist: Pick<AssistState, 'mode' | 'phase' | 'hdgOn' | 'altOn' | 'hdgRad' | 'altM'>
  /** 지금 향하는 목표. 입문 보조가 장주를 다시 돌면 보조가 향하는 목표다. */
  goalIndex: number
  rejection: Refusal | null
  chart: Chart
}

export function toFrame(s: SimState, sessionId: string, env: Environment, spec: AircraftSpec): SimFrame {
  const { altitudeM } = env.at(s.posM)
  const lowest = Math.min(...spec.gearContacts.map(g => rotate(s.qBodyToLocal, g.positionM)[2])) + altitudeM
  const windEnuMps = [0, 1, 2].map(i => env.windEnuMps[i] + s.gustEnuMps[i]) as unknown as V3
  const { mode, phase, hdgRad, altM } = s.assist, chosen = mode === 'auto' && !!env.chosenCourse, hdgOn = s.assist.hdgOn || chosen, altOn = s.assist.altOn || chosen
  return {
    sessionId, tick: s.tick, simUtcMs: s.simUtcMs, localM: s.posM, originM: s.originM, axisM: s.axisM,
    position: s.originM ? { world: 'earth', ecefM: frameAt(s.originM, s.axisM).toEcef(s.posM), originEcefM: s.originM } : { world: 'aurora', sceneId: s.training ? AURORA_SCENE : TEST_FIELD.sceneId, localM: s.posM },
    qBodyToLocal: s.qBodyToLocal, velocityLocalMps: s.velMps, angularBodyRadps: s.omegaRadps, massKg: massOf(spec, s), fuelKg: s.fuelKg,
    onGround: s.onGround, gear01: s.gear01, flap01: s.flap01, acknowledgedSeq: s.acknowledgedSeq,
    ...attitude(s.qBodyToLocal),
    // 첫 틱 전에는 계산된 상대속도가 없으므로 여기서 구한다.
    airspeedMps: length(sub(s.velMps, windEnuMps)), windEnuMps,
    groundSpeedMps: Math.hypot(s.velMps[0], s.velMps[1]), climbMps: s.velMps[2],
    heightM: s.groundM === null ? null : Math.max(0, lowest - s.groundM), altitudeM,
    throttle01: s.throttle01, thrust01: s.thrust01, surfaces: s.surfaces, trim: s.trim, brake01: s.brake01,
    gearDown: s.gearDown, flapTarget: s.flapTarget, compressionM: s.compressionM, stall: s.stall,
    assist: { mode, phase, hdgOn, altOn, hdgRad, altM }, goalIndex: env.nav || mode === 'auto' ? s.assist.navIndex : s.goalIndex, rejection: s.rejection, chart: env.chart,
  }
}

const mix3 = (a: V3, b: V3, t: number): V3 => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)]

/** 그리기용 보간. 위치와 자세, 움직이는 부품만 잇고 계기 값은 최근 틱의 것을 쓴다. */
export function blend(a: SimFrame, b: SimFrame, t: number): SimFrame {
  if (t >= 1) return b
  // 원점을 옮긴 틱 사이에서는 앞 프레임을 새 기준으로 바꿔 화면이 튀지 않게 한다.
  if (a.originM && b.originM && a.originM.some((v, i) => v !== b.originM![i])) {
    const moved = relocate({ posM: a.localM, velMps: a.velocityLocalMps, qBodyToLocal: a.qBodyToLocal }, frameAt(a.originM, a.axisM), frameAt(b.originM, b.axisM))
    a = { ...a, localM: moved.posM, qBodyToLocal: moved.qBodyToLocal }
  }
  const [p, q] = [a.qBodyToLocal, b.qBodyToLocal]
  // 부호가 반대여도 같은 자세이므로 가까운 쪽으로 잇는다.
  const sign = p[0] * q[0] + p[1] * q[1] + p[2] * q[2] + p[3] * q[3] < 0 ? -1 : 1
  return {
    ...b,
    localM: mix3(a.localM, b.localM, t),
    qBodyToLocal: normalize(p.map((v, i) => mix(v, sign * q[i], t)) as unknown as Quat),
    gear01: mix(a.gear01, b.gear01, t), flap01: mix(a.flap01, b.flap01, t),
    surfaces: {
      elevator: mix(a.surfaces.elevator, b.surfaces.elevator, t), aileron: mix(a.surfaces.aileron, b.surfaces.aileron, t),
      rudder: mix(a.surfaces.rudder, b.surfaces.rudder, t),
    },
  }
}
