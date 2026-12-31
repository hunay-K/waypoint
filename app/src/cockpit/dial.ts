import type { ControlId } from './layout'

/** 휠 한 칸에 바뀌는 값. 천천히 굴리면 앞, 빠르게 굴리면 뒤의 값이다. */
const STEPS = { HDG: [1, 5], ALT: [10, 100], TRIM: [0.02, 0.02] } as const
export type DialId = keyof typeof STEPS
export const isDial = (id: ControlId | null): id is DialId => id !== null && id in STEPS

/** 마우스 휠 한 칸의 이동량(px). 터치패드는 이보다 잘게 나눠 보내고, 화면이 바쁘면 여러 칸이 한 신호로 모인다. */
const NOTCH_PX = 100
/** 이만큼 쉬면 새로 굴리기 시작한 것으로 본다. */
const REST_MS = 200
/** 칸 사이가 이보다 짧으면 빠르게 굴리는 것이다. 처음 두 칸은 작은 칸으로 돈다. */
const QUICK_MS = 80
const FINE_NOTCHES = 2

/** 휠의 움직임을 다이얼 값으로 바꾼다. 아직 한 칸이 안 되면 null이다. */
export function createDialWheel() {
  let turning: DialId | null = null
  let up = false, px = 0, quick = 0, movedAt = -Infinity, steppedAt = -Infinity
  return (id: DialId, value: number, deltaY: number, atMs: number): number | null => {
    if (!deltaY) return null
    const fresh = id !== turning || up !== deltaY < 0 || atMs - movedAt > REST_MS
    if (fresh) px = 0
    if (fresh || atMs - steppedAt > QUICK_MS) quick = 0
    turning = id; up = deltaY < 0; movedAt = atMs
    px += Math.abs(deltaY)
    // 첫 신호는 작아도 한 칸이다. 한 칸의 이동량이 몇 px뿐인 마우스도 있다.
    const notches = Math.max(Math.round(px / NOTCH_PX), fresh ? 1 : 0)
    if (!notches) return null
    px = 0
    steppedAt = atMs
    for (let i = 0; i < notches; i++) {
      const step = STEPS[id][quick++ < FINE_NOTCHES ? 0 : 1]
      value = (up ? Math.floor(value / step + 1e-6) + 1 : Math.ceil(value / step - 1e-6) - 1) * step
    }
    return value
  }
}
