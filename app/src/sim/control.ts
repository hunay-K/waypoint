import type { AircraftSpec } from '../aircraft/hani12'
import type { Controls } from '../domain/types'
import { densityAt, elevatorFor } from './aero'
import { attitude, clamp, dot, length, mix, wrap } from './math'
import { massOf, type AssistMode, type AssistState, type Environment, type Goal, type Refusal, type SimState, type Surfaces } from './state'

const DEG = Math.PI / 180
/** 이 값을 넘는 조종간 입력은 직접 인수로 보고 해당 유지 모드를 푼다. */
const TAKEOVER = 0.15
const BLEND_TICKS = 18
/** 방향타를 끝까지 밟았을 때 기수가 바람에서 벗어나는 각도 */
const FULL_SLIP = 12 * DEG
/** 지상에서 기수가 들리는 속도만큼 승강타를 되돌리는 비율. 당기고 있어도 기수가 초당 4도쯤에서 고르게 들린다. */
const ROTATE_EASE = 12
/** 직접 조종에서 기수의 회전을 누르는 비율. 없으면 기수가 목표를 지나쳤다 돌아오며 가볍게 까딱거린다. */
const PITCH_DAMPING = 1

export interface Command {
  assist: AssistState
  surfaces: Surfaces
  throttle01: number
  flapTarget: number
  gearDown: boolean
  brake01: number
  steer: number
  trim: number
  rejection: Refusal | null
}

/**
 * 조종간을 끝까지 움직였을 때의 조종면 크기. 빠를수록 줄여서 속도와 관계없이 같은 하중과 회전 속도에 머물게 한다.
 * 키보드는 늘 끝까지 누르므로 줄이지 않으면 살짝 눌러도 기체가 튄다. 보조가 쓰는 조종면은 줄이지 않는다.
 */
function fullStick(s: SimState, input: Controls, spec: AircraftSpec, speedMps: number, density: number, g: number): Surfaces {
  const { maneuverG, rollRps } = spec.handling, { roll, yaw } = spec.aeroCurves, v = Math.max(speedMps, 20)
  const hold = (loadG: number) => elevatorFor(spec, massOf(spec, s), g, v, density, s.flap01, loadG)
  const damped = PITCH_DAMPING * maneuverG * g / v
  const level = hold(1), most = hold(1 + Math.sign(input.pitch) * maneuverG)
  return {
    // 트림이 지금 속도와 어긋나 있으면 그만큼 더 움직여, 조종간만으로도 늘 기수를 들고 내릴 수 있게 한다.
    elevator: Math.min(1, damped + Math.max(Math.abs(most - level), Math.sign(input.pitch) * (most - input.trim))),
    aileron: Math.min(1, roll.p * rollRps * spec.spanM / (2 * v) / -roll.aileron),
    rudder: Math.min(1, FULL_SLIP * yaw.beta / yaw.rudder),
  }
}

