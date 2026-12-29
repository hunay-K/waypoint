import type { AircraftSpec } from '../aircraft/hani12'
import type { Controls, FlightEvent, V3 } from '../domain/types'
import { aerodynamics, densityAt } from './aero'
import { applyFriction, normalForce, type Wheel } from './contact'
import { control } from './control'
import { add, clamp, cross, dot, length, multiply, normalize, rotate, rotation, scale, sub, unrotate } from './math'
import { fuelFlowKgps, massOf, reached, thrustN, type Environment, type Landing, type SimState } from './state'

/** 2초 안의 재접촉은 같은 착륙으로 묶는다. */
const SAME_LANDING_TICKS = 120

/**
 * 한 틱을 계산하는 순수 함수. 같은 상태와 입력이면 항상 같은 결과를 낸다.
 * 지면 자료가 없거나 값이 유효하지 않으면 이전 상태를 그대로 돌려준다.
 */
export function step(prev: SimState, input: Controls, env: Environment, spec: AircraftSpec, dt: number): { next: SimState; events: FlightEvent[] } {
  if (prev.ended) return { next: prev, events: [] }
  const tick = prev.tick + 1
  const q = prev.qBodyToLocal
  const { up, altitudeM } = env.at(prev.posM)
  const low = env.mayTouch(prev.posM, altitudeM)
  const points = [...spec.gearContacts.map(g => g.positionM), ...spec.hullPointsM].map(arm => {
    const at = add(prev.posM, rotate(q, arm))
    const surface = low ? env.surface(at) : null
    return { arm, at, surface, depthM: surface ? surface.altitudeM - env.at(at).altitudeM : 0 }
  })
  const unknown = low && points.find(p => !p.surface)
  if (unknown) {
    return { next: prev, events: [{ type: 'groundMissing', id: `ground:${tick}`, tick, tileId: env.tileId(unknown.at) }] }
  }

  const { gust, rng } = nextGust(prev, env, dt)
  const wind = add(env.windEnuMps, gust)
  const airMps = unrotate(q, sub(prev.velMps, wind))
  const density = densityAt(altitudeM)
  const cmd = control({ ...prev, airMps }, input, env, spec, dt)

  // 장치와 엔진은 명령을 시간에 따라 따라간다.
  const toward = (now: number, target: number, seconds: number) => now + clamp(target - now, -dt / seconds, dt / seconds)
  const gear01 = toward(prev.gear01, Number(cmd.gearDown), spec.gearTravelSec)
  const flap01 = toward(prev.flap01, cmd.flapTarget, spec.flapTravelSec)
  const thrust01 = prev.thrust01 + (Number(prev.fuelKg > 0) * cmd.throttle01 - prev.thrust01) * (1 - Math.exp(-dt / spec.engine.responseSec))
  const fuelKg = Math.max(0, prev.fuelKg - fuelFlowKgps(spec, thrust01) * dt)

  const mass = massOf(spec, prev)
  const aero = aerodynamics(spec, airMps, prev.omegaRadps, cmd.surfaces, flap01, gear01, density)
  let force = rotate(q, add(aero.force, [thrustN(spec, thrust01, density, Math.max(0, airMps[0])), 0, 0]))
  let moment = aero.moment

  const compressionM: number[] = []
  const wheels: Wheel[] = spec.gearContacts.map((g, i) => {
    const { surface, depthM } = points[i]
    // 다 내려와 고정된 바퀴만 기체를 받친다.
    const depth = gear01 === 1 ? depthM : 0
    const rate = -(dot(prev.velMps, up) + dot(rotate(q, cross(prev.omegaRadps, g.positionM)), up))
    const normalN = normalForce(g, depth, rate)
    compressionM.push(Math.max(0, depth))
    if (normalN > 0) {
      const push = scale(up, normalN)
      force = add(force, push)
      moment = add(moment, cross(g.positionM, unrotate(q, push)))
    }
    return { arm: g.positionM, normalN, friction: (surface?.friction ?? 0) * env.grip01, steers: g.steers, brakes: g.brakes }
  })
  const onGround = wheels.some(w => w.normalN > 0)

  const I = spec.inertiaBodyKgM2
  const [p, r2, r3] = prev.omegaRadps
  const gyro = cross(prev.omegaRadps, [I[0] * p, I[1] * r2, I[2] * r3])
  let velocity = add(prev.velMps, scale(add(scale(force, 1 / mass), scale(up, -env.gravityMps2)), dt))
  let omega = add(prev.omegaRadps, [
    (moment[0] - gyro[0]) / I[0] * dt, (moment[1] - gyro[1]) / I[1] * dt, (moment[2] - gyro[2]) / I[2] * dt,
  ])
  if (onGround) {
    const steer = cmd.steer * spec.steerRad / (1 + (length(prev.velMps) / 10) ** 2)
    ;({ velocity, omega } = applyFriction(spec, mass, q, wheels, velocity, omega, cmd.brake01, steer, dt))
  }
  const posM = add(prev.posM, scale(velocity, dt))
  const qBodyToLocal = normalize(multiply(q, rotation(scale(omega, dt))))

  const values = [...posM, ...velocity, ...omega, ...qBodyToLocal, fuelKg, thrust01, cmd.surfaces.elevator, cmd.surfaces.aileron, cmd.surfaces.rudder]
  if (!values.every(Number.isFinite)) {
    return { next: prev, events: [{ type: 'failed', id: `invalid:${tick}`, tick, reason: '비행 계산에 유효하지 않은 값이 나와 멈췄습니다.' }] }
  }

  const events: FlightEvent[] = []
  let { goalIndex } = prev
  const goal = env.goals[goalIndex]
  if (goal && reached(prev.posM, posM, goal)) {
    events.push({ type: 'goal', id: `goal:${goal.id}`, tick, goalId: goal.id })
    goalIndex++
  }
  const nav = (env.nav ?? env.goals)[cmd.assist.navIndex]
  if (nav && !onGround && reached(prev.posM, posM, nav)) cmd.assist.navIndex++

  const wet = points.some((p, i) => p.surface?.water && p.depthM > 0 && (i >= wheels.length || gear01 === 1))
  const crash = wet || points.slice(spec.gearContacts.length).some(h => h.depthM > 0)
  if (wet) events.push({ type: 'failed', id: `contact:${tick}`, tick, reason: '기체가 수면에 닿았습니다.' })
  else if (crash) events.push({ type: 'failed', id: `contact:${tick}`, tick, reason: gear01 < 1 ? '착륙 장치를 내리지 않은 채 지면에 닿았습니다.' : '기체가 지면에 닿았습니다.' })
  else if (fuelKg === 0 && prev.fuelKg > 0) events.push({ type: 'failed', id: `fuel:${tick}`, tick, reason: '연료를 모두 썼습니다.' })

  const stall = !onGround && length(airMps) > 10 && aero.alphaRad > (prev.stall ? spec.stallRad.clear : spec.stallRad.warn)
  return {
    events,
    next: {
      ...prev, tick, simUtcMs: prev.simUtcMs + dt * 1000, posM, qBodyToLocal, velMps: velocity, omegaRadps: omega, fuelKg,
      throttle01: cmd.throttle01, thrust01, surfaces: cmd.surfaces, trim: cmd.trim, gearDown: cmd.gearDown, gear01,
      flapTarget: cmd.flapTarget, flap01, brake01: cmd.brake01, compressionM, onGround,
      lastGroundTick: onGround ? tick : prev.lastGroundTick, landings: landings(prev, onGround, tick, up),
      alphaRad: aero.alphaRad, airMps, stall, assist: cmd.assist, goalIndex, gustEnuMps: gust, rng,
      acknowledgedSeq: input.seq, rejection: cmd.rejection, ended: crash || (fuelKg === 0 && prev.fuelKg > 0),
      groundM: env.surface(posM)?.altitudeM ?? null,
    },
  }
}

