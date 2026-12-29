import type { AircraftSpec } from '../aircraft/hani12'
import type { V3 } from '../domain/types'
import { clamp, cross, length, lookup, scale } from './math'
import type { Surfaces } from './state'

/** 표준 대기의 밀도(kg/m³). 높이는 시험장 기준면을 해면으로 본 값이다. */
export const densityAt = (altitudeM: number) => 1.225 * Math.max(0, 1 - 2.25577e-5 * altitudeM) ** 4.2559

export function aeroForces(density: number, speedMps: number, areaM2: number, cl: number, cd: number) {
  const q = 0.5 * density * speedMps ** 2
  return { q, lift: q * areaM2 * cl, drag: q * areaM2 * cd }
}

export function coefficients(spec: AircraftSpec, alphaRad: number, flap01: number, gear01: number) {
  const a = spec.aeroCurves
  // 플랩 효과는 실속각을 지나면 함께 줄어든다.
  const attached = clamp(1 - (alphaRad - spec.stallRad.warn) / 0.2, 0, 1)
  return {
    cl: lookup(a.cl, alphaRad) + a.flapCl * flap01 * attached,
    cd: Math.max(0, lookup(a.cd, alphaRad) + a.flapCd * flap01 + a.gearCd * gear01),
  }
}

/** 이 속도와 플랩에서 하중 loadG를 유지하는 승강타. 실속 전의 곧은 양력 구간으로 셈한다. */
export function elevatorFor(spec: AircraftSpec, massKg: number, g: number, speedMps: number, density: number, flap01: number, loadG: number) {
  const { cl, flapCl, pitch } = spec.aeroCurves, zero = lookup(cl, 0)
  const wanted = loadG * massKg * g / (0.5 * density * speedMps ** 2 * spec.referenceAreaM2)
  const alphaRad = (wanted - zero - flapCl * flap01) / ((lookup(cl, 0.1) - zero) / 0.1)
  const turning = pitch.q * (loadG - 1) * g * spec.chordM / (2 * speedMps ** 2)
  return -(pitch.zero + pitch.flap * flap01 + pitch.alpha * alphaRad + turning) / pitch.elevator
}

/** 공기 상대속도(기체 축)에서 힘(N)과 모멘트(N·m)를 계산한다. */
export function aerodynamics(
  spec: AircraftSpec, air: V3, omega: V3, surfaces: Surfaces, flap01: number, gear01: number, density: number,
): { force: V3; moment: V3; alphaRad: number } {
  const speed = length(air)
  if (speed < 0.5) return { force: [0, 0, 0], moment: [0, 0, 0], alphaRad: 0 }
  const S = spec.referenceAreaM2
  const k = spec.aeroCurves
  const [p, qRate, r] = omega
  const span = spec.spanM / (2 * speed), chord = spec.chordM / (2 * speed)
  const along = scale(air, 1 / speed)
  if (air[0] < 0) {
    // 후진 영역에서는 계수표가 맞지 않는다. 저항과 회전 감쇠, 기수를 진행 방향으로 돌리는 꼬리의 힘만 준다.
    // 옆으로 미끄러지는 경계에서 앞쪽 식과 값이 이어지도록 받음각과 옆미끄럼각 자리에 90도를 쓴다.
    const { q, drag } = aeroForces(density, speed, S, 0, 0.3)
    const quarter = Math.PI / 2
    return {
      force: scale(along, -drag), alphaRad: 0,
      moment: [
        q * S * spec.spanM * k.roll.p * p * span,
        q * S * spec.chordM * (k.pitch.alpha * quarter * along[2] + k.pitch.q * qRate * chord),
        q * S * spec.spanM * (k.yaw.beta * quarter * along[1] + k.yaw.r * r * span),
      ],
    }
  }
  const alphaRad = Math.atan2(air[2], air[0])
  const beta = Math.asin(clamp(air[1] / speed, -1, 1))
  const { cl, cd } = coefficients(spec, alphaRad, flap01, gear01)
  const { q, lift, drag } = aeroForces(density, speed, S, cl, cd)
  // 우측 축과 진행 방향의 외적이 양력 방향이다. 거의 평행하면(완전한 옆미끄럼) 양력을 두지 않는다.
  const up = cross([0, 1, 0], along)
  const upLength = length(up)
  const liftForce = upLength > 1e-3 ? scale(up, lift / upLength) : ([0, 0, 0] as V3)
  const side = q * S * (k.side.beta * beta + k.side.rudder * surfaces.rudder)
  const { aileron, elevator, rudder } = surfaces
  return {
    alphaRad,
    force: [liftForce[0] - along[0] * drag, liftForce[1] - along[1] * drag + side, liftForce[2] - along[2] * drag],
    moment: [
      q * S * spec.spanM * (k.roll.beta * beta + k.roll.p * p * span + k.roll.r * r * span + k.roll.aileron * aileron + k.roll.rudder * rudder),
      q * S * spec.chordM * (k.pitch.zero + k.pitch.alpha * alphaRad + k.pitch.q * qRate * chord + k.pitch.elevator * elevator + k.pitch.flap * flap01),
      q * S * spec.spanM * (k.yaw.beta * beta + k.yaw.p * p * span + k.yaw.r * r * span + k.yaw.aileron * aileron + k.yaw.rudder * rudder),
    ],
  }
}