/** 조종 입력과 보조 모드를 조종면 명령으로 바꾼다. 기체의 위치나 자세를 직접 고치지 않는다. */
export function control(s: SimState, input: Controls, env: Environment, spec: AircraftSpec, dt: number): Command {
  const pose = attitude(s.qBodyToLocal)
  const { up, altitudeM } = env.at(s.posM)
  const climb = dot(s.velMps, up)
  const speed = length(s.airMps)
  // 조종면의 힘과 실속은 공기 밀도를 뺀 속도로 정해진다. 높은 곳에서는 같은 힘을 내려면 더 빨라야 한다.
  const density = densityAt(altitudeM), thin = Math.sqrt(density / 1.225)
  const { bankRad: maxBank, climbMps: maxClimb, approachMps } = spec.autopilot
  const a = applyEdges(s, input, env, pose.pitchRad)
  const track = Math.hypot(s.velMps[0], s.velMps[1]) > 3 ? Math.atan2(s.velMps[0], s.velMps[1]) : pose.headingRad
  const auto = a.mode === 'auto'
  const guide = auto ? guidance(s, a, env, spec, altitudeM, speed, thin, track, pose.headingRad, dt) : null
  // 느릴수록 조종면을 더 크게 움직여 반응을 일정하게 한다.
  const gain = clamp((1.4 * approachMps / Math.max(speed * thin, 20)) ** 2, 0.4, 2.5)
  const [p, q, r] = s.omegaRadps
  const full = fullStick(s, input, spec, speed, density, env.gravityMps2)
  const follow = 1 - Math.exp(-dt / spec.handling.lagSec)

  let aileron = mix(s.surfaces.aileron, input.roll * (s.onGround ? 1 : full.aileron), follow)
  let rudder = mix(s.surfaces.rudder, input.yaw * (s.onGround ? 1 : full.rudder), follow)
  let steer = input.yaw
  if (auto || a.mode === 'stable' || a.hdgOn) {
    // 구르는 동안에는 방향을 바퀴와 방향타로 잡고, 에일러론은 바람에 들리는 날개를 눕히는 데만 쓴다.
    const bank = guide ? s.onGround ? 0 : guide.bankRad
      : a.hdgOn && !s.onGround ? clamp(1.2 * wrap(a.hdgRad - pose.headingRad), -maxBank, maxBank) : input.roll * (maxBank + 15 * DEG)
    if (!s.onGround || a.mode !== 'manual') {
      aileron = gain * (1.3 * (bank - pose.rollRad) - 0.25 * p)
      if (!guide && !a.hdgOn && !s.onGround) aileron = mix(s.surfaces.aileron, clamp(aileron, -full.aileron, full.aileron), follow)
    }
    if (!s.onGround) {
      const beta = speed > 5 ? Math.asin(clamp(s.airMps[1] / speed, -1, 1)) : 0
      const turnRate = env.gravityMps2 * Math.sin(pose.rollRad) / Math.max(speed, 30)
      rudder = input.yaw * full.rudder * Number(!auto) + gain * (beta + 0.8 * (turnRate - r))
    } else if (guide) {
      rudder = steer = guide.steer
    }
  }

  // 지상에서는 무거운 앞쪽을 들어야 하므로 끝까지 쓰되, 들리기 시작하면 늦춘다.
  const pull = s.onGround ? input.pitch - ROTATE_EASE * q : input.pitch * full.elevator - PITCH_DAMPING * q
  let elevator = mix(s.surfaces.elevator, clamp(pull + input.trim, -1, 1), follow)
  if (auto || a.mode === 'stable' || a.altOn) {
    if (guide?.climbMps !== undefined || (!auto && a.altOn)) {
      const wanted = guide?.climbMps ?? clamp(0.2 * (a.altM - altitudeM), -maxClimb, clamp((speed * thin - 1.04 * approachMps) * 0.5, 0, maxClimb))
      const error = (wanted - climb) / Math.max(speed, 30)
      const firm = guide?.flare ? 2.2 : 1
      a.climbInt = clamp(a.climbInt + 0.4 * firm * error * dt, -12 * DEG, 15 * DEG)
      a.pitchRad = clamp(a.climbInt + 0.7 * firm * error, guide?.flare ? 0 : -12 * DEG, 15 * DEG)
    } else if (guide) a.pitchRad = guide.pitchRad
    else if (s.onGround) a.pitchRad = pose.pitchRad
    else a.pitchRad = clamp(a.pitchRad + input.pitch * spec.handling.maneuverG * env.gravityMps2 / Math.max(speed, 30) * dt, -15 * DEG, 20 * DEG)

    if (s.onGround && !auto) {
      elevator = mix(s.surfaces.elevator, clamp(pull, -1, 1), follow)
      a.pitchInt = 0
    } else {
      // 막 떴을 때는 쓰던 승강타에서 이어 간다. 0에서 다시 쌓으면 기수가 한 번 꺾인다.
      if (!auto && s.lastGroundTick === s.tick - 1) a.pitchInt = s.surfaces.elevator + gain * 0.9 * q
      let goal = a.pitchRad
      if (s.stall && !s.onGround) {
        // 실속 중에 기수를 붙들면 회복하지 못하므로, 속도가 붙을 때까지 목표보다 회복을 앞세운다.
        goal = pose.pitchRad - 10 * DEG
        a.pitchInt = Math.min(a.pitchInt, 0)
        a.climbInt = Math.min(a.climbInt, 0)
        if (!auto) a.pitchRad = Math.min(a.pitchRad, 5 * DEG)
      }
      const error = goal - pose.pitchRad
      if (speed > 25) a.pitchInt = clamp(a.pitchInt + 0.9 * gain * error * dt, -0.8, 0.8)
      elevator = a.pitchInt + gain * (2.2 * error - 0.9 * q)
    }
  }

  let surfaces: Surfaces = { elevator: clamp(elevator, -1, 1), aileron: clamp(aileron, -1, 1), rudder: clamp(rudder, -1, 1) }
  if (a.blend) {
    const left = a.blend.left - 1
    const t = 1 - left / BLEND_TICKS
    const { from } = a.blend
    surfaces = {
      elevator: mix(from.elevator, surfaces.elevator, t), aileron: mix(from.aileron, surfaces.aileron, t),
      rudder: mix(from.rudder, surfaces.rudder, t),
    }
    a.blend = left > 0 ? { from, left } : null
  }

  const gearWanted = guide ? guide.gearDown : input.gearDown
  const refused = s.onGround && !gearWanted
  return {
    assist: a, surfaces, steer: clamp(steer, -1, 1),
    throttle01: clamp(guide ? guide.throttle01 : input.throttle01, 0, 1),
    flapTarget: clamp(guide ? guide.flap01 : input.flap01, 0, 1),
    gearDown: refused || gearWanted,
    brake01: clamp(guide ? guide.brake01 : input.brake01, 0, 1),
    // 보조가 승강타를 맡는 동안의 트림은 천천히 변하는 균형값이다. 순간 조작까지 넣으면 인수한 뒤 그 값이 굳는다.
    trim: a.mode === 'manual' ? clamp(input.trim, -1, 1) : a.pitchInt,
    rejection: refused ? { control: 'GEAR', seq: input.seq, reason: '지상에서는 착륙 장치를 접을 수 없습니다.' } : null,
  }
}

