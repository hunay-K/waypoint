import { expect, test, vi } from 'vitest'
import { fixedWeather, FIXED, startWeather, updateWeather, weatherAt, windAt, windFrom, type FixedId, type RouteWeather } from '../src/weather/weather'
import { createWeatherFeed, pairOf, parseOpenMeteo, weatherUrl } from '../src/weather/openMeteo'

const current = (over: Record<string, unknown> = {}) => ({
  time: '2026-12-28T05:15', wind_speed_10m: 36, wind_direction_10m: 270, wind_gusts_10m: 54, visibility: 8000, cloud_cover: 75, cloud_cover_low: 60, rain: 0, showers: 0, snowfall: 0, ...over,
})
const units = { wind_speed_10m: 'km/h', wind_gusts_10m: 'km/h', visibility: 'm', cloud_cover: '%', time: 'iso8601' }
const reply = (...list: object[]) => list.map(c => ({ current: c, current_units: units }))

test('WEATHER-01 풍속 36km/h는 10m/s이고 서풍은 동쪽으로 분다', () => {
  const [w] = parseOpenMeteo(reply(current()), 7)
  expect(w.windEnuMps[0]).toBeCloseTo(10, 9)
  expect(w.windEnuMps[1]).toBeCloseTo(0, 9)
  // 예보의 돌풍은 최대값이다. 물리는 표준편차를 받으므로 평균보다 더 센 만큼의 3분의 1을 쓴다.
  expect(w.gustMps).toBeCloseTo(5 / 3, 9)
  expect(w).toMatchObject({ source: 'online', seed: 7, visibilityM: 8000, cloudCover01: 0.75, precipitation: 'none', validUtcMs: Date.UTC(2026, 11, 28, 5, 15) })
  expect(windFrom(5, 0)[1]).toBeCloseTo(-5, 9)
})

test('이미 m/s인 자료는 바꾸지 않고 모르는 단위는 거절한다', () => {
  const as = (unit: string) => [{ current: current({ wind_speed_10m: 10 }), current_units: { ...units, wind_speed_10m: unit } }]
  expect(parseOpenMeteo(as('m/s'), 0)[0].windEnuMps[0]).toBeCloseTo(10, 9)
  expect(() => parseOpenMeteo(as('furlong'), 0)).toThrow()
  expect(() => parseOpenMeteo({ error: true }, 0)).toThrow()
})

test('빠진 변수만 고정값으로 채우고 추정으로 표시한다', () => {
  const [w] = parseOpenMeteo(reply(current({ visibility: null })), 0)
  expect(w).toMatchObject({ source: 'estimated', visibilityM: FIXED.clear.visibilityM, cloudCover01: 0.75 })
  expect(w.windEnuMps[0]).toBeCloseTo(10, 9)
  expect(parseOpenMeteo(reply(current({ rain: 0.4 }), current({ snowfall: 0.2, rain: 0.1 })), 0).map(x => x.precipitation)).toEqual(['rain', 'snow'])
})

test('높이 올라갈수록 바람이 세지고 600m 위에서는 같다', () => {
  const w = { ...fixedWeather('clear', 1, 0), windEnuMps: windFrom(5, 270) }
  expect(windAt(w, 10)[0]).toBeCloseTo(5, 9)
  expect(windAt(w, 0)[0]).toBeCloseTo(5, 9)
  expect(windAt(w, 600)[0]).toBeGreaterThan(8)
  expect(windAt(w, 2400)).toEqual(windAt(w, 600))
})

test('새 날씨는 시뮬레이션 30초 동안 이전 값에서 이어지고 두 공항 사이는 거리로 잇는다', () => {
  const at = (speed: number): RouteWeather => ({ from: { ...fixedWeather('clear', 1, 0), windEnuMps: [speed, 0, 0] }, to: { ...fixedWeather('rain', 1, 0), windEnuMps: [speed + 4, 0, 0] } })
  let s = startWeather(at(0))
  expect(weatherAt(s, 0, 0.5).windEnuMps[0]).toBeCloseTo(2, 9)
  expect(weatherAt(s, 0, 0.4).precipitation).toBe('none')
  expect(weatherAt(s, 0, 0.6).precipitation).toBe('rain')
  s = updateWeather(s, at(10), 600)
  expect(weatherAt(s, 600, 0).windEnuMps[0]).toBeCloseTo(0, 9)
  expect(weatherAt(s, 600 + 900, 0).windEnuMps[0]).toBeCloseTo(5, 9)
  // 섞는 도중 또 바뀌어도 지금 값에서 이어 간다.
  const again = updateWeather(s, at(20), 600 + 900)
  expect(weatherAt(again, 600 + 900, 0).windEnuMps[0]).toBeCloseTo(5, 9)
  expect(weatherAt(again, 600 + 900 + 1800, 0).windEnuMps[0]).toBeCloseTo(20, 9)
})

test('고정 날씨 다섯 가지는 단위와 범위가 맞다', () => {
  for (const id of Object.keys(FIXED) as FixedId[]) {
    const w = fixedWeather(id, 3, 5)
    expect(w).toMatchObject({ source: 'fixed', seed: 3, validUtcMs: 5 })
    expect(w.cloudCover01).toBeGreaterThanOrEqual(0)
    expect(w.cloudCover01).toBeLessThanOrEqual(1)
    expect(w.visibilityM).toBeGreaterThanOrEqual(1500)
  }
})

test('WEATHER-02 실제 시간 15분마다 요청하고 정지 중에는 응답을 보류한다', async () => {
  vi.useFakeTimers()
  try {
    const got: number[] = []
    let calls = 0
    const feed = createWeatherFeed({ load: async () => { calls++; if (calls === 3) throw new Error('단절'); return pairOf(parseOpenMeteo(reply(current({ wind_speed_10m: 36 * calls }), current()), 1)) }, onWeather: w => got.push(Math.round(w.from.windEnuMps[0])), onError: () => got.push(-1) })
    feed.start()
    await vi.advanceTimersByTimeAsync(15 * 60_000 - 1)
    expect(calls).toBe(0)
    await vi.advanceTimersByTimeAsync(1)
    expect([calls, got]).toEqual([1, [10]])
    feed.hold(true)
    await vi.advanceTimersByTimeAsync(15 * 60_000)
    expect([calls, got]).toEqual([2, [10]])
    feed.hold(false)
    expect(got).toEqual([10, 20])
    await vi.advanceTimersByTimeAsync(30 * 60_000)
    expect([calls, got]).toEqual([4, [10, 20, -1, 40]])
    feed.dispose()
    await vi.advanceTimersByTimeAsync(60 * 60_000)
    expect(calls).toBe(4)
  } finally { vi.useRealTimers() }
})

test('요청 주소에는 공항 좌표와 단위만 있다', () => {
  const url = new URL(weatherUrl([[126.79, 37.56], [126.49, 33.51]]))
  expect(url.searchParams.get('latitude')).toBe('37.56,33.51')
  expect(url.searchParams.get('longitude')).toBe('126.79,126.49')
  expect(url.searchParams.get('wind_speed_unit')).toBe('ms')
})
