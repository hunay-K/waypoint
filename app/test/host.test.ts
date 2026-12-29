import { readFile } from 'node:fs/promises'
import { describe, expect, test, vi } from 'vitest'
import { HANI12 } from '../src/aircraft/hani12'
import { readout } from '../src/cockpit/readout'
import type { Controls } from '../src/domain/types'
import { createTickClock } from '../src/sim/clock'
import { blend, toFrame } from '../src/sim/frame'
import { createHost, type FlightConfig, type Recording } from '../src/sim/host'
import { createLink, type LinkNotice, type WorkerLike, type WorkerRequest } from '../src/sim/link'
import { attitude, length, sub } from '../src/sim/math'
import { neutral } from '../src/sim/state'
import { testFieldEnvironment } from '../src/world/testField'
import { idle, routeConfig } from './route.helpers'

const config: FlightConfig = {
  sessionId: 's1', start: { place: 'runway', assist: 'stable', payloadKg: 850, fuelKg: 400, seed: 3 },
  wind: { windEnuMps: [3, 1, 0], gustMps: 1 },
}
const env = testFieldEnvironment(config.wind)
const frameOf = (host: ReturnType<typeof createHost>) => toFrame(host.state, config.sessionId, env, HANI12)

/** 이륙해서 선회하고 장치를 조작하는 60초 입력 */
function script(second: number): Partial<Controls> {
  return {
    throttle01: 1, flap01: second > 35 ? 0 : 0.5, gearDown: second < 32,
    pitch: second > 20 && second < 24 ? 0.6 : 0, roll: second > 36 && second < 42 ? 0.5 : 0,
    edges: second === 45 ? ['hold:alt'] : [],
  }
}
/** 화면이 fps로 도는 동안 입력을 보내며 60초를 난다. 입력은 1초마다 바뀐다. */
function record(fps: number) {
  const host = createHost(config)
  const clock = createTickClock()
  const inputs: Recording['inputs'][number][] = []
  let sent = -1, seq = 0
  while (host.state.tick < 3600) {
    const second = Math.floor(host.state.tick / 60)
    if (second !== sent) { sent = second; host.push({ ...neutral(host.state, 's1'), ...script(second), seq: ++seq }) }
    const left = 3600 - host.state.tick
    inputs.push(...host.advance(Math.min(left, clock.advance(1000 / fps, 1))).applied)
  }
  return { host, recording: { inputs, endTick: 3600 } }
}

