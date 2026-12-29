import { jets, launch, newPilot, tick as v1Tick, type V1Flight } from 'virtual:v1'
import { comfortStep, type Comfort } from '../domain/comfort'
import { balance } from '../domain/pilot'
import type { AircraftId, FlightEvent } from '../domain/types'
import type { FlightModel } from './FlightModel'
import { clamp } from './math'

export interface V1Setup {
  sessionId: string
  aircraft: AircraftId
  regionIndex: number
  aid: boolean
  goalIds: readonly string[]
  toAirportId: string
}

interface V1State {
  f: V1Flight; comfort: Comfort; tick: number; climbMps: number
  /** 직전 틱에 기수와 날개가 돈 각도(rad). 1.0.0까지의 저장에는 없다. */
  turn?: { pitch: number; roll: number }
}

/** 직접 조종에서 기수와 날개가 도는 가장 빠른 속도(rad/s). 기종의 민첩성을 곱한다. */
const TURN_RPS = { pitch: 0.14, roll: 0.5 }
/** 시제품은 키를 누르는 순간 가장 빠르게 돌아 기체가 가볍게 튄다. 도는 힘은 절반만 쓰고 이 시간에 걸쳐 붙게 한다. */
const TURN_SHARE = 0.5, TURN_LAG_SEC = 0.35

/** V1 단축 비행을 본편 인터페이스에 연결한다. 비행 규칙은 루트 src/core.js를 쓰고, 직접 조종의 회전만 묵직하게 늦춘다. */
export function createV1Flight(setup: V1Setup, resume?: unknown): FlightModel & { state: V1State } {
  const i = balance.aircraft.findIndex(a => a.id === setup.aircraft)
  const state = resume as V1State | undefined ?? {
    // 자격과 소유권은 본편 도메인이 이미 확인했다. V1 검사는 통과시키기만 한다.
    f: launch({ ...newPilot(), xp: 1e6, rep: 1e6, owned: [i] }, i, i > 1 ? 0 : setup.regionIndex)!,
    comfort: { ok: true, streak: 0 }, tick: 0, climbMps: 0,
  }
  const { f } = state
  if (!resume) f.aid = setup.aid
  const event = (name: string) => ({ id: `${setup.sessionId}:${name}`, tick: state.tick })
  const target = () => f.gates[f.index] ?? { x: 0, y: 0, z: f.dist }
  const signals = i >= 4

  return {
    state,
    snapshot: () => structuredClone(state),
    read: () => ({
      tick: state.tick, speedMps: f.speed, altitudeM: f.y, climbMps: state.climbMps, headingRad: f.yaw, throttle01: f.throttle,
      gearDown: f.gear, flap01: f.flap ? 1 : 0, aid: f.aid, airborne: f.air,
      quality: i === 0 ? state.comfort.ok : f.smooth, goalsDone: f.index, distanceM: Math.max(0, target().z - f.z),
      respond: f.hint !== '', slow: signals && f.index < f.gates.length && Math.abs(target().z - f.z) < 175,
    }),
    step(c) {
      if (f.done) return []
      if (c.edges.includes('aid')) f.aid = !f.aid
      if (!f.aid) {
        f.throttle = c.throttle01
        f.gear = c.gearDown
        f.flap = c.flap01 >= 0.5
      }
      // shortcut: V1 조종은 눌림 여부만 받는다. 아날로그 축은 M2 물리 모델에서 그대로 쓴다.
      const keys = new Set<string>()
      if (c.roll > 0.5) keys.add('ArrowRight')
      if (c.roll < -0.5) keys.add('ArrowLeft')
      if (c.pitch > 0.5) keys.add('ArrowDown')
      if (c.pitch < -0.5) keys.add('ArrowUp')
      if (c.yaw > 0.5) keys.add('KeyD')
      if (c.yaw < -0.5) keys.add('KeyA')
      if (c.brake01 > 0.5) keys.add('Space')
      if (c.edges.includes('respond')) keys.add('KeyE')

      const before = { index: f.index, pitch: f.pitch, roll: f.roll, y: f.y }
      v1Tick(f, keys, 1 / 60)
      const turned = { pitch: f.pitch - before.pitch, roll: f.roll - before.roll }, last = state.turn ?? turned
      state.turn = turned
      if (!f.aid && !f.done) for (const axis of ['pitch', 'roll'] as const) {
        const most = TURN_RPS[axis] * jets[i][4] / 60
        turned[axis] = last[axis] + (clamp(turned[axis] * TURN_SHARE, -most, most) - last[axis]) * (1 - Math.exp(-1 / 60 / TURN_LAG_SEC))
        f[axis] = before[axis] + turned[axis]
      }
      state.tick++
      state.climbMps = (f.y - before.y) * 60
      state.comfort = comfortStep(state.comfort, f.roll, (f.roll - before.roll) * 60, f.air)

      const events: FlightEvent[] = []
      if (f.index > before.index) {
        const goalId = setup.goalIds[before.index]
        events.push({ type: 'goal', ...event(goalId), goalId })
      }
      if (f.done) {
        events.push(f.ok
          ? { type: 'arrived', ...event('arrived'), airportId: setup.toAirportId, quality: this.read().quality }
          : { type: 'failed', ...event('failed'), reason: f.reason! })
      }
      return events
    },
  }
}
