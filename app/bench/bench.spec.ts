import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { button } from '../e2e/helpers'
import { carryOn, departReal, flown, onFinal, park, ready } from '../e2e/route.helpers'
import { summarize } from '../src/ui/perf'

// docs/OPTIMIZATION.md의 벤치마크 절차. 한 줄에 한 회차를 results.jsonl에 쌓고, 원자료와 화면은 빌드별 폴더에 둔다.
const RUNS = 3, WARM_MS = 15_000, RECORD_MS = 120_000
// 입력 확인의 100 ms는 명세에 없는 자체 기준이다.
const TARGET = { medianFrameMs: 33.3, p95FrameMs: 50, p95TickMs: 8, menuMs: 5000, ackMs: 100 }
const root = fileURLToPath(new URL('./results/', import.meta.url))

interface Bench { frames: number[]; ticks: number[]; gaps: number[]; acks: number[]; blockedMs: number; tick: number; aloft: number; heard: number }
interface Row { build: string; scenario: string; run: number; result: 'pass' | 'fail'; medianFrameMs: number | null; p95FrameMs: number | null; p95TickMs: number | null; menuMs?: number }

/** 게임 코드와 따로, 화면 주기와 비행 계산 Worker가 주고받는 말을 잰다. */
function watch() {
  const bench: Bench & { reset(): void } = Object.assign(window, { bench: { reset() { Object.assign(bench, { frames: [], ticks: [], gaps: [], acks: [], blockedMs: 0, tick: bench.tick ?? 0, aloft: 0, heard: 0 }) } } as Bench & { reset(): void } }).bench
  bench.reset()
  const sent: [number, number][] = []
  let last = 0, heard = 0, blocked = false, touchedAt = 0
  // 떼는 때는 재지 않는다. 출력 키처럼 떼도 값이 그대로면 보낼 것이 없어 다음 누름의 응답까지로 잘못 잡힌다.
  addEventListener('keydown', e => { if (!e.repeat) touchedAt = e.timeStamp }, true)
  const frame = (t: number) => {
    if (last) { bench.frames.push(t - last); if (blocked) bench.blockedMs += t - last }
    last = t
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
  window.Worker = class extends Worker {
    constructor(url: string | URL, options?: WorkerOptions) {
      super(url, options)
      this.addEventListener('message', ({ data }) => {
        if (!data?.state) return
        const now = performance.now()
        if (data.tickMs !== undefined) { bench.ticks.push(data.tickMs); if (heard) bench.gaps.push(now - heard); heard = now }
        bench.tick = data.state.tick
        bench.heard++
        bench.aloft += Number(!data.state.onGround)
        blocked = !!data.ground?.blocked
        while (sent.length && sent[0][0] <= data.state.acknowledgedSeq) bench.acks.push(now - sent.shift()![1])
      })
    }
    postMessage(message: any, options?: any) {
      // 키를 누른 때부터 그 입력을 처리한 응답이 올 때까지를 잰다.
      if (message?.type === 'controls' && touchedAt) { sent.push([message.controls.seq, touchedAt]); touchedAt = 0 }
      super.postMessage(message, options)
    }
  }
}
const take = (page: Page) => page.evaluate(() => { const { bench } = window as unknown as { bench: Bench }; return { ...bench } })
const reset = (page: Page) => page.evaluate(() => (window as unknown as { bench: { reset(): void } }).bench.reset())

/** 화면과 Worker가 받은 양을 종류별로 센다. 캐시에서 꺼낸 것은 0으로 잡힌다. */
async function traffic(page: Page) {
  const cdp = await page.context().newCDPSession(page)
  let bytes = { terrain: 0, image: 0, model: 0, code: 0 }, requests = 0, failed = 0
  await cdp.send('Network.enable')
  page.on('request', () => requests++)
  page.on('requestfailed', r => { if (r.failure()?.errorText !== 'net::ERR_ABORTED') failed++ })
  page.on('requestfinished', async r => {
    const url = r.url(), { responseBodySize, responseHeadersSize } = await r.sizes()
    bytes[url.includes('/height/') ? 'terrain' : url.includes('/image/') ? 'image' : url.includes('/models/') ? 'model' : 'code'] += responseBodySize + responseHeadersSize
  })
  return {
    cdp,
    reset() { bytes = { terrain: 0, image: 0, model: 0, code: 0 }; requests = failed = 0 },
    get mb() { const mb = (v: number) => +(v / 1e6).toFixed(2); return { terrainMB: mb(bytes.terrain), modelMB: mb(bytes.model), imageMB: mb(bytes.image), codeMB: mb(bytes.code), requests, failed } },
  }
}

const machine = `${os.cpus()[0].model.trim()}, ${Math.round(os.totalmem() / 2 ** 30)} GB, ${os.version()} ${os.release()}`
async function facts(page: Page) {
  const { width, height } = page.viewportSize()!
  const build = await page.evaluate(() => document.documentElement.dataset.build!)
  const gpu = await page.evaluate(() => { const gl = document.createElement('canvas').getContext('webgl2')!, info = gl.getExtension('WEBGL_debug_renderer_info')!; const name = gl.getParameter(info.UNMASKED_RENDERER_WEBGL) as string; gl.getExtension('WEBGL_lose_context')!.loseContext(); return name })
  return { build, device: `${machine}, ${gpu}`, browser: `${test.info().project.use.channel} ${page.context().browser()!.version()}`, resolution: `${width}x${height}`, preset: 'medium' }
}
async function save(page: Page, name: string, row: Omit<Row, 'build'> & Record<string, unknown>, raw: unknown) {
  const about = await facts(page), folder = about.build.replace(/[^\w.]+/g, '-').replace(/-$/, '')
  mkdirSync(`${root}${folder}`, { recursive: true })
  writeFileSync(`${root}${folder}/${name}.json`, JSON.stringify(raw))
  const line = { ...about, ...row, evidencePath: `bench/results/${folder}/${name}.json` }
  appendFileSync(`${root}results.jsonl`, JSON.stringify(line) + '\n')
  console.log(JSON.stringify(line))
  return `${root}${folder}`
}
const round = (v: number | null) => v === null ? null : +v.toFixed(2)
/** 명세의 기준이 소수 첫째 자리라 화면 간격은 그 자리까지 비교한다. */
const tenth = (v: number | null) => v === null ? null : +v.toFixed(1)
const p95 = (list: number[]) => round(summarize(list).p95Ms)

test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('waypoint.settings', JSON.stringify({ quality: 'medium', adapt: false }))))

