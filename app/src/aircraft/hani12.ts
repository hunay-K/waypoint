import type { AircraftId, V3 } from '../domain/types'

/** [입력, 값] 표본. 사이는 선형 보간하고 표 밖에서는 경계값을 쓴다. */
export type Curve = readonly (readonly [x: number, y: number])[]

export interface GearContact { id: string; positionM: V3; stiffnessNpm: number; dampingNspm: number; steers: boolean; brakes: boolean }

export interface AircraftSpec {
  specId: AircraftId
  revision: number
  /** 계수의 근거. synthetic은 실제 항공기 자료가 아닌 게임 시험값이다. */
  dataSource: 'synthetic'
  role: string
  dryMassKg: number
  maxMassKg: number
  seatCount: number
  payloadLimitKg: number
  fuelCapacityKg: number
  referenceAreaM2: number
  spanM: number
  chordM: number
  /** 기체 축(전방, 우측, 하방) 주관성모멘트 */
  inertiaBodyKgM2: V3
  aeroCurves: {
    /** 받음각(rad)에 따른 양력과 항력 */
    cl: Curve
    cd: Curve
    flapCl: number
    flapCd: number
    gearCd: number
    /** 옆미끄럼과 회전, 조종면에 따른 힘과 모멘트. 조종면 값은 최대로 움직였을 때다. */
    side: { beta: number; rudder: number }
    roll: { beta: number; p: number; r: number; aileron: number; rudder: number }
    pitch: { zero: number; alpha: number; q: number; elevator: number; flap: number }
    yaw: { beta: number; p: number; r: number; aileron: number; rudder: number }
  }
  stallRad: { warn: number; clear: number }
  engine: { maxThrustN: number; responseSec: number; fuelKgPerHour: Curve }
  gearContacts: readonly GearContact[]
  gearTravelSec: number
  flapTravelSec: number
  steerRad: number
  /** 플레이어가 조종간을 끝까지 움직였을 때 더해지는 하중(g)과 구르는 속도, 조종면이 손을 따라가는 시간. 무거운 기종일수록 작고 느리다. */
  handling: { maneuverG: number; rollRps: number; lagSec: number }
  /** 입문 보조가 쓰는 기종별 기준. 속도는 해면 공기로 환산한 값(등가대기속도)이다. 접근 속도는 최대 중량일 때다. */
  autopilot: { rotateMps: number; patternMps: number; approachMps: number; cruiseMps: number; climbMps: number; bankRad: number }
  /** 지면에 닿으면 비행이 끝나는 동체와 날개 끝점 */
  hullPointsM: readonly V3[]
  exteriorAsset: string
  cockpitAsset: string
}

const DEG = Math.PI / 180
export const curve = (...points: [deg: number, value: number][]): Curve => points.map(([d, v]) => [d * DEG, v] as const)

/**
 * 하늬 12: 가상의 12인승 쌍발기.
 * 아래 수치는 모두 조종 감각을 맞추려고 만든 가상 시험값이다. 실제 항공기의 성능이나 한계로 해석하지 않는다.
 */
export const HANI12: AircraftSpec = {
  specId: 'hani12', revision: 1, dataSource: 'synthetic', role: '소형 여객기',
  dryMassKg: 3600, maxMassKg: 5600, seatCount: 12, payloadLimitKg: 1200, fuelCapacityKg: 600,
  referenceAreaM2: 30, spanM: 17, chordM: 1.8, inertiaBodyKgM2: [14_000, 24_000, 35_000],
  aeroCurves: {
    cl: curve([-90, 0], [-40, -0.7], [-18, -0.8], [-12, -0.85], [0, 0.28], [10, 1.18], [13, 1.4], [15, 1.46], [17, 1.36], [20, 1.08], [30, 0.85], [45, 0.8], [90, 0]),
    cd: curve([-90, 1.4], [-40, 0.8], [-18, 0.18], [-12, 0.075], [-4, 0.03], [0, 0.029], [4, 0.038], [8, 0.062], [12, 0.105], [15, 0.15], [20, 0.29], [30, 0.6], [45, 1], [90, 1.5]),
    flapCl: 0.65, flapCd: 0.06, gearCd: 0.02,
    // 방향타의 힘은 꼬리를 왼쪽으로 밀어 기수를 오른쪽으로 돌리므로 side와 yaw의 부호가 반대다.
    side: { beta: -0.6, rudder: -0.12 },
    roll: { beta: -0.07, p: -0.48, r: 0.1, aileron: 0.065, rudder: -0.004 },
    pitch: { zero: 0.03, alpha: -1.1, q: -16, elevator: 0.75, flap: -0.04 },
    yaw: { beta: 0.1, p: -0.03, r: -0.16, aileron: -0.003, rudder: 0.06 },
  },
  stallRad: { warn: 14 * DEG, clear: 11.5 * DEG },
  engine: { maxThrustN: 14_000, responseSec: 1.4, fuelKgPerHour: [[0, 60], [0.5, 190], [1, 400]] },
  gearContacts: [
    { id: 'nose', positionM: [4.2, 0, 1.65], stiffnessNpm: 70_000, dampingNspm: 9_000, steers: true, brakes: false },
    { id: 'left', positionM: [-0.6, -2, 1.65], stiffnessNpm: 170_000, dampingNspm: 24_000, steers: false, brakes: true },
    { id: 'right', positionM: [-0.6, 2, 1.65], stiffnessNpm: 170_000, dampingNspm: 24_000, steers: false, brakes: true },
  ],
  gearTravelSec: 4, flapTravelSec: 4, steerRad: 30 * DEG, handling: { maneuverG: 0.45, rollRps: 24 * DEG, lagSec: 0.35 },
  autopilot: { rotateMps: 41, patternMps: 72, approachMps: 50, cruiseMps: 120, climbMps: 6, bankRad: 25 * DEG },
  hullPointsM: [[6.4, 0, 0.4], [0, 0, 0.95], [-6.6, 0, -0.4], [-1, -8.5, -0.6], [-1, 8.5, -0.6]],
  exteriorAsset: 'models/hani12-exterior.glb', cockpitAsset: 'models/hani12-cockpit.glb',
}
