const TICK_HZ = 60
const MAX_BATCH = 8

/** 화면 주기와 무관하게 1/60초 틱 수를 돌려준다. 과부하로 밀린 시간은 버리고 틱 간격은 늘리지 않는다. */
export function createTickClock() {
  let owed = 0, lost = 0
  return {
    /** 마지막 advance에서 버린 틱 수 */
    get lost() { return lost },
    advance(elapsedMs: number, rate: number) {
      owed += elapsedMs / 1000 * TICK_HZ * rate
      const ticks = Math.min(MAX_BATCH, Math.floor(owed + 1e-6))
      lost = Math.max(0, owed - ticks - 1)
      owed = Math.min(1, owed - ticks)
      return ticks
    },
  }
}

const LAG_MS = 1000, LAG_WINDOWS = 2, LAG_SHARE = 0.1
/** 틱을 버리는 일이 2초 이어지면 배속을 감당하지 못한다고 본다. 잠깐 멈춘 것은 세지 않는다. */
export function createLagWatch() {
  let from: number | null = null, ran = 0, lost = 0, bad = 0
  return {
    note(ticks: number, dropped: number, nowMs: number) {
      from ??= nowMs
      ran += ticks; lost += dropped
      if (nowMs - from < LAG_MS) return false
      bad = lost > (ran + lost) * LAG_SHARE ? bad + 1 : 0
      from = nowMs; ran = lost = 0
      if (bad < LAG_WINDOWS) return false
      bad = 0
      return true
    },
  }
}
