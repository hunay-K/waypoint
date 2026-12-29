/** 바꿀 수 있는 조작. 왼쪽의 기본 키가 동작의 이름을 겸하고, 비행 코드는 항상 이 이름으로 판단한다. */
export const KEY_ACTIONS = [
  ['KeyW', '출력 올리기'], ['KeyS', '출력 내리기'], ['ArrowUp', '기수 내리기'], ['ArrowDown', '기수 올리기'],
  ['ArrowLeft', '왼쪽으로 기울이기'], ['ArrowRight', '오른쪽으로 기울이기'], ['KeyA', '왼쪽 방향타와 조향'], ['KeyD', '오른쪽 방향타와 조향'],
  ['Space', '제동'], ['KeyG', '착륙 장치'], ['KeyF', '플랩'], ['PageUp', '트림: 기수 올림'], ['PageDown', '트림: 기수 내림'],
  ['KeyH', '조종 보조 전환'], ['KeyR', '방향 유지'], ['KeyV', '고도 유지'], ['Comma', '유지할 방향 줄이기'], ['Period', '유지할 방향 늘리기'],
  ['BracketLeft', '유지할 고도 낮추기'], ['BracketRight', '유지할 고도 높이기'], ['KeyE', '관제와 호출에 응답'],
  ['KeyC', '시점 전환'], ['KeyI', '평면 계기'], ['Home', '시선 복원'], ['KeyL', '계기 조명'], ['KeyT', '배속'], ['KeyP', '정지와 계속'],
] as const
export type KeyAction = (typeof KEY_ACTIONS)[number][0]
/** 기본값과 다른 키만 담는다. */
export type KeyBindings = { readonly [A in KeyAction]?: string }

const ACTIONS: readonly string[] = KEY_ACTIONS.map(([id]) => id)
export const isAction = (id: string): id is KeyAction => ACTIONS.includes(id)
/** 창을 닫거나 초점을 옮기는 키, 브라우저와 운영체제가 쓰는 키 */
const RESERVED = /^(|Escape|Tab|Enter|NumpadEnter|F\d+|(Control|Shift|Alt|Meta|OS)(Left|Right)|ContextMenu|CapsLock|Fn|PrintScreen|Unidentified)$/
export const reserved = (code: string) => RESERVED.test(code)

const at = (keys: KeyBindings, action: KeyAction) => keys[action] ?? action
const owner = (keys: KeyBindings, code: string) => KEY_ACTIONS.find(([id]) => at(keys, id) === code)?.[0] ?? null
const put = (keys: KeyBindings, action: KeyAction, code: string): KeyBindings => {
  const { [action]: _, ...rest } = keys
  return code === action ? rest : { ...rest, [action]: code }
}
/** 다른 동작이 쓰는 키면 taken으로 그 동작을, 받을 수 없는 키면 reserved를 돌려준다. */
export function bind(keys: KeyBindings, action: KeyAction, code: string): { keys: KeyBindings } | { taken: KeyAction } | { reserved: true } {
  if (reserved(code)) return { reserved: true }
  const taken = owner(keys, code)
  return taken && taken !== action ? { taken } : { keys: put(keys, action, code) }
}
export const swap = (keys: KeyBindings, a: KeyAction, b: KeyAction) => put(put(keys, a, at(keys, b)), b, at(keys, a))
export const clashes = (keys: KeyBindings) => new Set(ACTIONS.map(id => at(keys, id as KeyAction))).size < ACTIONS.length

let bound: KeyBindings = {}
export const setBindings = (keys: KeyBindings) => { bound = keys }
/** 눌린 키가 맡은 동작. 비행 화면은 e.code 대신 이 값을 쓴다. */
export const actionOf = (code: string): KeyAction | null => owner(bound, code)

const NAMES: Readonly<Record<string, string>> = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', PageUp: 'Page Up', PageDown: 'Page Down', Comma: ',', Period: '.', BracketLeft: '[', BracketRight: ']',
  Semicolon: ';', Quote: "'", Slash: '/', Backslash: '\\', Minus: '-', Equal: '=', Backquote: '`',
}
export const keyName = (code: string) => NAMES[code] ?? code.replace(/^Key|^Digit/, '').replace(/^Numpad/, '숫자판 ')
export const boundName = (action: KeyAction) => keyName(at(bound, action))
/** 문구의 {KeyE}를 그 동작에 지정한 키의 이름으로 바꾼다. */
export const withKeys = (text: string) => text.replace(/\{(\w+)\}/g, (all, id: string) => isAction(id) ? boundName(id) : all)
