import { specOf } from '../aircraft/specs'
import type { TrafficLevel } from '../atc/traffic'
import { aircraft as aircraftName } from '../domain/pilot'
import type { AircraftId, Leg, Save } from '../domain/types'
import type { FlightConfig } from '../sim/host'
import type { AssistMode, Chart, SimState } from '../sim/state'
import { windAt, type FixedId, type RouteWeather } from '../weather/weather'
import { portOf } from '../world/airport/port'
import { AURORA_WIND, type TrainingKind } from '../world/aurora'
import { legEstimate } from '../world/estimate'
import type { FreeStart } from '../world/freeWorld'
import { airportOf } from '../world/regions'
import { ONE_WAY } from '../world/routes'

/** 출발 전에 고르는 조건. time은 출발 공항의 지역 시각이다. */
export interface RouteChoice { weather: FixedId | 'online'; time: string; traffic: TrafficLevel; assist: AssistMode; fuelKg: number; cargoKg: number }
/** 본편 물리로 하는 의뢰 비행 한 번. 실지형 운송이거나 오로라 훈련이다. resume이 있으면 저장한 지점에서 이어 간다. */
export interface Voyage { config: FlightConfig; resume: SimState | null; online: boolean; save: Save }
/** state가 null이면 출발만 하고 아직 계산하지 않은 비행이다. */
export interface RouteSnapshot { kind: 'route'; config: FlightConfig; state: SimState | null; online: boolean }

type Route = Pick<Leg, 'from' | 'to'>
export const PASSENGERS_KG = 850
/** 고를 수 있는 화물의 무게 */
export const CARGO_KG = [1500, 2500, 4000]
export const payloadOf = (kind: string, cargoKg: number) => kind === 'pax' ? PASSENGERS_KG : cargoKg
/** 대여기에 실려 있는 연료의 비율. 훈련기는 지상 급유 없이 바로 뜨므로 더 채워 둔다. */
const RENTAL_FUEL01 = 0.25, TRAINING_FUEL01 = { rental: 0.6, owned: 0.5 }
/** 예상 소비량에 더하는 여유와, 처음에 골라 두는 연료의 여유 */
const NEED_TIMES = 1.08, CHOICE_TIMES = 1.2
const ten = (kg: number) => Math.ceil(kg / 10) * 10
/** 이 안으로 들어오면 접근으로 보고 배속을 푼다. */
const APPROACH_M = 12_000

