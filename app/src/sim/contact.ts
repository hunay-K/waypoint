import type { AircraftSpec } from '../aircraft/hani12'
import type { Quat, V3 } from '../domain/types'
import { add, clamp, cross, dot, rotate, scale, unrotate } from './math'

/** 압축 반력. 지면이 기체를 끌어당기지 않도록 0 아래로 내려가지 않는다. */
export const normalForce = (g: { stiffnessNpm: number; dampingNspm: number }, compressionM: number, rateMps: number) =>
  compressionM <= 0 ? 0 : Math.max(0, g.stiffnessNpm * compressionM + g.dampingNspm * rateMps)

/** 미끄러짐을 이번 틱에 멈추는 데 필요한 만큼만, 한도 안에서 준다. 속도 부호를 뒤집지 않는다. */
export const frictionImpulse = (slipMps: number, effectiveMassKg: number, limitNs: number) =>
  clamp(-slipMps * effectiveMassKg, -limitNs, limitNs)

const ROLLING = 0.018
const BRAKING = 0.45
const GRIP = 0.8

export interface Wheel { arm: V3; normalN: number; friction: number; steers: boolean; brakes: boolean }

/** 바퀴의 구름, 제동, 옆미끄러짐 억제를 속도에 바로 반영한다. */
export function applyFriction(
  spec: AircraftSpec, massKg: number, q: Quat, wheels: readonly Wheel[], velocity: V3, omega: V3,
  brake01: number, steerRad: number, dt: number,
): { velocity: V3; omega: V3 } {
  const I = spec.inertiaBodyKgM2
  const contacts = wheels.filter(w => w.normalN > 0).flatMap(w => {
    const angle = w.steers ? steerRad : 0
    const ahead = rotate(q, [Math.cos(angle), Math.sin(angle), 0])
    const flat = Math.hypot(ahead[0], ahead[1])
    if (flat < 1e-6) return []
    const roll: V3 = [ahead[0] / flat, ahead[1] / flat, 0]
    const grip = GRIP * w.friction * w.normalN * dt
    const rollLimit = Math.min(grip, (ROLLING + (w.brakes ? BRAKING * brake01 : 0) * w.friction) * w.normalN * dt)
    const axis = (dir: V3) => {
      const body = unrotate(q, dir)
      const turn = cross(w.arm, body)
      const spin: V3 = [turn[0] / I[0], turn[1] / I[1], turn[2] / I[2]]
      return { dir, spin, body, mass: 1 / (1 / massKg + dot(turn, spin)), sum: 0 }
    }
    return [{ arm: w.arm, grip, rollLimit, roll: axis(roll), side: axis([roll[1], -roll[0], 0]) }]
  })
  // 세 바퀴가 서로 영향을 주므로 몇 번 반복해 맞춘다.
  for (let pass = 0; pass < 8; pass++) {
    for (const c of contacts) {
      for (const axis of [c.roll, c.side]) {
        const limit = axis === c.roll ? c.rollLimit : Math.sqrt(Math.max(0, c.grip ** 2 - c.roll.sum ** 2))
        const slip = dot(velocity, axis.dir) + dot(cross(omega, c.arm), axis.body)
        const next = frictionImpulse(slip - axis.sum / axis.mass, axis.mass, limit)
        const delta = next - axis.sum
        axis.sum = next
        velocity = add(velocity, scale(axis.dir, delta / massKg))
        omega = add(omega, scale(axis.spin, delta))
      }
    }
  }
  return { velocity, omega }
}