/** 오를 때는 바로, 내려갈 때는 다음 지점까지 완만한 경사로 고도를 맞춘다. 남는 속도(spareMps)가 모자라면 상승을 늦춘다. */
function enroute(goal: Goal, before: Goal | undefined, distanceM: number, altitudeM: number, spareMps: number, maxClimb: number) {
  const target = goal.altitudeM!, from = before?.altitudeM ?? target
  const wanted = from > target ? Math.min(from, target + distanceM * DESCENT) : target
  return clamp(0.2 * (wanted - altitudeM), -5.5, clamp(spareMps * 0.5, 0, maxClimb))
}
/** 다음 지점까지 내려갈 때 따르는 경사 */
export const DESCENT = 0.04

const TAXI_MPS = 10
/** 앞바퀴를 경로의 조금 앞쪽 점으로 향하게 하고, 굽은 곳과 허가된 끝에서 속도를 줄인다. */
function taxi(s: SimState, env: Environment, spec: AircraftSpec, heading: number) {
  const speed = Math.hypot(s.velMps[0], s.velMps[1])
  if (!env.taxi) return { steer: 0, throttle01: 0, brake01: 1 }
  const { points, alongM, doneM, limitM } = env.taxi
  const pointAt = (m: number) => {
    const i = Math.max(1, alongM.findIndex(v => v >= m) < 0 ? points.length - 1 : alongM.findIndex(v => v >= m)), t = clamp((m - alongM[i - 1]) / Math.max(0.01, alongM[i] - alongM[i - 1]), 0, 1)
    return [mix(points[i - 1][0], points[i][0], t), mix(points[i - 1][1], points[i][1], t)]
  }
  const end = alongM[alongM.length - 1], ahead = 7 + 1.1 * speed
  const toward = (m: number, from: readonly number[]) => { const p = pointAt(Math.min(end, m)); return Math.atan2(p[0] - from[0], p[1] - from[1]) }
  const off = wrap(toward(doneM + ahead, s.posM) - heading)
  // 경로 끝에 다다르면 마지막 방향을 유지한다.
  const near = end - doneM < 4
  const wheelbase = spec.gearContacts[0].positionM[0] - spec.gearContacts[1].positionM[0]
  const steer = near ? 0 : Math.atan(2 * wheelbase * Math.sin(off) / ahead) * (1 + (speed / 10) ** 2) / spec.steerRad
  const bend = Math.max(...[12, 24, 36].map(m => doneM + m + 8 > end ? 0 : Math.abs(wrap(toward(doneM + m + 8, pointAt(doneM + m)) - toward(doneM + 8, pointAt(doneM))))))
  const stop = Math.sqrt(2 * 0.7 * Math.max(0, limitM - doneM - 1))
  const target = Math.min(clamp(TAXI_MPS - 9 * Math.max(bend, Math.abs(off)), 3, TAXI_MPS), stop)
  const over = speed - target
  return target < 0.4
    ? { steer, throttle01: 0, brake01: 0.6 }
    : { steer, throttle01: over > 0 ? 0 : clamp(0.07 - over * 0.08, 0, 0.32), brake01: over > 0.4 ? clamp((over - 0.4) * 0.2, 0, 0.6) : 0 }
}

