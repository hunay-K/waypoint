import { FIXED, fixedWeather, windFrom, type RouteWeather, type Weather } from './weather'

/** 이용 조건과 표기. 비상업 이용은 무료이며 하루 10,000회를 넘지 않아야 한다. */
export const OPEN_METEO = { name: 'Open-Meteo', credit: 'Weather data by Open-Meteo.com (CC BY 4.0)', termsUrl: 'https://open-meteo.com/en/terms' }
const EVERY_MS = 15 * 60_000
const FIELDS = ['wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m', 'visibility', 'cloud_cover', 'cloud_cover_low', 'cloud_cover_mid', 'rain', 'showers', 'snowfall']
const TO_MPS: Record<string, number> = { 'm/s': 1, 'km/h': 1 / 3.6, kn: 0.514444, 'mp/h': 0.44704 }

/** 공항 좌표만 보낸다. 조종사나 운항 정보는 넣지 않는다. */
export function weatherUrl(places: readonly (readonly [lonDeg: number, latDeg: number])[]) {
  const q = new URLSearchParams({
    latitude: places.map(p => p[1].toFixed(2)).join(), longitude: places.map(p => p[0].toFixed(2)).join(),
    current: FIELDS.join(), wind_speed_unit: 'ms', timeformat: 'unixtime', timezone: 'GMT',
  })
  return `https://api.open-meteo.com/v1/forecast?${q}`
}

/** 응답을 단위까지 확인해 바꾼다. 빠진 변수는 맑음의 고정값으로 채우고 추정으로 표시한다. */
export function parseOpenMeteo(raw: unknown, seed: number): Weather[] {
  return (Array.isArray(raw) ? raw : [raw]).map(item => {
    const { current, current_units: units } = (item ?? {}) as { current?: Record<string, unknown>; current_units?: Record<string, string> }
    if (!current || !units) throw new Error('날씨 응답에 현재 값이 없습니다.')
    let estimated = false
    const read = (name: string, fallback: number, lo: number, hi: number) => {
      const v = current[name]
      if (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi) return v
      estimated = true
      return fallback
    }
    const speed = (name: string, fallback: number) => {
      const k = TO_MPS[units[name]]
      if (!k) throw new Error(`모르는 풍속 단위입니다: ${units[name]}`)
      return read(name, fallback / k, 0, 120 / k) * k
    }
    const wind = speed('wind_speed_10m', 3)
    const snow = typeof current.snowfall === 'number' && current.snowfall > 0
    const rain = [current.rain, current.showers].some(v => typeof v === 'number' && v > 0)
    const [low, mid] = [current.cloud_cover_low, current.cloud_cover_mid].map(v => typeof v === 'number' ? v : 0)
    // 예보의 돌풍은 최대값이고 물리가 받는 값은 표준편차다. 최대를 표준편차의 3배로 본다.
    const gustMps = Math.max(0, speed('wind_gusts_10m', wind) - wind) / 3
    const values = {
      windEnuMps: windFrom(wind, read('wind_direction_10m', 320, 0, 360)), gustMps,
      visibilityM: Math.min(80_000, Math.max(300, read('visibility', FIXED.clear.visibilityM, 0, 1e6))), cloudCover01: read('cloud_cover', FIXED.clear.cloudCover01 * 100, 0, 100) / 100,
      // 구름층 높이는 제공되지 않아 어느 층의 구름이 많은지로 정한다.
      cloudBaseM: low > 25 ? 1000 : mid > 25 ? 3000 : 5000, precipitation: snow ? 'snow' as const : rain ? 'rain' as const : 'none' as const,
    }
    const { time } = current
    const validUtcMs = typeof time === 'number' ? time * 1000 : Date.parse(`${time}Z`)
    if (!Number.isFinite(validUtcMs)) throw new Error('날씨 응답의 기준 시각을 읽지 못했습니다.')
    return { ...fixedWeather('clear', seed, validUtcMs), id: `open-meteo-${validUtcMs}`, ...values, source: estimated ? 'estimated' : 'online' }
  })
}

export async function loadWeather(places: readonly (readonly [number, number])[], seed: number, signal?: AbortSignal): Promise<RouteWeather> {
  const res = await fetch(weatherUrl(places), { signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
  if (!res.ok) throw new Error(`날씨 서버가 ${res.status}로 응답했습니다.`)
  return pairOf(parseOpenMeteo(await res.json(), seed))
}
export const pairOf = ([from, to]: Weather[]): RouteWeather => { if (!from || !to) throw new Error('두 공항의 날씨가 모두 있어야 합니다.'); return { from, to } }

/** 비행 중 갱신. 실제 시간으로만 예약하므로 배속과 무관하고, 정지 중에 온 응답은 계속할 때 전한다. */
export function createWeatherFeed(options: { load(): Promise<RouteWeather>; onWeather(w: RouteWeather): void; onError(): void }) {
  let timer: ReturnType<typeof setInterval> | undefined, held = false, kept: RouteWeather | null = null, disposed = false
  async function update() {
    try {
      const next = await options.load()
      if (disposed) return
      if (held) kept = next
      else options.onWeather(next)
    } catch { if (!disposed) options.onError() }
  }
  return {
    start() { timer ??= setInterval(update, EVERY_MS) },
    hold(next: boolean) {
      held = next
      if (!held && kept) { options.onWeather(kept); kept = null }
    },
    dispose() { disposed = true; clearInterval(timer) },
  }
}
