import { MAX_ALTITUDE_M } from '../sim/control'
import { clamp } from '../sim/math'
import type { ControlId } from './layout'
import { heightIn, type Readout, type Units } from './readout'

/** 값이 숫자인 조작의 현재 희망값 */
export interface Wanted { throttle01: number; flap01: number; trim: number; hdgDeg: number; altM: number }

export interface Binding {
  name: string
  /** {KeyW} 같은 자리에는 지금 지정된 키의 이름이 들어간다. */
  how: string
  /** press는 누르고 떼면 실행, hold는 누르는 동안, drag는 끌어서 값을 바꾼다. */
  press?: boolean
  hold?: boolean
  drag?: { start(w: Wanted): number; to(start: number, dx: number, dy: number): number; unit(value: number, units: Units): string }
  now(r: Readout, light: boolean): string
}

const round = (v: number, by: number) => Math.round(v / by) * by
/** dx, dy는 화면 높이에 대한 비율이다. 위와 오른쪽으로 끌면 커진다. */
export const HELP: Record<ControlId, Binding> = {
  POWER: {
    name: '출력', how: '위아래로 끌기, {KeyW}/{KeyS}', now: r => `${r.power} (추력 ${r.thrust})`,
    drag: { start: w => w.throttle01, to: (s, _dx, dy) => clamp(s - dy * 8, 0, 1), unit: v => `${Math.round(v * 100)}%` },
  },
  FLAP: {
    name: '플랩', how: '클릭하거나 끌어서 단계 선택, {KeyF}', press: true, now: r => r.flap,
    drag: { start: w => w.flap01, to: (s, _dx, dy) => clamp(round(s - dy * 8, 0.5), 0, 1), unit: v => `${v * 100}%` },
  },
  TRIM: {
    name: '트림', how: '끌거나 휠로 돌리기, {PageUp}/{PageDown}', now: r => r.trim,
    drag: { start: w => w.trim, to: (s, dx, dy) => clamp(round(s + (dx - dy) * 2, 0.02), -1, 1), unit: v => `${Math.round(v * 100)}%` },
  },
  HDG: {
    name: '방향 유지', how: '끌거나 휠로 값 선택(빠르게 굴리면 크게), 눌러서 적용. {KeyR}, 값은 {Comma} {Period}', press: true, now: r => `선택 ${r.hdg.selected}, ${r.hdg.on ? '작동 중' : '꺼짐'}`,
    drag: { start: w => w.hdgDeg, to: (s, dx, dy) => (round(s + (dx - dy) * 180, 1) % 360 + 360) % 360, unit: v => `${v}°` },
  },
  ALT: {
    name: '고도 유지', how: '끌거나 휠로 값 선택(빠르게 굴리면 크게), 눌러서 적용. {KeyV}, 값은 {BracketLeft} {BracketRight}', press: true, now: r => `선택 ${r.alt.selected}, ${r.alt.on ? '작동 중' : '꺼짐'}`,
    drag: { start: w => w.altM, to: (s, dx, dy) => clamp(round(s + (dx - dy) * 1000, 10), 50, MAX_ALTITUDE_M), unit: (v, units) => { const h = heightIn(v, units); return `${h.value} ${h.unit}` } },
  },
  GEAR: { name: '착륙 장치', how: '클릭, {KeyG}', press: true, now: r => r.gear },
  BRAKE: { name: '제동', how: '누르고 있기, {Space}', hold: true, now: r => r.brake },
  ASSIST: { name: '조종 보조', how: '클릭해 다음 모드로 전환, {KeyH}', press: true, now: r => r.mode },
  LIGHT: { name: '계기 조명', how: '클릭, {KeyL}', press: true, now: (_r, light) => light ? '밝게' : '어둡게' },
  MAP: { name: '지도', how: '휠로 지도 배율만 변경', now: r => `다음 ${r.next.name}, ${r.next.distance}` },
}