function applyEdges(s: SimState, input: Controls, env: Environment, pitchRad: number): AssistState {
  const a = { ...s.assist }
  const handOver = () => { a.blend = { from: s.surfaces, left: BLEND_TICKS } }
  const engageClimb = () => { a.climbInt = pitchRad; if (a.mode === 'manual') a.pitchInt = s.surfaces.elevator; a.pitchRad = pitchRad }
  for (const edge of input.edges) {
    const [name, value] = edge.split(':')
    if (name === 'assist' && ['auto', 'stable', 'manual'].includes(value)) {
      const manual = value === 'manual'
      let navIndex = env.nav ? a.navIndex : s.goalIndex < env.goals.length ? s.goalIndex : 0
      if (env.nav && value === 'auto' && !s.onGround && navIndex >= env.nav.length) {
        // 활주로에 너무 가깝거나 비켜 있으면 접근 지점부터 다시 들어간다.
        const { along, right } = env.runway(s.posM, 'arrival')
        if (along > -2500 || Math.abs(right) > 0.15 * -along) navIndex = env.nav.length - 2
      }
      Object.assign(a, {
        mode: value as AssistMode, hdgOn: false, altOn: false, pitchRad, speedInt: 0,
        pitchInt: manual ? 0 : s.surfaces.elevator, climbInt: manual ? 0 : pitchRad,
        phase: !s.onGround ? 'route' : s.ops ? s.ops.ground : 'takeoff', navIndex,
      })
      handOver()
    }
    if (name === 'hdg' && Number.isFinite(+value)) a.hdgRad = wrap(+value * DEG)
    if (name === 'alt' && Number.isFinite(+value)) a.altM = clamp(+value, 50, MAX_ALTITUDE_M)
    if (edge === 'hold:hdg' && a.mode !== 'auto') { a.hdgOn = !a.hdgOn; handOver() }
    if (edge === 'hold:alt' && a.mode !== 'auto') { a.altOn = !a.altOn; engageClimb(); handOver() }
  }
  if (a.hdgOn && Math.abs(input.roll) > TAKEOVER) { a.hdgOn = false; handOver() }
  if (a.altOn && Math.abs(input.pitch) > TAKEOVER) { a.altOn = false; a.climbInt = 0; a.pitchRad = pitchRad; handOver() }
  return a
}

interface Guide {
  bankRad: number
  pitchRad: number
  climbMps?: number
  /** 접지 직전에는 침하율을 더 강하게 맞춘다. */
  flare?: boolean
  steer: number
  throttle01: number
  flap01: number
  gearDown: boolean
  brake01: number
}

const GLIDE = Math.tan(3 * DEG)
/** 고도 유지로 고를 수 있는 가장 높은 고도. 가장 높은 산보다 위다. */
export const MAX_ALTITUDE_M = 9500
/** 활강로가 활주로와 만나는 지점 */
const AIM_M = 320

