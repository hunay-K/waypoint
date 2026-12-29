export interface Comfort { ok: boolean; streak: number }

/** 여객 쾌적도. 공중에서 기준 초과가 30틱 이어지면 잃고, 그 구간에서는 회복하지 않는다. */
export function comfortStep(c: Comfort, rollRad: number, rollRateRadps: number, airborne: boolean): Comfort {
  const rough = airborne && (Math.abs(rollRad) > 0.61 || Math.abs(rollRateRadps) > 0.8)
  const streak = rough ? c.streak + 1 : 0
  return { streak, ok: c.ok && streak < 30 }
}