test('게시판을 처음 누를 수 있을 때까지', async ({ browser }) => {
  for (let run = 1; run <= RUNS; run++) {
    const context = await browser.newContext(), page = await context.newPage(), net = await traffic(page)
    await net.cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 60, downloadThroughput: 25e6 / 8, uploadThroughput: 5e6 / 8 })
    for (const coldCache of [true, false]) {
      net.reset()
      const started = performance.now()
      await page.goto('/')
      await button(page, '의뢰 수락').click({ trial: true })
      const menuMs = Math.round(performance.now() - started)
      await page.waitForTimeout(2000)
      await save(page, `menu-${run}-${coldCache ? 'cold' : 'warm'}`, { scenario: '게시판', run, coldCache, medianFrameMs: null, p95FrameMs: null, p95TickMs: null, low1Fps: null, ...net.mb, outageSeconds: 0, menuMs, result: menuMs <= TARGET.menuMs ? 'pass' : 'fail' }, { menuMs, ...net.mb })
    }
    await context.close()
  }
})

/** 시작하는 시점과, 재는 동안 떠 있어야 하는 시간의 비율. 엉뚱한 구간을 재면 통과하지 못한다. */
const SECTIONS = {
  // 맑은 날 김포에서는 21초에 움직이기 시작해 204초에 이륙 활주를 한다.
  '공항 지상 이동': [() => flown('gimpo', 'clear', s => s.tick > 25 * 60), 0, 0],
  '도시 통과': [() => flown('gimpo', 'clear', s => s.ops!.stage === 'airborne'), 0.99, 1],
  // 구름은 800 m에 있다. 아래의 비와 연무에서 시작해 뚫고 올라간다.
  '구름 구간': [() => flown('gimpo', 'rain', (s, env) => env.at(s.posM).altitudeM > 300), 0.99, 1],
  '도착 공항': [() => flown('gimpo', 'clear', onFinal(3400)), 0.1, 0.9],
} as const
for (const [index, [scenario, [fly, least, most]]] of Object.entries(SECTIONS).entries()) test(scenario, async ({ page }) => {
  test.setTimeout(600_000)
  await page.addInitScript(watch)
  const net = await traffic(page)
  const [state] = await Promise.all([fly(), departReal(page)])
  for (let run = 1; run <= RUNS; run++) {
    const coldCache = run === 1
    await park(page, state)
    if (coldCache) await net.cdp.send('Network.clearBrowserCache')
    await page.goto('about:blank')
    net.reset()
    await page.goto('/')
    await carryOn(page)
    await ready(page)
    await page.waitForTimeout(WARM_MS)
    const loading = await take(page)
    await reset(page)
    await page.waitForTimeout(RECORD_MS)
    const raw = await take(page), frames = summarize(raw.frames), flownSec = (raw.tick - loading.tick) / 60
    const stopped = await page.getByRole('dialog').count() > 0, aloft01 = raw.aloft / raw.heard
    const row = {
      scenario, run, coldCache, medianFrameMs: tenth(frames.medianMs), p95FrameMs: tenth(frames.p95Ms), p95TickMs: p95(raw.ticks), low1Fps: round(frames.low1Fps),
      ...net.mb, outageSeconds: round((loading.blockedMs + raw.blockedMs) / 1000), p95WorkerGapMs: p95(raw.gaps), longestFrameMs: tenth(Math.max(...raw.frames)), flownSec: Math.round(flownSec), aloft01: round(aloft01),
    }
    // 비행이 멈춰 있던 회차는 화면이 아무리 빨라도 통과가 아니다.
    const pass = !stopped && aloft01 >= least && aloft01 <= most && flownSec > RECORD_MS / 1000 * 0.98 && row.p95TickMs !== null && row.medianFrameMs! <= TARGET.medianFrameMs && row.p95FrameMs! <= TARGET.p95FrameMs && row.p95TickMs! <= TARGET.p95TickMs
    const folder = await save(page, `flight-${index + 1}-${run}`, { ...row, result: pass ? 'pass' : 'fail' }, { ...raw, frames: raw.frames.map(v => +v.toFixed(1)), ticks: raw.ticks.map(v => +v.toFixed(2)), gaps: raw.gaps.map(v => +v.toFixed(1)) })
    await page.screenshot({ path: `${folder}/flight-${index + 1}-${run}.jpg`, type: 'jpeg', quality: 70 })
  }
})