describe('호스트', () => {
  test('Q06 같은 입력을 30, 60, 120 FPS로 재생해도 같은 틱의 위치와 계기, 판정이 같다', () => {
    const { host, recording } = record(60)
    expect(host.state.posM[2]).toBeGreaterThan(100)
    expect(attitude(host.state.qBodyToLocal).headingRad).not.toBeCloseTo(0, 1)
    const wanted = readout(frameOf(host), 'metric')
    for (const fps of [30, 60, 120]) {
      const again = createHost(config, null, recording)
      const clock = createTickClock()
      const events = []
      for (let i = 0; i < fps * 61 && !again.done; i++) events.push(...again.advance(clock.advance(1000 / fps, 1)).events)
      expect(again.state.tick).toBe(3600)
      expect(length(sub(again.state.posM, host.state.posM))).toBe(0)
      expect(readout(frameOf(again), 'metric')).toEqual(wanted)
      expect(again.state).toEqual(host.state)
      expect(events.map(e => e.type)).toEqual(host.state.goalIndex ? ['goal'] : [])
    }
  })

  test('한 틱이 돌기 전에 온 입력을 합쳐도 누름 명령을 잃지 않고 한 번만 처리한다', () => {
    const host = createHost(config)
    const base = neutral(host.state, 's1')
    host.push({ ...base, seq: 1, edges: ['hdg:90'] })
    host.push({ ...base, seq: 2, edges: ['hold:hdg'] })
    host.push({ ...base, seq: 3 })
    const { applied } = host.advance(4)
    expect(applied).toMatchObject([{ tick: 1, controls: { seq: 3, edges: ['hdg:90', 'hold:hdg'] } }])
    expect(host.state.assist.hdgOn).toBe(true)
    expect(host.state.acknowledgedSeq).toBe(3)
  })

  test('다른 세션의 입력과 지난 순번의 입력은 무시한다', () => {
    const host = createHost(config)
    const base = neutral(host.state, 's1')
    host.push({ ...base, seq: 5, throttle01: 0.5 })
    host.advance(1)
    host.push({ ...base, sessionId: 'old', seq: 9, throttle01: 1 })
    host.push({ ...base, seq: 4, throttle01: 1 })
    expect(host.advance(1).applied).toEqual([])
    expect(host.state.throttle01).toBe(0.5)
  })

  test('중간 상태에서 다시 이어도 끊기지 않은 기록으로 재생된다', () => {
    const first = createHost(config)
    first.push({ ...neutral(first.state, 's1'), seq: 1, throttle01: 1, yaw: 0.3 })
    const inputs = [...first.advance(300).applied]
    // Worker를 다시 만들면 붙어 있던 조종간 입력은 놓은 것으로 처리한다.
    const second = createHost(config, structuredClone(first.state))
    inputs.push(...second.advance(300).applied)
    expect(second.state.throttle01).toBe(1)
    const again = createHost(config, null, { inputs, endTick: 600 })
    while (!again.done) again.advance(8)
    expect(again.state).toEqual(second.state)
  })

  test('비행이 끝나면 더 진행하지 않고 끝난 이유를 한 번만 알린다', () => {
    const host = createHost({ ...config, start: { ...config.start, place: 'air', altitudeM: 40, assist: 'manual' } })
    host.push({ ...neutral(host.state, 's1'), seq: 1, pitch: -1, throttle01: 0 })
    const events = Array.from({ length: 200 }, () => host.advance(8).events).flat()
    expect(events.map(e => e.type)).toEqual(['failed'])
    const { tick } = host.state
    host.advance(8)
    expect(host.state.tick).toBe(tick)
    expect(host.done).toBe(true)
  })
})

describe('프레임', () => {
  test('지면 위 높이와 기준면 고도, 공기 속도와 지면 속도를 구분한다', () => {
    const wind = { windEnuMps: [0, 10, 0] as const, gustMps: 0 }
    const host = createHost({ ...config, start: { ...config.start, place: 'air', altitudeM: 300 }, wind })
    host.advance(1)
    const f = toFrame(host.state, 's1', testFieldEnvironment(wind), HANI12)
    expect(f.position).toMatchObject({ world: 'aurora' })
    expect(f.groundSpeedMps - f.airspeedMps).toBeCloseTo(10, 1)
    expect(f.altitudeM).toBeCloseTo(300, 0)
    expect(f.heightM).toBeLessThan(f.altitudeM)
    expect(toFrame({ ...host.state, posM: [0, 0, 10], groundM: null }, 's1', env, HANI12).heightM).toBeNull()
  })
  test('정지한 기체의 지면 위 높이는 0이다', () => {
    expect(frameOf(createHost(config)).heightM).toBe(0)
  })
  test('화면용 보간은 두 틱 사이의 위치와 자세를 잇고 끝에서는 마지막 틱과 같다', () => {
    const host = createHost({ ...config, start: { ...config.start, place: 'air' } })
    const a = frameOf(host)
    host.push({ ...neutral(host.state, 's1'), seq: 1, roll: 1 })
    host.advance(60)
    const b = frameOf(host)
    const at = (f: typeof a) => f.localM[1]
    expect(at(blend(a, b, 0.5))).toBeCloseTo((at(a) + at(b)) / 2, 6)
    expect(Math.hypot(...blend(a, b, 0.3).qBodyToLocal)).toBeCloseTo(1, 9)
    expect(blend(a, b, 1)).toBe(b)
  })
})

