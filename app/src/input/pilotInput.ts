import type { Wanted } from '../cockpit/bindings'
import type { ControlId } from '../cockpit/layout'
import type { Controls } from '../domain/types'
import type { Settings } from '../settings'
import type { SimFrame } from '../sim/frame'
import { MAX_ALTITUDE_M } from '../sim/control'
import { clamp } from '../sim/math'

/** 화면만 바꾸는 명령. 비행 계산으로 보내지 않는다. */
export type UiAction = 'view' | 'home' | 'panel' | 'light' | 'rate' | 'pause' | 'unplugged'
export type Tuning = Pick<Settings, 'sensitivity' | 'deadZone' | 'invertPitch' | 'invertRoll' | 'invertYaw'>
export interface PadState { axes: readonly number[]; buttons: readonly number[] }

type Key = { ui: UiAction } | { order: string } | { command: ControlId } | { nudge: 'HDG' | 'ALT' | 'TRIM'; by: number } | { held: true }
const HELD: Key = { held: true }
/** 비행 키. 이 목록의 키만 브라우저 기본 동작을 막는다. */
export const PILOT_KEYS: Readonly<Record<string, Key>> = {
  KeyW: HELD, KeyS: HELD, KeyA: HELD, KeyD: HELD, ArrowUp: HELD, ArrowDown: HELD, ArrowLeft: HELD, ArrowRight: HELD, Space: HELD,
  KeyG: { command: 'GEAR' }, KeyF: { command: 'FLAP' }, KeyH: { command: 'ASSIST' }, KeyR: { command: 'HDG' }, KeyV: { command: 'ALT' },
  Comma: { nudge: 'HDG', by: -5 }, Period: { nudge: 'HDG', by: 5 }, BracketLeft: { nudge: 'ALT', by: -50 }, BracketRight: { nudge: 'ALT', by: 50 },
  PageUp: { nudge: 'TRIM', by: 0.02 }, PageDown: { nudge: 'TRIM', by: -0.02 },
  KeyE: { order: 'ops:respond' },
  KeyC: { ui: 'view' }, Home: { ui: 'home' }, KeyI: { ui: 'panel' }, KeyL: { ui: 'light' }, KeyT: { ui: 'rate' },
}
/** 표준 배열 게임패드의 버튼. 6, 7번 트리거는 출력, 1번은 누르는 동안 제동이다. */
const PAD_BUTTONS: Readonly<Record<number, Key>> = {
  0: { command: 'GEAR' }, 2: { command: 'FLAP' }, 3: { command: 'ASSIST' }, 4: { command: 'HDG' }, 5: { command: 'ALT' },
  8: { ui: 'view' }, 9: { ui: 'pause' }, 12: { nudge: 'TRIM', by: 0.02 }, 13: { nudge: 'TRIM', by: -0.02 },
  14: { nudge: 'HDG', by: -5 }, 15: { nudge: 'HDG', by: 5 },
}
const PLAIN: Tuning = { sensitivity: 1, deadZone: 0.12, invertPitch: false, invertRoll: false, invertYaw: false }
const THROTTLE_PER_SEC = 0.4
/** 키는 켜짐과 꺼짐뿐이라 조종간이 끝까지 가는 데 시간을 둔다. */
const KEY_AXIS_PER_SEC = 4
/** 트림을 이만큼 누르고 있으면 이어서 움직인다. */
const TRIM_REPEAT_SEC = 0.4
const TRIM_PER_SEC = 0.2

const IN_CONTROL = '보조가 조종하고 있습니다. 직접 조작하려면 먼저 조종을 인수하세요.'
const COURSE_KEPT = '입문 보조가 고른 방향과 고도를 지키고 있습니다. 값을 바꾸면 그대로 따라갑니다.'
const TRIM_HELD = '자세 안정 보조가 트림을 맞추고 있습니다. 직접 맞추려면 {KeyH} 키로 직접 조종으로 바꾸세요.'
const degreesOf = (rad: number) => Math.round((rad * 180 / Math.PI + 360) % 360)
/** 무반응 구간을 뺀 나머지를 처음부터 끝까지로 펴고, 감도만큼 가운데의 반응을 키우거나 줄인다. */
const stickValue = (v: number, { deadZone, sensitivity }: Tuning) => Math.abs(v) < deadZone ? 0 : Math.sign(v) * Math.min(1, (Math.abs(v) - deadZone) / (1 - deadZone)) ** (1 / sensitivity)

