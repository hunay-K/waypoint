import { afterEach, describe, expect, it } from 'vitest'
import { actionOf, bind, keyName, KEY_ACTIONS, setBindings, swap, withKeys } from '../src/input/keys'
import { DEFAULTS, parseSettings } from '../src/settings'

afterEach(() => setBindings({}))

describe('키 재지정', () => {
  it('바꾸기 전에는 기본 키가 그대로 동작한다', () => {
    for (const [action] of KEY_ACTIONS) expect(actionOf(action)).toBe(action)
    expect(actionOf('KeyQ')).toBeNull()
  })
  it('바꾼 키만 그 동작을 하고, 원래 키는 놓인다', () => {
    const next = bind({}, 'KeyG', 'KeyQ')
    expect(next).toEqual({ keys: { KeyG: 'KeyQ' } })
    setBindings({ KeyG: 'KeyQ' })
    expect(actionOf('KeyQ')).toBe('KeyG')
    expect(actionOf('KeyG')).toBeNull()
  })
  it('다른 동작이 쓰는 키는 거절하고 그 동작을 알린다', () => {
    expect(bind({}, 'KeyG', 'KeyF')).toEqual({ taken: 'KeyF' })
    // 다른 동작에서 놓인 키는 쓸 수 있다.
    expect(bind({ KeyF: 'KeyQ' }, 'KeyG', 'KeyF')).toEqual({ keys: { KeyF: 'KeyQ', KeyG: 'KeyF' } })
  })
  it('두 동작의 키를 맞바꾼다', () => {
    const keys = swap({}, 'KeyG', 'KeyF')
    setBindings(keys)
    expect([actionOf('KeyF'), actionOf('KeyG')]).toEqual(['KeyG', 'KeyF'])
  })
  it('기본 키로 되돌리면 저장할 것이 남지 않는다', () => {
    expect(bind({ KeyG: 'KeyQ' }, 'KeyG', 'KeyG')).toEqual({ keys: {} })
  })
  it('창 조작과 브라우저가 쓰는 키는 받지 않는다', () => {
    for (const code of ['Escape', 'Tab', 'Enter', 'F5', 'ControlLeft', 'MetaLeft', 'AltRight', '']) expect(bind({}, 'KeyG', code)).toEqual({ reserved: true })
  })
  it('화면의 문구는 지금 키의 이름을 쓴다', () => {
    expect(withKeys('{KeyE} 키로 응답, {ArrowUp}{Space}')).toBe('E 키로 응답, ↑Space')
    setBindings({ KeyE: 'Numpad5', ArrowUp: 'KeyU' })
    expect(withKeys('{KeyE} 키로 응답, {ArrowUp}')).toBe('숫자판 5 키로 응답, U')
    expect(keyName('Comma')).toBe(',')
  })
})

describe('설정 저장', () => {
  it('저장이 없거나 깨졌으면 기본값이다', () => {
    for (const text of [null, '', '{', '[]', '7', 'null']) expect(parseSettings(text)).toEqual(DEFAULTS)
  })
  it('저장한 값을 그대로 읽는다', () => {
    const saved = { ...DEFAULTS, quality: 'high', units: 'aviation', keys: { KeyG: 'KeyQ' }, invertPitch: true, volume: 0.3, scale: 125 }
    expect(parseSettings(JSON.stringify(saved))).toEqual(saved)
  })
  it('모르는 값과 범위를 벗어난 값은 그 항목만 기본값으로 읽는다', () => {
    const read = parseSettings(JSON.stringify({ quality: 'ultra', sensitivity: 99, deadZone: -1, volume: 'loud', lowData: 1, scale: 300, units: 'aviation', secret: 1 }))
    expect(read).toEqual({ ...DEFAULTS, units: 'aviation' })
  })
  it('서로 부딪히는 키가 저장돼 있으면 키만 기본값으로 읽는다', () => {
    expect(parseSettings(JSON.stringify({ units: 'aviation', keys: { KeyG: 'KeyF' } }))).toEqual({ ...DEFAULTS, units: 'aviation' })
    expect(parseSettings(JSON.stringify({ keys: { KeyG: 'Tab' } })).keys).toEqual({})
    expect(parseSettings(JSON.stringify({ keys: { __proto__x: 'KeyQ', KeyG: 3 } })).keys).toEqual({})
    // 맞바꾼 두 키는 서로의 기본 키를 쓰지만 부딪히지 않는다.
    expect(parseSettings(JSON.stringify({ keys: { KeyG: 'KeyF', KeyF: 'KeyG' } })).keys).toEqual({ KeyG: 'KeyF', KeyF: 'KeyG' })
  })
})
