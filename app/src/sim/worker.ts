import { createEarthGround, createGround } from '../world/ground'
import { openAll, openRegion } from '../world/packs'
import { regionOf } from '../world/regions'
import type { SurfaceProvider } from '../world/SurfaceProvider'
import { createLagWatch, createTickClock } from './clock'
import { createHost, type FlightConfig } from './host'
import type { WorkerReply, WorkerRequest } from './link'

const LOOP_MS = 8
/** 앞으로 지날 곳의 지면 자료를 확인하는 간격 */
const PREPARE_MS = 500

let host: ReturnType<typeof createHost>
let clock = createTickClock(), lag = createLagWatch()
let rate = 0
let last = 0
let ground: SurfaceProvider | null = null
let preparedAt = 0
let timer: ReturnType<typeof setTimeout>

function send(events: WorkerReply['events'], applied: WorkerReply['applied'], load: Pick<WorkerReply, 'tickMs' | 'behind'> = {}) {
  const reply: WorkerReply = { ...load, state: host.state, events, applied, done: host.done, ground: { blocked: host.waiting !== '', failures: ground?.failures ?? 0 } }
  postMessage(reply)
}

function loop() {
  const now = performance.now()
  const ticks = clock.advance(now - last, rate)
  last = now
  if (now - preparedAt > PREPARE_MS) { preparedAt = now; host.prepare() }
  // 이미 끝난 비행이면 진행할 틱이 없어도 알린다. 답이 없으면 연결이 끊긴 것으로 보인다.
  if (ticks || host.done) {
    const started = performance.now(), { events, applied } = host.advance(ticks)
    send(events, applied, { tickMs: ticks ? (performance.now() - started) / ticks : undefined, behind: lag.note(ticks, clock.lost, now) })
  }
  if (!host.done) timer = setTimeout(loop, LOOP_MS)
}

async function groundOf({ route, free }: FlightConfig) {
  if (free) { await openAll(); return createEarthGround() }
  if (!route) return null
  const { id } = regionOf(route.fromId)!
  await openRegion(id)
  return createGround(id)
}

async function handle(data: WorkerRequest) {
  switch (data.type) {
    case 'start':
      ground = await groundOf(data.config)
      host = createHost(data.config, data.from, data.replay, ground)
      host.prepare()
      return send([], [])
    case 'controls':
      return host.push(data.controls)
    case 'run':
      clearTimeout(timer)
      if (!rate) { clock = createTickClock(); last = performance.now() }
      rate = data.rate
      lag = createLagWatch()
      return loop()
    case 'retry':
      return ground?.retry()
    case 'hold':
      clearTimeout(timer)
      rate = 0
      return send([], [])
  }
}
// 구역 자료를 여는 동안 온 명령은 순서대로 뒤에 이어 처리한다. 약속 안에서 난 오류도 Worker의 오류로 알려야 화면이 다시 연결한다.
let queue = Promise.resolve()
onmessage = ({ data }: MessageEvent<WorkerRequest>) => { queue = queue.then(() => handle(data)).catch(e => { setTimeout(() => { throw e }) }) }