/** Worker와 같은 순서로 응답하는 가짜 Worker. 시간은 시험이 직접 흘린다. */
function fakeWorker() {
  let host: ReturnType<typeof createHost>
  const w: WorkerLike & { rate: number; dead: boolean; silent: boolean; tick(n: number): void; got: WorkerRequest[] } = {
    rate: 0, dead: false, silent: false, got: [], onmessage: null, onerror: null,
    postMessage(m) {
      const data = structuredClone(m)
      w.got.push(data)
      if (w.silent) return
      if (data.type === 'start') { host = createHost(data.config, data.from, data.replay); reply([], []) }
      if (data.type === 'controls') host.push(data.controls)
      if (data.type === 'run') w.rate = data.rate
      if (data.type === 'hold') { w.rate = 0; reply([], []) }
    },
    terminate() { w.dead = true },
    tick(n) { if (!w.dead && !w.silent && w.rate) { const out = host.advance(n); reply(out.events, out.applied) } },
  }
  const reply = (events: unknown[], applied: unknown[]) => w.onmessage?.({ data: structuredClone({ state: host.state, events, applied, done: host.done }) } as MessageEvent)
  return w
}

test('Worker: 이미 끝난 비행을 계속하라고 해도 침묵하지 않고 끝났다고 알린다', async () => {
  const replies: { done: boolean }[] = []
  vi.stubGlobal('postMessage', (r: { done: boolean }) => replies.push(r))
  vi.stubGlobal('onmessage', null)
  await import('../src/sim/worker')
  const send = (data: WorkerRequest) => (globalThis as unknown as Worker).onmessage!({ data } as MessageEvent)
  const flown = record(60)
  send({ type: 'start', config, from: { ...flown.host.state, ended: true }, replay: null })
  await vi.waitFor(() => expect(replies).toHaveLength(1))
  send({ type: 'run', rate: 1 })
  await vi.waitFor(() => expect(replies.slice(1)).toMatchObject([{ done: true }]))
  vi.unstubAllGlobals()
})

test('Worker: 지면 자료를 기다리는 동안에도 멈춘 까닭을 계속 알리고, 다시 시도하면 이어 간다', async () => {
  const replies: { state: { tick: number }; ground?: { blocked: boolean; failures: number } }[] = []
  let cut = true
  vi.resetModules()
  vi.stubGlobal('postMessage', (r: (typeof replies)[number]) => replies.push(r))
  vi.stubGlobal('onmessage', null)
  vi.stubGlobal('fetch', async (url: string) => {
    if (cut) throw new Error('끊김')
    return new Response(await readFile(`public${new URL(url, 'http://x').pathname}`))
  })
  try {
    await import('../src/sim/worker')
    const send = (data: WorkerRequest) => (globalThis as unknown as Worker).onmessage!({ data } as MessageEvent)
    send({ type: 'start', config: routeConfig('gimpo'), from: null, replay: null })
    send({ type: 'run', rate: 1 })
    await vi.waitFor(() => expect(replies.at(-1)!.ground).toMatchObject({ blocked: true, failures: 1 }))
    const count = replies.length
    await idle(300)
    expect(replies.length).toBeGreaterThan(count + 5)
    expect(replies.at(-1)!.state.tick).toBe(0)
    cut = false
    send({ type: 'retry' })
    await vi.waitFor(() => expect(replies.at(-1)!.state.tick).toBeGreaterThan(5), 3000)
    expect(replies.at(-1)!.ground!.blocked).toBe(false)
    // 명령은 앞선 일이 끝난 뒤에 처리하므로, 마지막 응답까지 받은 뒤에 되돌린다.
    send({ type: 'hold' })
    await idle(50)
  } finally { vi.unstubAllGlobals() }
})

