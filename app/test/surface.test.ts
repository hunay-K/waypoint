import { gzipSync } from 'node:zlib'
import { expect, test, vi } from 'vitest'
import { createSurfaceProvider, type RegionIndex } from '../src/world/SurfaceProvider'

const D10 = 180 / 2 ** 10
/** 10단계 두 칸(왼쪽 육지, 오른쪽 바다)과 왼쪽 칸 안의 11단계 한 칸 */
const index: RegionIndex = {
  id: 'test', version: '7', datum: 'EGM2008', source: '시험 자료', bounds: [0, 90 - D10, 2 * D10, 90].map((v, i) => i % 2 ? v - 45 : v + 0) as [number, number, number, number],
  levels: [
    { level: 10, x0: 1024, y0: 256, rows: ['1s'], scaleM: 0.1 },
    { level: 11, x0: 2048, y0: 512, rows: ['1'], scaleM: 0.05 },
  ],
  peaksM: [[120, 0]],
}
const north = 45
const tile = (height: (i: number, j: number) => number, scale: number, kind = 0) => {
  const h = new Int16Array(65 * 65), k = new Uint8Array(65 * 65).fill(kind)
  for (let j = 0; j < 65; j++) for (let i = 0; i < 65; i++) h[j * 65 + i] = Math.round(height(i, j) / scale)
  const b = gzipSync(Buffer.concat([Buffer.from(h.buffer), Buffer.from(k.buffer)]))
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
}
const files: Record<string, ArrayBuffer> = { '10/1024/256': tile(i => i, 0.1), '11/2048/512': tile((_i, j) => 100 + j / 4, 0.05) }
const everything = [0, 44, 1, 46] as const

test('받은 타일의 높이를 잇고 가장 세밀한 단계를 쓴다', async () => {
  const p = createSurfaceProvider(index, { load: async id => files[id] })
  // 받기 전에는 0m가 아니라 없는 타일의 이름을 알려 준다.
  expect(p.sample(D10 * 0.75, north - D10 * 0.75)).toEqual({ missing: '10/1024/256' })
  p.request([...everything], 1)
  await vi.waitFor(() => expect(p.waiting).toBe(0))
  const coarse = p.sample(D10 * 0.75, north - D10 * 0.75)
  expect(coarse).toMatchObject({ tileId: '10/1024/256', water: false })
  expect('altitudeM' in coarse && coarse.altitudeM).toBeCloseTo(48, 6)
  const fine = p.sample(D10 * 0.25, north - D10 * 0.25)
  expect(fine).toMatchObject({ tileId: '11/2048/512' })
  expect('altitudeM' in fine && fine.altitudeM).toBeCloseTo(108, 6)
  expect(p.tile('10/1024/256')).toMatchObject({ version: '7', datum: 'EGM2008', source: '시험 자료' })
})

test('바다로 확인된 칸은 파일 없이 수면이고 범위 밖은 자료가 없다', () => {
  const p = createSurfaceProvider(index, { load: async () => { throw new Error('부르면 안 된다') } })
  expect(p.sample(D10 * 1.5, north - 0.01)).toEqual({ tileId: '10/1025/256', altitudeM: 0, water: true })
  expect(p.sample(5, 10)).toEqual({ missing: 'outside' })
  expect(p.peakM(D10 * 0.5, north - 0.01)).toBe(120)
  expect(p.peakM(5, 10)).toBeNull()
})

test('이전 목적지의 응답은 버리고 취소를 전달한다', async () => {
  const signals: AbortSignal[] = [], finish: (() => void)[] = []
  const p = createSurfaceProvider(index, { load: (id, signal) => { signals.push(signal); return new Promise(done => finish.push(() => done(files[id]))) } })
  p.request([0, north - D10, D10 / 4, north - D10 * 0.6], 1)
  expect(signals).toHaveLength(1)
  p.cancel(1)
  expect(signals[0].aborted).toBe(true)
  finish[0]()
  await new Promise(r => setTimeout(r, 5))
  expect(p.tile('10/1024/256')).toBeUndefined()
  // 이미 취소한 순번으로 온 요청은 시작하지 않는다.
  p.request([...everything], 1)
  expect(signals).toHaveLength(1)
  p.request([...everything], 2)
  expect(signals.length).toBeGreaterThan(1)
})

test('실패하거나 깨진 파일은 간격을 늘려 다시 받는다', async () => {
  vi.useFakeTimers()
  try {
    let calls = 0
    const p = createSurfaceProvider({ ...index, levels: [index.levels[0]] }, {
      load: async id => { calls++; if (calls === 1) throw new Error('끊김'); return calls === 2 ? files[id].slice(0, 90) : files[id] },
    })
    p.request([...everything], 1)
    await vi.advanceTimersByTimeAsync(0)
    expect([calls, p.failures]).toEqual([1, 1])
    await vi.advanceTimersByTimeAsync(1000)
    vi.useRealTimers()
    await vi.waitFor(() => expect(p.failures).toBe(2))
    expect(p.tile('10/1024/256')).toBeUndefined()
    p.retry()
    await vi.waitFor(() => expect(p.tile('10/1024/256')).toBeDefined())
    expect([calls, p.failures, p.waiting]).toEqual([3, 0, 0])
  } finally { vi.useRealTimers() }
})
