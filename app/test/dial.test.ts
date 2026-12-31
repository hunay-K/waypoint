import { describe, expect, test } from 'vitest'
import { AIRCRAFT } from '../src/aircraft/specs'
import { createDialWheel, isDial, type DialId } from '../src/cockpit/dial'
import { cockpitOf, HOLD_PX, HOME_VIEW, SCREEN_PX } from '../src/cockpit/layout'
import type { V3 } from '../src/domain/types'

const CRAFT = Object.keys(AIRCRAFT) as (keyof typeof AIRCRAFT)[]
/** 간격을 두고 휠을 굴린 뒤의 값. 위로 굴리면 deltaY가 음수다. */
function roll(id: DialId, from: number, deltas: readonly number[], gapMs: number) {
  const wheel = createDialWheel()
  return deltas.reduce((v, d, i) => wheel(id, v, d, i * gapMs) ?? v, from)
}
const times = (n: number, delta: number) => Array<number>(n).fill(delta)

describe('다이얼 휠', () => {
  test('천천히 굴리면 한 칸에 1도와 10 m씩, 위로 굴리면 커지고 아래로 굴리면 작아진다', () => {
    expect(roll('HDG', 0, times(5, -100), 150)).toBe(5)
    expect(roll('HDG', 10, times(5, 100), 150)).toBe(5)
    expect(roll('ALT', 300, times(3, -100), 150)).toBe(330)
    expect(roll('TRIM', 0.04, times(2, -100), 150)).toBeCloseTo(0.08)
  })
  test('빠르게 굴리면 세 번째 칸부터 5도와 100 m의 배수로 넘어가고, 쉬면 다시 작은 칸이다', () => {
    expect(roll('HDG', 0, times(20, -100), 30)).toBe(90)
    expect(roll('ALT', 300, times(29, -100), 30)).toBe(3000)
    expect(roll('ALT', 3000, times(5, 100), 30)).toBe(2700)
    const wheel = createDialWheel()
    let v = 0
    for (const at of [0, 30, 60, 90, 500]) v = wheel('HDG', v, -100, at)!
    expect(v).toBe(11)
  })
  test('한 신호에 여러 칸이 모여 와도 굴린 만큼 돈다', () => {
    expect(roll('HDG', 0, [-300], 0)).toBe(5)
  })
  test('배율이 다른 화면의 휠도 한 칸은 한 칸이다', () => {
    for (const px of [66.7, 80, 120, 125]) expect(roll('HDG', 0, times(4, -px), 150), `${px}`).toBe(4)
  })
  test('터치패드의 잘게 나뉜 신호는 모아서 센다', () => {
    // 처음 닿은 순간 한 칸, 그 뒤로는 50 px마다 한 칸이다.
    expect(roll('HDG', 0, times(26, -4), 16)).toBe(2)
    // 천천히 한 칸씩 굴리는데 이동량이 작은 마우스도 돌아간다.
    expect(roll('HDG', 0, times(3, -4), 300)).toBe(3)
  })
  test('가로로만 움직이면 그대로 둔다', () => {
    expect(createDialWheel()('HDG', 5, 0, 0)).toBeNull()
  })
  test('어중간한 값에서도 다음 눈금에 맞는다', () => {
    expect(roll('ALT', 313, [-100], 0)).toBe(320)
    expect(roll('ALT', 313, [100], 0)).toBe(310)
  })
})

test.each(CRAFT)('%s의 이름표와 선택값 위에서도 휠이 그 다이얼을 돌리고, 누르기와 끌기는 손잡이에서만 된다', craft => {
  const c = cockpitOf(craft), mid = (p: readonly V3[]) => [0, 1, 2].map(i => (p[0][i] + p[2][i]) / 2) as unknown as V3
  const { u0, u1, v0, v1 } = c.SCREENS.MODE.rect
  for (const view of [HOME_VIEW, { yawRad: 0.1, pitchRad: -0.25, zoom: 1.2 }]) for (const id of ['HDG', 'ALT'] as const) {
    const label = c.placeOnScreen(mid(c.LABELS[id].corners), view, 16 / 9)!
    expect([id, c.wheelAt(label.x, label.y, view, 16 / 9)]).toEqual([id, id])
    expect(c.controlAt(label.x, label.y, view, 16 / 9)).toBeNull()
    const knob = c.placeOnScreen(c.CONTROLS[id].centerM, view, 16 / 9)!
    expect(c.wheelAt(knob.x, knob.y, view, 16 / 9)).toBe(id)
    expect(isDial(id)).toBe(true)
  }
  for (const id of ['HDG', 'ALT'] as const) for (const part of [0.05, 0.95]) {
    const x = u0 + (u1 - u0) * (HOLD_PX[id].x + HOLD_PX[id].w * part) / SCREEN_PX.MODE.w, y = (v0 + v1) / 2
    expect([id, c.wheelAt(x, y, HOME_VIEW, 16 / 9)]).toEqual([id, id])
    expect(c.controlAt(x, y, HOME_VIEW, 16 / 9)).toBeNull()
  }
  // 조종 모드 글자와 바깥 풍경에서는 지금처럼 시야가 확대된다.
  expect(c.wheelAt(u0 + (u1 - u0) * 0.1, (v0 + v1) / 2, HOME_VIEW, 16 / 9)).toBeNull()
  expect(c.wheelAt(0.5, 0.2, HOME_VIEW, 16 / 9)).toBeNull()
})