describe('연결', () => {
  function setup() {
    const workers: ReturnType<typeof fakeWorker>[] = []
    const notices: LinkNotice[] = []
    const link = createLink({ config, spawn: () => { const w = fakeWorker(); workers.push(w); return w }, onNotice: n => notices.push(n) })
    let now = 0
    const pass = (ms: number) => { for (let t = 0; t < ms; t += 16) { now += 16; workers.at(-1)!.tick(1); link.check(now) } }
    return { workers, notices, link, pass }
  }

  test('정상 정지 중에는 아무리 오래 있어도 지연으로 보지 않는다', () => {
    const { link, pass, workers } = setup()
    link.run(1)
    pass(500)
    link.hold()
    pass(10_000)
    expect(link.late).toBe(false)
    expect(workers).toHaveLength(1)
  })

  test('0.5초 넘게 상태가 없으면 지연, 2초를 넘으면 멈추고 마지막 상태로 다시 연결한다', () => {
    const { link, pass, workers, notices } = setup()
    link.run(1)
    pass(1000)
    const last = link.state!
    workers[0].silent = true
    pass(480)
    expect(link.late).toBe(false)
    pass(100)
    expect(link.late).toBe(true)
    pass(1600)
    expect(notices).toEqual(['reconnected'])
    expect(workers.map(w => w.dead)).toEqual([true, false])
    expect(link.running).toBe(false)
    expect(link.state!.tick).toBe(last.tick)
    link.run(1)
    pass(100)
    expect(link.state!.tick).toBeGreaterThan(last.tick)
  })

  test('저장한 비행을 이어 갈 때도 새 Worker가 준비되는 시간은 무응답으로 세지 않는다', () => {
    const first = setup()
    first.link.run(1)
    first.pass(500)
    const workers: ReturnType<typeof fakeWorker>[] = [], notices: LinkNotice[] = []
    const link = createLink({ config, resume: { state: first.link.state!, inputs: [] }, spawn: () => { const w = fakeWorker(); w.silent = true; workers.push(w); return w }, onNotice: n => notices.push(n) })
    let now = 0
    const pass = (ms: number) => { for (let t = 0; t < ms; t += 16) { now += 16; link.check(now) } }
    link.run(1)
    pass(9000)
    expect(notices).toEqual([])
    pass(1500)
    expect(notices).toEqual(['reconnected'])
  })

  test('끊긴 Worker가 뒤늦게 보낸 상태는 받지 않는다', () => {
    const { link, pass, workers } = setup()
    link.run(1)
    pass(500)
    const old = workers[0].onmessage!
    workers[0].silent = true
    pass(2100)
    const { tick } = link.state!
    old({ data: { state: { ...link.state!, tick: 99_999 }, events: [], applied: [], done: false } } as MessageEvent)
    expect(link.state!.tick).toBe(tick)
  })

  test('다시 연결해도 응답이 없으면 되풀이하지 않고 알린다', () => {
    const { link, pass, workers, notices } = setup()
    link.run(1)
    pass(100)
    workers[0].silent = true
    const spawned = workers.length
    const stop = () => { workers.at(-1)!.onerror?.({} as ErrorEvent) }
    pass(2100)
    stop()
    stop()
    expect(workers.length).toBeLessThanOrEqual(spawned + 2)
    expect(notices.at(-1)).toBe('broken')
  })

  test('화면이 오래 멈췄다 돌아온 것은 Worker 지연으로 세지 않는다', () => {
    const { link, workers } = setup()
    link.run(1)
    link.check(0)
    workers[0].tick(1)
    link.check(5000)
    expect(link.late).toBe(false)
    expect(workers).toHaveLength(1)
  })

  test('적용한 입력을 틱과 함께 기록하고, 그 기록으로 같은 상태를 재생한다', () => {
    const { link, pass, workers } = setup()
    link.run(1)
    pass(200)
    link.send({ ...neutral(link.state!, 's1'), seq: 1, throttle01: 0.8 })
    pass(3000)
    link.hold()
    const recording = link.recording()
    expect(recording).toMatchObject({ endTick: link.state!.tick, inputs: [{ controls: { throttle01: 0.8 } }] })
    link.dispose()
    expect(workers[0].dead).toBe(true)
    const again = createHost(config, null, recording)
    while (!again.done) again.advance(8)
    expect(again.state).toEqual(link.state)

    // 재생을 본 뒤 이어서 난 구간까지 하나의 기록으로 재생된다.
    const more = createLink({ config, resume: { state: link.state!, inputs: recording.inputs }, spawn: () => { const w = fakeWorker(); workers.push(w); return w }, onNotice() {} })
    expect(more.state!.tick).toBe(recording.endTick)
    more.run(1)
    for (let i = 0; i < 100; i++) workers.at(-1)!.tick(1)
    const longer = createHost(config, null, more.recording())
    while (!longer.done) longer.advance(8)
    expect(longer.state.tick).toBe(recording.endTick + 100)
    expect(longer.state).toEqual(more.state)
  })
})
