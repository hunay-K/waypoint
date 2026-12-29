import type { SimFrame } from '../sim/frame'

export type Units = 'metric' | 'aviation'
export interface Value { label: string; value: string; unit: string }

export interface Readout {
  time: string
  airspeed: Value
  groundSpeed: Value
  height: Value
  altitude: Value
  climb: Value
  fuel: Value
  heading: string
  pitch: string
  roll: string
  power: string
  thrust: string
  gear: string
  flap: string
  trim: string
  brake: string
  mode: string
  hdg: { selected: string; on: boolean }
  alt: { selected: string; on: boolean }
  alerts: string[]
  wind: string
  next: { name: string; distance: string; eta: string }
  cargo: { weight: string; state: string }
}

export const MODE_NAMES = { auto: '입문 보조', stable: '자세 안정', manual: '직접 조종' } as const
export const PHASE_NAMES = { parked: '주기', taxi: '지상 이동', takeoff: '이륙', final: '최종 접근', rollout: '착륙 활주', stopped: '정지' } as const
const FT = 3.28084
const LOW_FUEL_KG = 40

const percent = (v: number) => `${Math.round(v * 100)}%`
const signed = (v: number, digits: number) => `${v > 0 && +v.toFixed(digits) !== 0 ? '+' : ''}${(+v.toFixed(digits) || 0).toFixed(digits)}`
const degrees = (rad: number) => `${String((Math.round(rad * 180 / Math.PI) % 360 + 360) % 360).padStart(3, '0')}°`
const angle = (rad: number) => `${signed(rad * 180 / Math.PI, 0)}°`

export const nextPoint = ({ chart, goalIndex }: SimFrame) => chart.now ?? chart.route[goalIndex] ?? chart.last

export const heightIn = (m: number, units: Units) => units === 'metric' ? { value: `${Math.round(m)}`, unit: 'm' } : { value: `${Math.round(m * FT)}`, unit: 'ft' }

/** 모든 계기 문자를 한곳에서 만든다. HUD, 3D 계기, 평면 계기가 같은 결과를 쓴다. */
export function readout(f: SimFrame, units: Units): Readout {
  const metric = units === 'metric'
  const speed = (label: string, mps: number): Value => metric
    ? { label, value: `${Math.round(mps * 3.6)}`, unit: 'km/h' } : { label, value: `${Math.round(mps * 1.943844)}`, unit: 'kt' }
  const high = (label: string, m: number): Value => ({ label, ...heightIn(m, units) })
  const selectedAlt = high('', f.assist.altM)
  const seconds = Math.floor(f.tick / 60)

  const goal = nextPoint(f)
  const [e, n] = f.localM
  const distanceM = Math.hypot(goal.centerM[0] - e, goal.centerM[1] - n)
  const [ve, vn] = f.velocityLocalMps
  /** 목적지로 가까워지는 속도. 바람에 밀리거나 돌아가는 중이면 지면속도보다 작다. */
  const closingMps = ((goal.centerM[0] - e) * ve + (goal.centerM[1] - n) * vn) / Math.max(distanceM, 1)
  const etaSec = Math.round(distanceM / closingMps)

  const windMps = Math.hypot(f.windEnuMps[0], f.windEnuMps[1])
  const alerts: string[] = []
  if (f.stall) alerts.push('실속')
  if (f.fuelKg < LOW_FUEL_KG) alerts.push('연료 부족')
  if (f.heightM !== null && !f.onGround && f.heightM < 120 && f.climbMps < -1 && f.gear01 < 1) alerts.push('착륙 장치 확인')

  return {
    time: `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`,
    airspeed: speed('대기속도', f.airspeedMps),
    groundSpeed: speed('지면속도', f.groundSpeedMps),
    height: f.heightM === null ? { label: '지면 위 높이', value: '자료 없음', unit: '' } : high('지면 위 높이', f.heightM),
    altitude: high(f.chart.altitudeLabel, f.altitudeM),
    climb: metric ? { label: '상승률', value: signed(f.climbMps, 1), unit: 'm/s' }
      : { label: '상승률', value: signed(Math.round(f.climbMps * FT * 6) * 10, 0), unit: 'ft/min' },
    fuel: metric ? { label: '연료', value: `${Math.round(f.fuelKg)}`, unit: 'kg' } : { label: '연료', value: `${Math.round(f.fuelKg * 2.20462)}`, unit: 'lb' },
    heading: degrees(f.headingRad), pitch: angle(f.pitchRad), roll: angle(f.rollRad),
    power: percent(f.throttle01), thrust: percent(f.thrust01),
    gear: f.gear01 === 1 && f.gearDown ? '내림 고정' : f.gear01 === 0 && !f.gearDown ? '올림' : f.gearDown ? '내리는 중' : '올리는 중',
    flap: f.flap01 === f.flapTarget ? percent(f.flap01) : `${percent(f.flap01)}, ${percent(f.flapTarget)}로 이동 중`,
    trim: Math.round(f.trim * 100) === 0 ? '중앙' : `${f.trim > 0 ? '기수 올림' : '기수 내림'} ${Math.abs(Math.round(f.trim * 100))}%`,
    brake: f.brake01 > 0 ? percent(f.brake01) : '풀림',
    mode: MODE_NAMES[f.assist.mode] + (f.assist.mode === 'auto' ? ` (${f.assist.phase === 'route' ? f.chart.routeName : PHASE_NAMES[f.assist.phase]})` : ''),
    hdg: { selected: degrees(f.assist.hdgRad), on: f.assist.hdgOn },
    alt: { selected: `${selectedAlt.value} ${selectedAlt.unit}`, on: f.assist.altOn },
    alerts,
    wind: windMps < 0.5 ? '무풍' : `${degrees(Math.atan2(-f.windEnuMps[0], -f.windEnuMps[1]))}에서 ${metric ? `${windMps.toFixed(0)} m/s` : `${(windMps * 1.943844).toFixed(0)} kt`}`,
    cargo: { weight: f.chart.cargo ? metric ? `${f.chart.cargo.kg} kg` : `${Math.round(f.chart.cargo.kg * 2.20462)} lb` : '없음', state: f.chart.cargo?.state ?? '빈 화물칸' },
    next: {
      name: goal.name, distance: metric ? `${(distanceM / 1000).toFixed(1)} km` : `${(distanceM / 1852).toFixed(1)} NM`,
      eta: f.groundSpeedMps < 3 ? '이동 전' : closingMps < 1 ? '멀어지는 중' : etaSec < 60 ? `${etaSec}초` : `${Math.floor(etaSec / 60)}분 ${etaSec % 60}초`,
    },
  }
}
