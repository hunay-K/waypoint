import type { V3, WeatherSample } from '../domain/types'
import { clamp, mix } from '../sim/math'

/** 공통 형식에 돌풍과 구름층 높이를 더한다. 바람은 지표 10m의 값이다. */
export interface Weather extends WeatherSample { gustMps: number; cloudBaseM: number }
/** 출발지와 목적지의 날씨. 그 사이는 거리로 잇는다. */
export interface RouteWeather { from: Weather; to: Weather }
export interface WeatherState { was: RouteWeather; now: RouteWeather; sinceTick: number }

const BLEND_TICKS = 30 * 60
/** 젖거나 눈 쌓인 노면에 곱하는 가상의 마찰 시험값 */
export const GRIP = { none: 1, rain: 0.65, snow: 0.4 }

/** 바람이 불어오는 방향(도)과 풍속을 움직이는 방향의 벡터로 바꾼다. */
export const windFrom = (speedMps: number, fromDeg: number): V3 =>
  [-speedMps * Math.sin(fromDeg * Math.PI / 180), -speedMps * Math.cos(fromDeg * Math.PI / 180), 0]

export type FixedId = 'clear' | 'cloudy' | 'rain' | 'snow' | 'fog'
type Fixed = Omit<Weather, 'id' | 'source' | 'validUtcMs' | 'seed'> & { name: string }
/** 직접 고르는 날씨. 모두 게임용 시험값이다. */
export const FIXED: Record<FixedId, Fixed> = {
  clear: { name: '맑음', windEnuMps: windFrom(3, 320), gustMps: 0, visibilityM: 80_000, cloudCover01: 0.1, cloudBaseM: 3500, precipitation: 'none' },
  cloudy: { name: '흐림', windEnuMps: windFrom(5, 290), gustMps: 1, visibilityM: 15_000, cloudCover01: 0.9, cloudBaseM: 1300, precipitation: 'none' },
  rain: { name: '비', windEnuMps: windFrom(6, 130), gustMps: 2, visibilityM: 6000, cloudCover01: 1, cloudBaseM: 800, precipitation: 'rain' },
  snow: { name: '눈', windEnuMps: windFrom(4, 330), gustMps: 1.2, visibilityM: 3000, cloudCover01: 1, cloudBaseM: 700, precipitation: 'snow' },
  fog: { name: '안개', windEnuMps: windFrom(1, 90), gustMps: 0, visibilityM: 1500, cloudCover01: 0.4, cloudBaseM: 3000, precipitation: 'none' },
}
export function fixedWeather(id: FixedId, seed: number, validUtcMs: number): Weather {
  const { name: _, ...values } = FIXED[id]
  return { id: `fixed-${id}`, source: 'fixed', seed, validUtcMs, ...values }
}

/** 강수 종류처럼 이을 수 없는 값은 가까운 쪽을 쓴다. */
export function mixWeather(a: Weather, b: Weather, t: number): Weather {
  const k = clamp(t, 0, 1), near = k < 0.5 ? a : b
  return {
    ...near, windEnuMps: [0, 1, 2].map(i => mix(a.windEnuMps[i], b.windEnuMps[i], k)) as unknown as V3, gustMps: mix(a.gustMps, b.gustMps, k),
    // 가시거리는 비율로 이어야 안개로 들어가는 변화가 고르다.
    visibilityM: Math.exp(mix(Math.log(a.visibilityM), Math.log(b.visibilityM), k)),
    cloudCover01: mix(a.cloudCover01, b.cloudCover01, k), cloudBaseM: mix(a.cloudBaseM, b.cloudBaseM, k),
  }
}

export const startWeather = (now: RouteWeather): WeatherState => ({ was: now, now, sinceTick: -BLEND_TICKS })
const blended = (s: WeatherState, tick: number): RouteWeather => {
  const t = (tick - s.sinceTick) / BLEND_TICKS
  return t >= 1 ? s.now : { from: mixWeather(s.was.from, s.now.from, t), to: mixWeather(s.was.to, s.now.to, t) }
}
/** 새 자료를 받으면 지금 보이는 값에서 30초 동안 옮겨 간다. */
export const updateWeather = (s: WeatherState, next: RouteWeather, tick: number): WeatherState => ({ was: blended(s, tick), now: next, sinceTick: tick })
export function weatherAt(s: WeatherState, tick: number, progress01: number): Weather {
  const { from, to } = blended(s, tick)
  return mixWeather(from, to, progress01)
}

/** 지표 바람만 있으므로 멱법칙으로 만든 합성 프로필을 쓴다. 600m 위에서는 일정하다. */
export function windAt(w: Pick<Weather, 'windEnuMps'>, heightM: number): V3 {
  const k = (clamp(heightM, 10, 600) / 10) ** 0.14
  return [w.windEnuMps[0] * k, w.windEnuMps[1] * k, w.windEnuMps[2]]
}