/** 입문 보조. 이륙, 목표 순회, 접근, 착륙, 정지까지 조종 명령만으로 진행한다. */
function guidance(s: SimState, a: AssistState, env: Environment, spec: AircraftSpec, up: number, speed: number, thin: number, track: number, heading: number, dt: number): Guide {
  const [east, north] = s.posM
  const nav = env.nav ?? env.goals
  const { rotateMps, patternMps, approachMps, climbMps: maxClimb, bankRad: maxBank } = spec.autopilot
  const landing = a.phase === 'final' || a.phase === 'rollout' || (a.phase === 'route' && a.navIndex >= nav.length)
  const runway = env.runway(s.posM, landing ? 'arrival' : 'departure')
  const wheels = up - spec.gearContacts[1].positionM[2]
  // 활주로에 이르기 전의 지면은 활주로보다 낮거나 높을 수 있으므로 그 위에서만 실제 높이를 쓴다.
  const above = wheels - (landing && runway.along < -100 ? runway.altitudeM : s.groundM ?? runway.altitudeM)
  // 지상에서 할 일은 운항 단계가 정한다.
  if (s.ops && s.onGround) a.phase = s.ops.ground
  if (a.phase === 'takeoff' && above > 15) { a.phase = 'route'; a.climbInt = 8 * DEG; if (!env.nav && a.navIndex >= nav.length) a.navIndex = 0 }
  if (a.phase === 'route' && a.navIndex >= nav.length) a.phase = 'final'
  if (a.phase === 'final' && s.onGround) a.phase = 'rollout'
  if (a.phase === 'rollout' && Math.hypot(s.velMps[0], s.velMps[1]) < 0.3) a.phase = 'stopped'

  const toSpeed = (target: number) => {
    const error = target - speed
    a.speedInt = clamp(a.speedInt + 0.012 * error * dt, -0.4, 0.5)
    return 0.4 + 0.05 * error + a.speedInt
  }
  const bankTo = (course: number) => clamp(1.3 * wrap(course - track), -maxBank, maxBank)
  // 활주로 중심선으로 돌아가는 진로
  const centerline = runway.headingRad + clamp(-runway.right * 0.004, -35 * DEG, 35 * DEG)
  const ground = { bankRad: 0, steer: clamp(3 * wrap(runway.headingRad + clamp(-runway.right * 0.02, -0.15, 0.15) - heading) - 2.5 * s.omegaRadps[2], -1, 1) }

  switch (a.phase) {
    case 'parked':
      return { ...ground, steer: 0, pitchRad: 0, throttle01: 0, flap01: 0, gearDown: true, brake01: 1 }
    case 'taxi':
      return { ...ground, ...taxi(s, env, spec, heading), pitchRad: 0, flap01: 0, gearDown: true }
    case 'takeoff':
      return { ...ground, bankRad: bankTo(centerline), pitchRad: speed * thin > rotateMps ? 9 * DEG : 0, throttle01: 1, flap01: 0.5, gearDown: true, brake01: 0 }
    case 'route': {
      const goal = nav[a.navIndex]
      const direct = Math.atan2(goal.centerM[0] - east, goal.centerM[1] - north)
      // 목표가 최대로 기울인 선회원 안에 있으면 돌아도 닿지 않는다. 원 밖으로 나올 때까지 곧게 날아간다.
      const radius = Math.max(speed, Math.hypot(s.velMps[0], s.velMps[1])) ** 2 / (env.gravityMps2 * Math.tan(maxBank))
      const side = wrap(direct - track) < 0 ? -radius : radius
      const inside = Math.hypot(goal.centerM[0] - east - side * Math.cos(track), goal.centerM[1] - north + side * Math.sin(track)) < radius
      const course = inside ? track : direct
      return {
        ...ground, bankRad: above < 40 ? bankTo(centerline) : bankTo(course), pitchRad: a.pitchRad,
        climbMps: goal.altitudeM === undefined ? clamp(0.2 * (goal.centerM[2] - up), -5, maxClimb) : enroute(goal, nav[a.navIndex - 1], Math.hypot(goal.centerM[0] - east, goal.centerM[1] - north), up, speed * thin - 1.04 * approachMps, maxClimb),
        throttle01: toSpeed(goal.speedMps ?? patternMps / thin),
        flap01: above > 60 ? 0 : 0.5, gearDown: above < 25, brake01: 0,
      }
    }
    case 'final': {
      const path = Math.max(0, (AIM_M - runway.along) * GLIDE)
      const flare = above < 14
      const descend = -Math.max(speed, 30) * GLIDE + 0.35 * (path - (wheels - runway.altitudeM))
      return {
        ...ground, bankRad: above < 3 ? 0 : bankTo(centerline), pitchRad: a.pitchRad, flare,
        climbMps: flare ? -(0.4 + 0.17 * Math.max(0, above)) : clamp(descend, -6, 1.5),
        throttle01: flare ? 0 : toSpeed(approachMps / thin * Math.sqrt(massOf(spec, s) / spec.maxMassKg)), flap01: speed * thin < 1.24 * approachMps ? 1 : 0.5, gearDown: true, brake01: 0,
      }
    }
    default:
      return { ...ground, pitchRad: 0, throttle01: 0, flap01: 1, gearDown: true, brake01: a.phase === 'stopped' ? 1 : 0.55 }
  }
}

