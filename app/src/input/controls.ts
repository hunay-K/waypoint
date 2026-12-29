import type { Controls } from '../domain/types'
import type { Reading } from '../sim/FlightModel'

/** 비행 조작 키. 이 목록의 키만 브라우저 기본 동작을 막는다. */
export const FLIGHT_KEYS = new Set([
  'KeyW', 'KeyS', 'KeyA', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyG', 'KeyF', 'KeyH', 'KeyE',
])

/** held는 누르고 있는 키, pressed는 이번 틱에 새로 눌린 키다. 다른 입력 장치도 같은 Controls로 변환한다. */
export function sampleControls(held: ReadonlySet<string>, pressed: readonly string[], now: Reading, sessionId: string): Controls {
  const axis = (plus: string, minus: string) => Number(held.has(plus)) - Number(held.has(minus))
  const edges: string[] = []
  if (pressed.includes('KeyH')) edges.push('aid')
  if (pressed.includes('KeyE')) edges.push('respond')
  return {
    sessionId, seq: now.tick + 1, tick: now.tick + 1,
    pitch: axis('ArrowDown', 'ArrowUp'), roll: axis('ArrowRight', 'ArrowLeft'), yaw: axis('KeyD', 'KeyA'),
    throttle01: Math.min(1, Math.max(0, now.throttle01 + axis('KeyW', 'KeyS') * 0.58 / 60)),
    brake01: Number(held.has('Space')), trim: 0,
    gearDown: now.gearDown !== pressed.includes('KeyG'),
    flap01: (now.flap01 >= 0.5) !== pressed.includes('KeyF') ? 1 : 0,
    edges,
  }
}
