import { describe, expect, it } from 'vitest'
import { summarize } from '../src/ui/perf'
import { levels } from '../src/ui/sound'

describe('프레임 요약', () => {
  it('중앙값, 95백분위와 하위 1% FPS를 명세의 방법으로 구한다', () => {
    // 1..200 ms: 중앙값 100.5, 95백분위 190, 가장 긴 1%는 199와 200의 평균
    const s = summarize(Array.from({ length: 200 }, (_, i) => 200 - i))
    expect(s.medianMs).toBe(100.5)
    expect(s.p95Ms).toBe(190)
    expect(s.low1Fps).toBeCloseTo(1000 / 199.5)
  })
  it('잰 것이 없으면 0으로 채우지 않는다', () => {
    expect(summarize([])).toEqual({ medianMs: null, p95Ms: null, low1Fps: null })
  })
  it('받은 배열의 순서를 바꾸지 않는다', () => {
    const list = [3, 1, 2]
    summarize(list)
    expect(list).toEqual([3, 1, 2])
  })
})

describe('비행 소리', () => {
  const at = (thrust01: number, airspeedMps: number, maxMassKg = 5600) => levels({ thrust01, airspeedMps }, maxMassKg)
  it('출력이 오르면 엔진이, 빨라지면 바람이 커진다', () => {
    expect(at(1, 0).hz).toBeGreaterThan(at(0, 0).hz)
    expect(at(1, 0).engine).toBeGreaterThan(at(0, 0).engine)
    expect(at(0, 120).wind).toBeGreaterThan(at(0, 40).wind)
    expect(at(0, 0).wind).toBe(0)
  })
  it('무거운 기종은 낮은 소리가 나고, 아주 빨라도 크기가 1을 넘지 않는다', () => {
    expect(at(0.5, 80, 16_000).hz).toBeLessThan(at(0.5, 80).hz)
    for (const v of Object.values(at(1, 900))) expect(Number.isFinite(v)).toBe(true)
    expect(at(1, 900).wind).toBeLessThanOrEqual(1)
    expect(at(1, 900).engine).toBeLessThanOrEqual(1)
  })
})