function landings(prev: SimState, onGround: boolean, tick: number, up: V3): readonly Landing[] {
  if (!onGround) return prev.landings
  const last = prev.landings.at(-1)
  const recent = tick - prev.lastGroundTick <= SAME_LANDING_TICKS
  const sinkMps = prev.onGround ? 0 : Math.max(0, -dot(prev.velMps, up))
  if (!recent) return [...prev.landings, { tick, lastTick: tick, peakMps: sinkMps }]
  if (!last) return prev.landings
  return [...prev.landings.slice(0, -1), { ...last, lastTick: tick, peakMps: Math.max(last.peakMps, sinkMps) }]
}

/** 시드에서 이어지는 난수(mulberry32)로 돌풍을 만든다. 같은 시드면 같은 돌풍이다. */
function nextGust(s: SimState, env: Environment, dt: number): { gust: V3; rng: number } {
  if (!env.gustMps) return { gust: [0, 0, 0], rng: s.rng }
  let rng = s.rng
  const random = () => {
    rng = (rng + 0x6d2b79f5) >>> 0
    let t = rng
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const keep = Math.exp(-dt / 2)
  const kick = env.gustMps * Math.sqrt(1 - keep * keep)
  const next = (g: number, share: number) => g * keep + kick * share * Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random())
  const [e, n, u] = s.gustEnuMps
  return { gust: [next(e, 1), next(n, 1), next(u, 0.4)], rng }
}
