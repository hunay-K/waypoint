import { specOf } from '../aircraft/specs'
import type { AircraftId, Controls, FlightEvent, V3 } from '../domain/types'
import { auroraWorld, type TrainingPlan } from '../world/aurora'
import { freeWorld, type FreePlan } from '../world/freeWorld'
import { routeWorld, type RoutePlan } from '../world/routeWorld'
import type { Weather } from '../weather/weather'
import type { SurfaceProvider } from '../world/SurfaceProvider'
import { testFieldWorld, type Drill } from '../world/testField'
import { neutral, settle, type Environment, type SimState, type Start } from './state'
import { step } from './step'

/** 같은 비행을 다시 만드는 데 필요한 출발 조건 전부 */
export interface FlightConfig {
  sessionId: string
  /** 없으면 하늬 12다. M3까지의 비행 저장에는 적혀 있지 않다. */
  aircraft?: AircraftId
  start: Start
  wind: { windEnuMps: V3; gustMps: number }
  route?: RoutePlan
  training?: TrainingPlan
  free?: FreePlan
  drill?: Drill
}
/** 입력이 실제로 처음 적용된 틱 */
export interface Applied { tick: number; controls: Controls }
export interface Recording { inputs: readonly Applied[]; endTick: number }
export interface Batch { events: FlightEvent[]; applied: Applied[] }

/** 한 비행이 벌어지는 곳. 지면과 바람을 알려 주고, 한 틱 뒤에 지상 서비스와 관제를 진행한다. */
export interface World {
  create(): SimState
  env(s: SimState): Environment
  /** 준비 중에 제동을 걸어 두는 것처럼 조종 입력에 앞서는 규칙 */
  before?(s: SimState, input: Controls): Controls
  after?(before: SimState, next: SimState, input: Controls): { next: SimState; events: FlightEvent[] }
  /** 곧 필요한 지면 자료를 미리 요청한다. */
  prepare?(s: SimState): void
  /** 화면에 그릴 주변 항공기 */
  others?(s: SimState): Other[]
  weather?(s: SimState): Weather
}
/** 주변 항공기의 위치. altitudeM이 null이면 지면에 놓는다. */
export interface Other { id: string; lonDeg: number; latDeg: number; altitudeM: number | null; headingRad: number; pitchRad: number }
export function worldOf(config: FlightConfig, ground: SurfaceProvider | null = null): World {
  const spec = specOf(config.aircraft)
  return config.route ? routeWorld(config, config.route, ground, spec) : config.free ? freeWorld(config, config.free, ground, spec) : config.training ? auroraWorld(config, config.training, spec) : testFieldWorld(config.start, config.wind, spec, config.drill)
}

const DT = 1 / 60

/**
 * 한 비행의 고정 틱 계산. 화면이나 Worker를 모르므로 시험에서는 직접 부른다.
 * replay를 주면 조종 입력을 받지 않고 기록한 틱에 같은 입력을 적용한다.
 */
export function createHost(config: FlightConfig, from: SimState | null = null, replay: Recording | null = null, ground: SurfaceProvider | null = null) {
  const world = worldOf(config, ground), spec = specOf(config.aircraft)
  let state = from ?? world.create()
  // 이어받은 비행은 이전 세션의 관제 예약을 지우고 현재 위치로 다시 만든다.
  let current: Controls = { ...neutral(state, config.sessionId), edges: from?.ops ? ['ops:resume'] : [] }
  // 이어서 시작할 때 조종간을 놓은 것도 입력이므로 기록에 남긴다.
  let pending: Controls | null = from && !replay ? current : null
  let lastSeq = state.acknowledgedSeq
  let nextInput = 0
  let stopped = state.ended
  let waiting = ''

  return {
    get state() { return state },
    get waiting() { return waiting },
    prepare: () => world.prepare?.(state),
    get done() { return stopped || (!!replay && state.tick >= replay.endTick) },
    push(controls: Controls) {
      if (replay || controls.sessionId !== config.sessionId || controls.seq <= lastSeq) return
      lastSeq = controls.seq
      pending = { ...controls, edges: [...pending?.edges ?? [], ...controls.edges] }
    },
    advance(ticks: number): Batch {
      const out: Batch = { events: [], applied: [] }
      for (let i = 0; i < ticks && !this.done; i++) {
        const tick = state.tick + 1
        if (replay?.inputs[nextInput]?.tick === tick) pending = replay.inputs[nextInput++].controls
        const env = world.env(state)
        const input = { ...pending ?? current, tick }
        let missing: Extract<FlightEvent, { type: 'groundMissing' }> | undefined, result: ReturnType<typeof step> | null = null
        if (state.placing) {
          const { posM, headingRad } = state.placing
          const placed = settle(spec, state, posM, headingRad, env)
          if (placed) { state = { ...placed, placing: null }; i--; continue }
          missing = { type: 'groundMissing', id: `place:${tick}`, tick, tileId: env.tileId(posM) }
        } else {
          result = step(state, world.before?.(state, input) ?? input, env, spec, DT)
          missing = result.events.find(e => e.type === 'groundMissing')
        }
        if (missing || !result) {
          // 입력을 그대로 들고 기다린다. 같은 틱의 대기는 한 번만 알린다.
          if (missing && missing.id !== waiting) out.events.push(missing)
          waiting = missing?.id ?? ''
          break
        }
        waiting = ''
        if (pending) out.applied.push({ tick, controls: input })
        pending = null
        current = { ...input, edges: [] }
        const after = result.next.ended ? undefined : world.after?.(state, result.next, input)
        state = after?.next ?? result.next
        const events = [...result.events, ...after?.events ?? []]
        out.events.push(...events)
        stopped = state.ended || events.some(e => e.type === 'failed')
      }
      return out
    },
  }
}