/** 키보드, 마우스, 게임패드를 하나의 Controls로 모은다. 비행 상태는 읽기만 하고 희망값만 들고 있다. */
export function createPilotInput(sessionId: string, first: SimFrame, options: { pad(): PadState | null; onUi(action: UiAction): void; onRefused?(reason: string): void; powerHeld?(): string | null; tune?(): Tuning }) {
  const held = new Set<string>()
  const keyAxis = { pitch: 0, roll: 0, yaw: 0 }
  let now = first
  let edges: string[] = []
  let seq = first.acknowledgedSeq
  let gearSeq = 0
  let trimHeldSec = 0
  let grabbed: ControlId | null = null
  let toldHeld = false
  let padButtons: readonly number[] | null = null
  const want: Wanted & { gearDown: boolean } = { throttle01: 0, flap01: 0, trim: 0, hdgDeg: 0, altM: 0, gearDown: true }

  /** 희망값을 비행 계산이 확인한 값으로 되돌린다. */
  function confirm(f: SimFrame) {
    Object.assign(want, {
      throttle01: f.throttle01, flap01: f.flapTarget, trim: f.trim, gearDown: f.gearDown,
      hdgDeg: degreesOf(f.assist.hdgRad), altM: Math.round(f.assist.altM),
    })
  }
  confirm(first)
  let sent = ''
  const compose = (axes: { pitch: number; roll: number; yaw: number; brake01: number }) => ({
    ...axes, throttle01: want.throttle01, flap01: want.flap01, gearDown: want.gearDown, trim: want.trim,
  })
  sent = JSON.stringify(compose({ pitch: 0, roll: 0, yaw: 0, brake01: 0 }))

  /** 보조가 맡고 있어 받을 수 없는 조작이면 이유를 돌려준다. */
  const kept = (id: ControlId) => now.assist.mode === 'auto' && (id === 'HDG' ? now.assist.hdgOn : id === 'ALT' && now.assist.altOn)
  const locked = (id: ControlId) => now.assist.mode === 'auto' && !['ASSIST', 'LIGHT', 'MAP'].includes(id) && !kept(id) ? IN_CONTROL
    : now.assist.mode === 'stable' && id === 'TRIM' ? TRIM_HELD : id === 'POWER' ? options.powerHeld?.() ?? null : null

  /** 조작면 하나의 명령. value가 없으면 누른 것이다. 받아들일 수 없으면 이유를 돌려준다. */
  function command(id: ControlId, value?: number): string | null {
    const reason = locked(id)
    if (reason) return reason
    if (value === undefined && kept(id)) return COURSE_KEPT
    switch (id) {
      case 'POWER': want.throttle01 = clamp(value ?? want.throttle01, 0, 1); break
      case 'FLAP': want.flap01 = value ?? (want.flap01 >= 1 ? 0 : want.flap01 + 0.5); break
      case 'TRIM': want.trim = clamp(value ?? 0, -1, 1); break
      case 'GEAR': want.gearDown = !want.gearDown; gearSeq = seq + 1; break
      case 'HDG':
        if (value === undefined) edges.push('hold:hdg')
        else { want.hdgDeg = (value % 360 + 360) % 360; edges.push(`hdg:${want.hdgDeg}`) }
        break
      case 'ALT':
        if (value === undefined) edges.push('hold:alt')
        else { want.altM = clamp(value, 50, MAX_ALTITUDE_M); edges.push(`alt:${want.altM}`) }
        break
      case 'ASSIST':
        // 넘겨받는 순간의 출력, 장치, 트림에서 이어 간다.
        confirm(now)
        edges.push(now.assist.mode === 'stable' ? 'assist:manual' : 'assist:stable')
        break
      case 'LIGHT': options.onUi('light')
    }
    return null
  }
  function act(key: Key) {
    if ('ui' in key) return options.onUi(key.ui)
    if ('held' in key) return
    if ('order' in key) return void edges.push(key.order)
    const id = 'command' in key ? key.command : key.nudge
    const refused = 'command' in key ? command(id) : command(id, { HDG: want.hdgDeg, ALT: want.altM, TRIM: want.trim }[key.nudge] + key.by)
    if (refused) options.onRefused?.(refused)
  }
  function release(frame: SimFrame) {
    held.clear()
    Object.assign(keyAxis, { pitch: 0, roll: 0, yaw: 0 })
    edges = []
    grabbed = null
    confirm(frame)
  }

  return {
    want: want as Readonly<typeof want>,
    get grabbed() { return grabbed },
    command, release,
    /** 지상 서비스와 관제에 보내는 명령. 다음 입력에 실려 기록에도 남는다. */
    order(edge: string) { edges.push(edge) },
    /** 입문 보조로 되돌린다. */
    engageAuto() { edges.push('assist:auto') },
    grab(id: ControlId): string | null {
      const reason = locked(id)
      if (!reason) grabbed = id
      return reason
    },
    drop() { grabbed = null },
    /** 처리한 키면 true. 부르는 쪽이 브라우저 기본 동작을 막는다. 누르고 있어 되풀이된 입력은 새로 누른 것으로 치지 않는다. */
    key(code: string, down: boolean, repeat = false): boolean {
      const key = PILOT_KEYS[code]
      if (!key) return false
      if (!down) held.delete(code)
      else if (!repeat && !held.has(code)) { held.add(code); act(key) }
      return true
    },
    /** 화면을 그릴 때마다 부른다. 지난번과 달라진 것이 없으면 null이다. */
    sample(frame: SimFrame, dtSec: number): Controls | null {
      now = frame
      // 극지에서 방위의 기준이 바뀌면 비행 계산이 고른 방향도 함께 돌린다.
      if (frame.acknowledgedSeq >= seq && !edges.length) want.hdgDeg = degreesOf(frame.assist.hdgRad)
      if (frame.rejection?.control === 'GEAR' && frame.rejection.seq >= gearSeq) want.gearDown = frame.gearDown

      const pad = options.pad()
      if (!pad && padButtons) { padButtons = null; release(frame); options.onUi('unplugged') }
      if (pad) {
        const before = padButtons
        padButtons = [...pad.buttons]
        pad.buttons.forEach((v, i) => { if (v > 0.5 && !((before?.[i] ?? 0) > 0.5) && PAD_BUTTONS[i]) act(PAD_BUTTONS[i]) })
      }
      const button = (i: number) => pad?.buttons[i] ?? 0
      const keys = (plus: string, minus: string) => Number(held.has(plus)) - Number(held.has(minus))
      const tuning = options.tune?.() ?? PLAIN, step = KEY_AXIS_PER_SEC * tuning.sensitivity * dtSec
      const axis = (name: keyof typeof keyAxis, plus: string, minus: string, stick = 0, invert: boolean) => {
        const target = keys(plus, minus)
        keyAxis[name] += clamp(target - keyAxis[name], -step, step)
        return clamp(keyAxis[name] + stickValue(invert ? -stick : stick, tuning), -1, 1)
      }
      const auto = frame.assist.mode === 'auto'
      const power = keys('KeyW', 'KeyS') + button(7) - button(6)
      // 받아 주지 않는 동안 희망값이 쌓이면 움직이기 시작할 때 갑자기 출력이 오른다.
      const reason = options.powerHeld?.()
      if (reason) want.throttle01 = 0
      if (reason && power > 0 && !auto && !toldHeld) options.onRefused?.(reason)
      toldHeld = power > 0
      if (!reason && power && !auto && grabbed !== 'POWER') want.throttle01 = clamp(want.throttle01 + power * THROTTLE_PER_SEC * dtSec, 0, 1)

      const trim = keys('PageUp', 'PageDown') + Math.round(button(12)) - Math.round(button(13))
      trimHeldSec = trim ? trimHeldSec + dtSec : 0
      if (trimHeldSec > TRIM_REPEAT_SEC && !locked('TRIM')) want.trim = clamp(want.trim + trim * TRIM_PER_SEC * dtSec, -1, 1)

      const next = compose({
        pitch: axis('pitch', 'ArrowDown', 'ArrowUp', pad?.axes[1], tuning.invertPitch), roll: axis('roll', 'ArrowRight', 'ArrowLeft', pad?.axes[0], tuning.invertRoll),
        yaw: axis('yaw', 'KeyD', 'KeyA', pad?.axes[2], tuning.invertYaw),
        brake01: Math.max(Number(held.has('Space') || grabbed === 'BRAKE'), button(1)),
      })
      const text = JSON.stringify(next)
      if (text === sent && !edges.length) return null
      sent = text
      const controls: Controls = { sessionId, seq: ++seq, tick: frame.tick + 1, ...next, edges }
      edges = []
      return controls
    },
  }
}
export type PilotInput = ReturnType<typeof createPilotInput>

/** 게임패드 기능이 없거나 막힌 브라우저도 있다. 매 화면마다 부르므로 오류가 새면 비행이 멈춘다. */
const pads = () => { try { return navigator.getGamepads() } catch { return [] } }
// 표준 배열이 아니면 어느 축이 방향타인지 알 수 없어 엉뚱한 입력이 들어간다.
const standardPad = () => pads().find(p => p?.connected && p.mapping === 'standard')
/** 지원하는 게임패드만 짧게 떨린다. */
export const rumble = (strength01: number, ms: number) => {
  void standardPad()?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strength01, weakMagnitude: strength01 / 2 }).catch(() => {})
}
export function readGamepad(): PadState | null {
  const pad = standardPad()
  return pad ? { axes: pad.axes, buttons: pad.buttons.map(b => b.value) } : null
}