test('같은 노선을 5번 열고 닫기', async ({ page }) => {
  await page.addInitScript(() => {
    const seen: WeakRef<WebGL2RenderingContext>[] = [], get = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, ...a: unknown[]) => RenderingContext | null
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...a: unknown[]) {
      const made = get.apply(this, a)
      if (made instanceof WebGL2RenderingContext && !seen.some(r => r.deref() === made)) seen.push(new WeakRef(made))
      return made
    } as typeof HTMLCanvasElement.prototype.getContext
    Object.assign(window, { liveContexts: () => seen.filter(r => r.deref() && !r.deref()!.isContextLost()).length })
  })
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Performance.enable')
  const count = async () => {
    await page.waitForTimeout(2000)
    for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage')
    const { metrics } = await cdp.send('Performance.getMetrics'), of = (name: string) => metrics.find(m => m.name === name)!.value
    return { flights: page.workers().filter(w => /\/worker-/.test(w.url())).length, workers: page.workers().length, contexts: await page.evaluate(() => (window as unknown as { liveContexts(): number }).liveContexts()), canvases: await page.locator('canvas').count(), listeners: of('JSEventListeners'), nodes: of('Nodes'), heapMB: +(of('JSHeapUsedSize') / 1e6).toFixed(1) }
  }
  await page.goto('/')
  await expect(button(page, '의뢰 수락')).toBeVisible()
  const counts = [await count()]
  for (let i = 0; i < 5; i++) {
    if (i) { await carryOn(page); await ready(page) } else await departReal(page)
    await page.waitForTimeout(4000)
    await button(page, '정지 (P)').click()
    await button(page, '저장 후 나가기').click()
    await expect(button(page, '이어서 비행')).toBeVisible()
    counts.push(await count())
  }
  // 비행 계산 Worker, WebGL, 캔버스는 비행 전과 같아야 한다. 첫 회에 불러온 코드, Cesium의 공용 Worker와 자료는 남고 그 뒤로는 늘지 않아야 한다.
  // Cesium의 공용 격자 캐시에는 비행마다 빈 캔버스와 처리기 여덟 개가 남는다.
  const [before, first] = counts, end = counts.at(-1)!, left = 10 * 4
  const same = end.flights === before.flights && end.contexts <= before.contexts && end.canvases <= before.canvases && end.workers <= first.workers && end.listeners <= first.listeners + left && end.nodes <= first.nodes + left && end.heapMB <= first.heapMB * 1.1
  await save(page, 'memory', { scenario: '5번 열고 닫기', run: 1, medianFrameMs: null, p95FrameMs: null, p95TickMs: null, result: same ? 'pass' : 'fail', ...end }, counts)
  console.table(counts)
})