/** 그 시간대에서 지금과 같은 날짜의 HH:mm을 UTC로 바꾼다. */
export function utcAt(timezone: string, time: string, nowMs: number) {
  const shown = (ms: number) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(ms).map(x => [x.type, x.value]))
    return { day: `${p.year}-${p.month}-${p.day}`, asUtc: Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}Z`) }
  }
  const wanted = Date.parse(`${shown(nowMs).day}T${time}Z`)
  // 그 날의 시차를 빼서 맞춘다. 서머타임이 바뀌는 날에도 맞도록 구한 시각의 시차로 한 번 더 뺀다.
  const offset = (ms: number) => shown(ms).asUtc - Math.floor(ms / 60_000) * 60_000
  return wanted - offset(wanted - offset(wanted))
}
export const localDate = (timezone: string, ms: number) => new Intl.DateTimeFormat('ko-KR', { timeZone: timezone, month: 'long', day: 'numeric' }).format(ms)
export const localTime = (timezone: string, ms: number) => new Intl.DateTimeFormat('ko-KR', { timeZone: timezone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).format(ms)

/** 출발할 때 기체에 이미 있는 연료 */
export function startFuelKg({ contract, airframes }: Save) {
  const { assignment, aircraft, world } = contract!, { fuelCapacityKg } = specOf(aircraft), training = world === 'aurora'
  if (assignment.kind === 'rental') return fuelCapacityKg * (training ? TRAINING_FUEL01.rental : RENTAL_FUEL01)
  const { fuelKg } = airframes.find(a => a.id === assignment.airframeId)!
  return training ? Math.max(fuelKg, fuelCapacityKg * TRAINING_FUEL01.owned) : fuelKg
}
/** 여유를 포함해 이 구간에 필요한 연료. 맞바람이면 늘고, 뒷바람이어도 줄이지 않는다. */
export function fuelNeedKg(leg: Route, craft: AircraftId, payloadKg: number, weather?: RouteWeather) {
  return ten(legEstimate(leg.from, leg.to, specOf(craft), payloadKg, weather ? Math.max(0, headwindMps(leg, weather)) : 0).fuelKg * NEED_TIMES)
}
/** 항로를 따라 상공에서 받는 평균 맞바람 */
function headwindMps({ from, to }: Route, weather: RouteWeather) {
  const [a, b] = [from, to].map(id => airportOf(id)!.at)
  const east = (b[0] - a[0]) * Math.cos((a[1] + b[1]) / 2 * Math.PI / 180), north = b[1] - a[1], n = Math.hypot(east, north)
  const [e, u] = [0, 1].map(i => (windAt(weather.from, Infinity)[i] + windAt(weather.to, Infinity)[i]) / 2)
  return -(e * east + u * north) / n
}
/** 처음에 골라 두는 출발 조건 */
export function defaultChoice(save: Save): RouteChoice {
  const c = save.contract!, leg = c.legs[c.activeIndex], cargoKg = CARGO_KG[1]
  const fuelKg = c.world === 'aurora' ? startFuelKg(save) : Math.max(startFuelKg(save), Math.min(specOf(c.aircraft).fuelCapacityKg, ten(fuelNeedKg(leg, c.aircraft, payloadOf(c.kind, cargoKg)) * CHOICE_TIMES)))
  return { weather: 'clear', time: '11:00', traffic: 'low', assist: 'auto', cargoKg, fuelKg }
}
export const takeoffMassKg = (craft: AircraftId, payloadKg: number, fuelKg: number) => specOf(craft).dryMassKg + payloadKg + fuelKg
/** 이 적재와 연료로 출발할 수 없는 이유. 있으면 출발을 막는다. */
export function loadBlock(leg: Route, craft: AircraftId, payloadKg: number, fuelKg: number) {
  const spec = specOf(craft), need = fuelNeedKg(leg, craft, payloadKg)
  return payloadKg > spec.payloadLimitKg ? `화물이 적재 한도 ${spec.payloadLimitKg}kg을 넘습니다.`
    : takeoffMassKg(craft, payloadKg, fuelKg) > spec.maxMassKg ? `최대 중량 ${spec.maxMassKg}kg을 넘습니다. 연료를 줄이세요.`
    : fuelKg < need ? `연료가 부족합니다. 이 구간에는 여유를 포함해 ${need}kg이 필요합니다.` : null
}

/** 입문 보조로 내려 본 바람의 한계. 지표 10m의 평균 풍속과 돌풍의 표준편차, 한쪽으로만 드나드는 공항에서 받는 뒷바람이다. */
export const MAX_WIND_MPS = 12, MAX_GUST_MPS = 3, MAX_TAIL_MPS = 6
/** 이 날씨로 비행할 수 없는 이유 */
export function windBlock(weather: RouteWeather, leg: Route, craft: AircraftId) {
  const all = [weather.from, weather.to], wind = Math.max(...all.map(w => Math.hypot(w.windEnuMps[0], w.windEnuMps[1]))), { name } = aircraftName(craft)
  if (wind > MAX_WIND_MPS) return `바람이 ${wind.toFixed(0)} m/s로 ${name}의 한계 ${MAX_WIND_MPS} m/s를 넘습니다.`
  if (all.some(w => w.gustMps > MAX_GUST_MPS)) return `돌풍이 ${name}의 한계를 넘습니다.`
  for (const [id, use, w] of [[leg.from, 'departure', weather.from], [leg.to, 'arrival', weather.to]] as const) {
    const end = ONE_WAY[id] && portOf(id)!.ends.find(e => e.name === ONE_WAY[id][use]), tail = end ? w.windEnuMps[0] * end.dir[0] + w.windEnuMps[1] * end.dir[1] : 0
    if (tail > MAX_TAIL_MPS) return `${airportOf(id)!.name}은 한쪽으로만 드나들 수 있는데 뒷바람이 ${tail.toFixed(0)} m/s입니다. 한계는 ${MAX_TAIL_MPS} m/s입니다.`
  }
  return null
}
/** 고른 날씨와 연료로 이 구간을 출발할 수 없는 이유 */
export function departBlock(weather: RouteWeather, leg: Route, craft: AircraftId, payloadKg: number, fuelKg: number) {
  const need = fuelNeedKg(leg, craft, payloadKg, weather), { fuelCapacityKg } = specOf(craft)
  return windBlock(weather, leg, craft) ?? loadBlock(leg, craft, payloadKg, fuelKg)
    ?? (fuelKg < need ? `맞바람이 세서 연료가 ${need}kg 필요합니다. ${need > fuelCapacityKg ? `가득 채워도 ${fuelCapacityKg}kg입니다.` : '출발 연료를 늘리세요.'}` : null)
}

/** weather는 오로라 훈련이면 없다. 훈련 공역의 바람은 정해져 있다. */
export function voyageOf(save: Save, sessionId: string, choice: RouteChoice, weather: RouteWeather | null, nowMs: number): Voyage {
  const c = save.contract!, leg = c.legs[c.activeIndex], fuelKg = startFuelKg(save), { aircraft } = c
  const start = { place: 'runway', assist: choice.assist, payloadKg: 0, fuelKg } as const
  if (!weather) return {
    save, resume: null, online: false,
    config: { sessionId, aircraft, wind: AURORA_WIND, start: { ...start, seed: crypto.getRandomValues(new Uint32Array(1))[0], startUtcMs: nowMs }, training: { kind: c.kind as TrainingKind, goalIds: leg.goalIds } },
  }
  return {
    save, resume: null, online: choice.weather === 'online',
    config: {
      sessionId, aircraft, wind: { windEnuMps: [0, 0, 0], gustMps: 0 },
      start: { ...start, seed: weather.from.seed, startUtcMs: utcAt(portOf(leg.from)!.timezone, choice.time, nowMs) },
      route: {
        fromId: leg.from, toId: leg.to, kind: c.kind as 'pax' | 'freight', goalIds: leg.goalIds, weather, traffic: choice.traffic,
        fuelKg: Math.max(fuelKg, choice.fuelKg), payloadKg: payloadOf(c.kind, choice.cargoKg), ...(leg.dueSimSec === null ? {} : { dueSec: leg.dueSimSec }),
      },
    },
  }
}

/** 자유비행의 출발 조건. 연료는 출발할 때 만든 복사본에만 채운다. */
export interface FreeChoice { from: FreeStart; weather: FixedId | 'online'; time: string; assist: AssistMode; fuelKg: number }
/** 공항이 아닌 곳의 시각은 경도로 어림한 시간대를 쓴다. Etc/GMT의 부호는 UTC와 반대다. */
export function zoneOf(from: FreeStart) {
  if ('airportId' in from) return airportOf(from.airportId)!.timezone
  const hours = Math.round(from.lonDeg / 15)
  return hours ? `Etc/GMT${hours > 0 ? '-' : '+'}${Math.abs(hours)}` : 'UTC'
}
export const freeFuelKg = (fuelKg: number, craft: AircraftId) => Math.max(fuelKg, 0.6 * specOf(craft).fuelCapacityKg)
export const freeConfig = (sessionId: string, craft: AircraftId, { from, time, assist, fuelKg }: FreeChoice, weather: RouteWeather, nowMs: number): FlightConfig => ({
  sessionId, aircraft: craft, wind: { windEnuMps: [0, 0, 0], gustMps: 0 }, free: { from, weather },
  start: { place: 'runway', assist, payloadKg: 0, fuelKg, seed: weather.from.seed, startUtcMs: utcAt(zoneOf(from), time, nowMs) },
})

/** 저장한 지점이 실지형 비행의 것이면 새 세션으로 이어받는다. 단축 운항의 지점이면 null이다. */
export function routeSnapshot(stored: unknown, save: Save, sessionId: string): Voyage | null {
  const s = stored as Partial<RouteSnapshot> | null
  return s?.kind === 'route' && s.config ? { save, resume: s.state ?? null, online: !!s.online, config: { ...s.config, sessionId } } : null
}

/** 출력을 올릴 수 없는 이유. 주기장으로 옮긴 직후에는 멈출 때까지 막아 남은 출력으로 굴러 나가지 않게 한다. */
export function powerHeld(s: SimState | null) {
  const o = s?.ops
  if (!o) return null
  if (['parked', 'servicing', 'ready'].includes(o.stage)) return '주기장에서는 출력을 올릴 수 없습니다. 준비를 마치고 이동을 요청하세요.'
  return o.stage === 'arrived' || (o.stage === 'landed' && o.ground === 'parked' && o.stillTicks < 30) ? '주기장에 도착해 출력을 내렸습니다.' : null
}

/** 배속을 쓸 수 없는 이유. 없으면 null이다. */
export function rateReason(s: SimState, chart: Chart): string | null {
  const o = s.ops, final = Math.hypot(chart.last.centerM[0] - s.posM[0], chart.last.centerM[1] - s.posM[1])
  if (s.training) {
    if (s.onGround) return '지상에서는 1배속'
    return chart.mission!.action ? '응답을 기다리는 동안 1배속' : chart.mission!.done === chart.mission!.total && final < APPROACH_M / 2 ? '접근 구간은 1배속' : null
  }
  if (o ? o.stage !== 'airborne' : s.onGround) return '지상에서는 1배속'
  if (!o) return null
  if (final < APPROACH_M) return '접근 구간은 1배속'
  return o.messages.some(m => m.action) ? '응답을 기다리는 동안 1배속' : null
}
