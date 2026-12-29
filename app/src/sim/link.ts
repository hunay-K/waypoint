import { specOf } from '../aircraft/specs'
import type { Controls, FlightEvent } from '../domain/types'
import { blend, toFrame, type SimFrame } from './frame'
import { worldOf, type Applied, type FlightConfig, type Recording } from './host'
import type { SimState } from './state'

export type WorkerRequest =
  | { type: 'start'; config: FlightConfig; from: SimState | null; replay: Recording | null }
  | { type: 'controls'; controls: Controls }
  | { type: 'run'; rate: number }
  | { type: 'hold' }
  /** 실패한 지면 자료를 기다리지 않고 바로 다시 받는다. */
  | { type: 'retry' }
/** 지면 자료를 기다리느라 틱이 멈춰 있으면 blocked이고, failures는 같은 타일을 잇달아 받지 못한 횟수다. */
export interface GroundStatus { blocked: boolean; failures: number }
export interface WorkerReply {
  state: SimState; events: FlightEvent[]; applied: Applied[]; done: boolean; ground?: GroundStatus
  /** 이번 묶음에서 한 틱을 계산하는 데 걸린 시간 */
  tickMs?: number
  /** 지금 배속만큼 계산하지 못해 시간을 계속 버리고 있음 */
  behind?: boolean
}
export type WorkerLike = Pick<Worker, 'terminate'> & {
  postMessage(message: WorkerRequest): void
  onmessage: ((e: MessageEvent<WorkerReply>) => void) | null
  onerror: ((e: ErrorEvent) => void) | null
}
/** reconnected: 마지막 상태로 다시 만들고 멈춰 있음. broken: 다시 만들어도 응답이 없음 */
export type LinkNotice = 'reconnected' | 'broken'

const LATE_MS = 500
const LOST_MS = 2000
/** 새로 띄운 Worker의 첫 응답은 모듈과 구역 자료를 내려받는 시간까지 기다린다. */
const FIRST_MS = 10_000
/** 확인 사이가 이보다 길면 화면이 멈춘 것이므로 Worker의 침묵으로 세지 않는다. */
const CHECK_GAP_MS = 100

export function createLink(options: {
  config: FlightConfig
  replay?: Recording
  /** false면 입력 기록을 모으지 않는다. 한 시간이 넘는 실지형 비행은 재생하지 않고 저장 지점만 남긴다. */
  record?: boolean
  /** 앞선 비행을 이어 갈 때의 마지막 상태와 그때까지의 입력 기록 */
  resume?: { state: SimState; inputs: readonly Applied[] }
  spawn(): WorkerLike
  onNotice(notice: LinkNotice): void
  onBatch?(reply: WorkerReply): void
}) {
  const { config, replay = null, onNotice } = options
  const world = worldOf(config)
  const inputs: Applied[] = [...options.resume?.inputs ?? []]
  let worker: WorkerLike | null = null
  let state: SimState | null = options.resume?.state ?? null
  let before: SimFrame | null = null
  let latest: SimFrame | null = null
  let ground: GroundStatus = { blocked: false, failures: 0 }
  let receivedAt = 0, gapMs = 16
  let running = false, rate = 1
  let silentMs = 0, checkedAt = 0, attempts = 0, heard = false

  function connect() {
    const mine = worker = options.spawn()
    silentMs = 0
    heard = false
    mine.onmessage = e => { if (worker === mine) receive(e.data) }
    mine.onerror = () => { if (worker === mine) reconnect() }
    mine.postMessage({ type: 'start', config, from: replay ? null : state, replay })
  }
  function reconnect() {
    worker?.terminate()
    worker = null
    running = false
    if (attempts++ >= 2) return onNotice('broken')
    connect()
    onNotice('reconnected')
  }
  function receive(reply: WorkerReply) {
    silentMs = 0
    heard = true
    state = reply.state
    ground = reply.ground ?? ground
    if (options.record !== false) inputs.push(...reply.applied)
    const now = performance.now()
    before = latest
    latest = toFrame(state, config.sessionId, world.env(state), specOf(config.aircraft))
    gapMs = Math.min(100, Math.max(8, now - receivedAt))
    receivedAt = now
    if (running) attempts = 0
    if (reply.done) running = false
    options.onBatch?.(reply)
  }
  connect()

  return {
    /** 가장 최근에 받은 틱의 전체 상태와 표시 프레임. 계기는 frame만 읽는다. */
    get state() { return state },
    get frame() { return latest },
    get running() { return running },
    get ground() { return ground },
    /** 주변 항공기와 기체가 있는 곳의 날씨. 화면에만 쓴다. */
    get others() { return state && world.others?.(state) || [] },
    get weather() { return state && world.weather?.(state) || null },
    retryGround: () => worker?.postMessage({ type: 'retry' }),
    get late() { return running && silentMs > LATE_MS },
    /** 두 틱 사이를 이은 그리기용 프레임. 한 틱만큼 늦지만 화면 주기와 무관하게 부드럽다. */
    view: (now: number) => before && latest && running ? blend(before, latest, (now - receivedAt) / gapMs) : latest,
    /** 화면을 그릴 때마다 부른다. 멈춰 있는 동안에는 검사하지 않는다. */
    check(now: number) {
      const passed = Math.min(CHECK_GAP_MS, Math.max(0, now - checkedAt))
      checkedAt = now
      if (!worker || (state && !running)) { silentMs = 0; return }
      silentMs += passed
      if (silentMs > (heard ? LOST_MS : FIRST_MS)) reconnect()
    },
    send: (controls: Controls) => worker?.postMessage({ type: 'controls', controls }),
    run(next: number) { rate = next; running = true; silentMs = 0; worker?.postMessage({ type: 'run', rate }) },
    hold() { running = false; worker?.postMessage({ type: 'hold' }) },
    recording: (): Recording => ({ inputs: [...inputs], endTick: state?.tick ?? 0 }),
    dispose() { worker?.terminate(); worker = null },
  }
}
export type Link = ReturnType<typeof createLink>

export const spawnWorker = (): WorkerLike => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