test('입력부터 확인까지', async ({ page }) => {
  await page.addInitScript(watch)
  await page.goto('/')
  await button(page, '격납고').click()
  await button(page, '시험 비행').click()
  await ready(page)
  await page.getByRole('radio', { name: /^자세 안정/ }).check()
  await button(page, '비행 시작').click()
  await page.waitForTimeout(2000)
  await reset(page)
  for (let i = 0; i < 60; i++) { await page.keyboard.press(i % 2 ? 'KeyS' : 'KeyW', { delay: 120 }); await page.waitForTimeout(130) }
  const { acks } = await take(page), s = summarize(acks)
  expect(acks.length).toBeGreaterThanOrEqual(60)
  await save(page, 'input', { scenario: '입력 확인', run: 1, medianFrameMs: null, p95FrameMs: null, p95TickMs: null, result: s.p95Ms! <= TARGET.ackMs ? 'pass' : 'fail', medianAckMs: round(s.medianMs), p95AckMs: round(s.p95Ms), inputs: acks.length }, acks.map(v => +v.toFixed(1)))
})

test('판정: 구간마다 3회 중 중앙값', async ({ page }) => {
  // 일부만 다시 잴 수 있게, 같은 빌드로 저장해 둔 마지막 회차들을 읽는다.
  await page.goto('/')
  const { build } = await facts(page), rows = (readFileSync(`${root}results.jsonl`, 'utf8').trim().split('\n').map(l => JSON.parse(l)) as Row[]).filter(r => r.build === build)
  for (const scenario of Object.keys(SECTIONS)) {
    const runs = rows.filter(r => r.scenario === scenario).slice(-RUNS)
    expect(runs.map(r => r.result), scenario).toEqual(Array(RUNS).fill('pass'))
    const middle = (key: 'medianFrameMs' | 'p95FrameMs' | 'p95TickMs') => runs.map(r => r[key]!).toSorted((a, b) => a - b)[RUNS >> 1]
    console.log(scenario, '중앙값', middle('medianFrameMs'), '95백분위', middle('p95FrameMs'), '틱', middle('p95TickMs'), '가장 느린 회차', Math.max(...runs.map(r => r.p95FrameMs!)))
    expect(middle('medianFrameMs'), scenario).toBeLessThanOrEqual(TARGET.medianFrameMs)
    expect(middle('p95FrameMs'), scenario).toBeLessThanOrEqual(TARGET.p95FrameMs)
    expect(middle('p95TickMs'), scenario).toBeLessThanOrEqual(TARGET.p95TickMs)
  }
  for (const scenario of ['게시판', '5번 열고 닫기', '입력 확인']) expect(rows.findLast(r => r.scenario === scenario)?.result, scenario).toBe('pass')
})
