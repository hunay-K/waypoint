import type { Quat, V3 } from '../domain/types'

// 기체 축은 전방·우측·하방(FRD), 지역 축은 동·북·상(ENU)이다. 모두 SI와 rad를 쓴다.
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k]
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const length = (a: V3) => Math.hypot(a[0], a[1], a[2])
export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
/** -π~π로 접는다. */
export const wrap = (rad: number) => Math.atan2(Math.sin(rad), Math.cos(rad))

export function lookup(curve: readonly (readonly [number, number])[], x: number) {
  if (x <= curve[0][0]) return curve[0][1]
  for (let i = 1; i < curve.length; i++) {
    const [x1, y1] = curve[i]
    if (x <= x1) return mix(curve[i - 1][1], y1, (x - curve[i - 1][0]) / (x1 - curve[i - 1][0]))
  }
  return curve[curve.length - 1][1]
}

export const multiply = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
]
export function normalize(q: Quat): Quat {
  const n = Math.hypot(q[0], q[1], q[2], q[3])
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n]
}
/** 회전 벡터(축 × 각도)의 쿼터니언. 0 회전은 항등이다. */
export function rotation(v: V3): Quat {
  const angle = length(v)
  if (angle < 1e-12) return [0, 0, 0, 1]
  const s = Math.sin(angle / 2) / angle
  return [v[0] * s, v[1] * s, v[2] * s, Math.cos(angle / 2)]
}
export function rotate(q: Quat, v: V3): V3 {
  const u: V3 = [q[0], q[1], q[2]]
  const t = scale(cross(u, v), 2)
  return add(add(v, scale(t, q[3])), cross(u, t))
}
export const unrotate = (q: Quat, v: V3) => rotate([-q[0], -q[1], -q[2], q[3]], v)

/** 북향 수평 자세. 전방은 북, 우측은 동, 하방은 아래다. */
const LEVEL_NORTH: Quat = [Math.SQRT1_2, Math.SQRT1_2, 0, 0]

export const fromAttitude = (headingRad: number, pitchRad: number, rollRad: number) =>
  normalize(multiply(multiply(multiply(LEVEL_NORTH, rotation([0, 0, headingRad])), rotation([0, pitchRad, 0])), rotation([rollRad, 0, 0])))

export function attitude(q: Quat) {
  const [forward, right, down] = [rotate(q, [1, 0, 0]), rotate(q, [0, 1, 0]), rotate(q, [0, 0, 1])]
  return {
    headingRad: Math.atan2(forward[0], forward[1]),
    pitchRad: Math.asin(clamp(forward[2], -1, 1)),
    rollRad: Math.atan2(-right[2], -down[2]),
  }
}
