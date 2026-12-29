import type { AircraftId, V3 } from '../domain/types'
import { curve, HANI12, type AircraftSpec, type GearContact } from './hani12'

// 아래 수치는 모두 기종마다 따로 맞춘 가상 시험값이다. 실제 항공기의 성능이나 한계로 해석하지 않는다.
const DEG = Math.PI / 180

/** 세 바퀴. 최대 중량에서 하늬 12와 비슷한 깊이로 눌리도록 하중에 맞춰 단단하게 한다. */
function gear(maxMassKg: number, noseM: number, mainM: number, halfTrackM: number, heightM: number): GearContact[] {
  const k = maxMassKg / 5600
  const wheel = (id: string, positionM: V3, nose: boolean): GearContact => ({ id, positionM, stiffnessNpm: (nose ? 70_000 : 170_000) * k, dampingNspm: (nose ? 9000 : 24_000) * k, steers: nose, brakes: !nose })
  return [wheel('nose', [noseM, 0, heightM], true), wheel('left', [mainM, -halfTrackM, heightM], false), wheel('right', [mainM, halfTrackM, heightM], false)]
}
const hull = (noseM: number, tailM: number, bellyM: number, tailUpM: number, halfSpanM: number, wingUpM: number): V3[] =>
  [[noseM, 0, 0.4], [0, 0, bellyM], [-tailM, 0, -tailUpM], [-1, -halfSpanM, -wingUpM], [-1, halfSpanM, -wingUpM]]
const assets = (id: AircraftId) => ({ exteriorAsset: `models/${id}-exterior.glb`, cockpitAsset: `models/${id}-cockpit.glb` })

/** 마루 40: 무겁고 천천히 도는 쌍발 화물기 */
const MARU40: AircraftSpec = {
  specId: 'maru40', revision: 1, dataSource: 'synthetic', role: '중형 화물기',
  dryMassKg: 9800, maxMassKg: 16_000, seatCount: 3, payloadLimitKg: 4000, fuelCapacityKg: 2200,
  referenceAreaM2: 62, spanM: 26, chordM: 2.5, inertiaBodyKgM2: [82_000, 140_000, 200_000],
  aeroCurves: {
    ...HANI12.aeroCurves,
    cl: curve([-90, 0], [-40, -0.7], [-18, -0.8], [-12, -0.8], [0, 0.32], [10, 1.2], [13, 1.42], [15, 1.5], [17, 1.42], [20, 1.12], [30, 0.85], [45, 0.8], [90, 0]),
    cd: curve([-90, 1.4], [-40, 0.8], [-18, 0.19], [-12, 0.08], [-4, 0.034], [0, 0.033], [4, 0.043], [8, 0.068], [12, 0.112], [15, 0.16], [20, 0.3], [30, 0.6], [45, 1], [90, 1.5]),
    flapCl: 0.72, flapCd: 0.07, gearCd: 0.022,
    roll: { beta: -0.07, p: -0.5, r: 0.1, aileron: 0.058, rudder: -0.004 },
    pitch: { zero: 0.03, alpha: -1.15, q: -18, elevator: 0.8, flap: -0.05 },
  },
  stallRad: { warn: 14 * DEG, clear: 11.5 * DEG },
  engine: { maxThrustN: 42_000, responseSec: 1.8, fuelKgPerHour: [[0, 170], [0.5, 540], [1, 1140]] },
  gearContacts: gear(16_000, 6.6, -0.9, 2.7, 2), gearTravelSec: 6, flapTravelSec: 6, steerRad: 38 * DEG, handling: { maneuverG: 0.4, rollRps: 18 * DEG, lagSec: 0.45 },
  autopilot: { rotateMps: 48, patternMps: 80, approachMps: 57, cruiseMps: 130, climbMps: 6, bankRad: 25 * DEG },
  hullPointsM: hull(9.6, 10, 1.2, 1.2, 13, 2.2), ...assets('maru40'),
}

/** 루멘 S: 길고 가는 날개로 낮은 출력에 오래 뜨는 관측기 */
const LUMEN_S: AircraftSpec = {
  specId: 'lumenS', revision: 1, dataSource: 'synthetic', role: '고고도 관측기',
  dryMassKg: 3000, maxMassKg: 4600, seatCount: 2, payloadLimitKg: 400, fuelCapacityKg: 900,
  referenceAreaM2: 36, spanM: 28, chordM: 1.3, inertiaBodyKgM2: [32_000, 17_000, 46_000],
  aeroCurves: {
    cl: curve([-90, 0], [-40, -0.7], [-18, -0.7], [-12, -0.8], [0, 0.38], [8, 1.2], [11, 1.48], [13, 1.52], [15, 1.4], [18, 1.08], [30, 0.8], [45, 0.75], [90, 0]),
    cd: curve([-90, 1.4], [-40, 0.8], [-18, 0.2], [-12, 0.07], [-4, 0.018], [0, 0.0165], [4, 0.022], [8, 0.038], [12, 0.075], [15, 0.14], [20, 0.3], [30, 0.6], [45, 1], [90, 1.5]),
    flapCl: 0.55, flapCd: 0.075, gearCd: 0.024,
    side: { beta: -0.5, rudder: -0.1 },
    roll: { beta: -0.08, p: -0.55, r: 0.14, aileron: 0.05, rudder: -0.003 },
    pitch: { zero: 0.025, alpha: -1.0, q: -15, elevator: 0.7, flap: -0.03 },
    yaw: { beta: 0.09, p: -0.04, r: -0.14, aileron: -0.005, rudder: 0.055 },
  },
  stallRad: { warn: 12 * DEG, clear: 9.5 * DEG },
  engine: { maxThrustN: 11_000, responseSec: 1.6, fuelKgPerHour: [[0, 50], [0.5, 150], [1, 310]] },
  gearContacts: gear(4600, 3.6, -0.6, 2, 1.5), gearTravelSec: 5, flapTravelSec: 5, steerRad: 30 * DEG, handling: { maneuverG: 0.4, rollRps: 15 * DEG, lagSec: 0.4 },
  autopilot: { rotateMps: 34, patternMps: 60, approachMps: 42, cruiseMps: 95, climbMps: 6, bankRad: 25 * DEG },
  hullPointsM: hull(5.4, 6.6, 0.85, 0.5, 14, 1.2), ...assets('lumenS'),
}

/** 벡터 F: 빠르게 구르고 힘이 남는 고기동 훈련기 */
const VECTOR_F: AircraftSpec = {
  specId: 'vectorF', revision: 1, dataSource: 'synthetic', role: '고기동 훈련기',
  dryMassKg: 5600, maxMassKg: 8600, seatCount: 2, payloadLimitKg: 300, fuelCapacityKg: 2400,
  referenceAreaM2: 26, spanM: 9.5, chordM: 3, inertiaBodyKgM2: [8000, 52_000, 58_000],
  aeroCurves: {
    cl: curve([-90, 0], [-40, -0.8], [-20, -0.95], [-12, -0.75], [0, 0.12], [10, 0.86], [16, 1.26], [19, 1.4], [22, 1.36], [27, 1.15], [35, 0.95], [45, 0.85], [90, 0]),
    cd: curve([-90, 1.4], [-40, 0.8], [-20, 0.24], [-12, 0.09], [-4, 0.024], [0, 0.021], [4, 0.028], [8, 0.055], [12, 0.105], [16, 0.18], [20, 0.28], [30, 0.6], [45, 1], [90, 1.5]),
    flapCl: 0.5, flapCd: 0.07, gearCd: 0.024,
    side: { beta: -0.8, rudder: -0.16 },
    roll: { beta: -0.05, p: -0.42, r: 0.08, aileron: 0.07, rudder: -0.006 },
    pitch: { zero: 0.03, alpha: -0.8, q: -11, elevator: 0.75, flap: -0.04 },
    yaw: { beta: 0.2, p: -0.02, r: -0.34, aileron: -0.002, rudder: 0.1 },
  },
  stallRad: { warn: 18 * DEG, clear: 15 * DEG },
  engine: { maxThrustN: 50_000, responseSec: 1, fuelKgPerHour: [[0, 300], [0.5, 1000], [1, 2600]] },
  gearContacts: gear(8600, 4.8, -0.8, 1.6, 1.7), gearTravelSec: 3, flapTravelSec: 3, steerRad: 30 * DEG, handling: { maneuverG: 2.5, rollRps: 120 * DEG, lagSec: 0.12 },
  autopilot: { rotateMps: 58, patternMps: 100, approachMps: 68, cruiseMps: 190, climbMps: 15, bankRad: 45 * DEG },
  hullPointsM: hull(7.4, 6.6, 0.8, 0.5, 4.75, 0.2), ...assets('vectorF'),
}

/** 아틀라스 B: 크고 묵직해 미리 움직여야 하는 다목적 대형 훈련기 */
const ATLAS_B: AircraftSpec = {
  specId: 'atlasB', revision: 1, dataSource: 'synthetic', role: '대형 훈련기',
  dryMassKg: 18_000, maxMassKg: 28_000, seatCount: 4, payloadLimitKg: 1500, fuelCapacityKg: 7000,
  referenceAreaM2: 95, spanM: 31, chordM: 3.4, inertiaBodyKgM2: [260_000, 400_000, 620_000],
  aeroCurves: {
    ...HANI12.aeroCurves,
    cl: curve([-90, 0], [-40, -0.7], [-18, -0.8], [-12, -0.82], [0, 0.3], [10, 1.2], [13, 1.42], [15, 1.5], [17, 1.4], [20, 1.1], [30, 0.85], [45, 0.8], [90, 0]),
    cd: curve([-90, 1.4], [-40, 0.8], [-18, 0.18], [-12, 0.072], [-4, 0.027], [0, 0.026], [4, 0.036], [8, 0.06], [12, 0.104], [15, 0.15], [20, 0.29], [30, 0.6], [45, 1], [90, 1.5]),
    flapCl: 0.7, flapCd: 0.065, gearCd: 0.018,
    roll: { beta: -0.07, p: -0.5, r: 0.1, aileron: 0.055, rudder: -0.004 },
    pitch: { zero: 0.03, alpha: -1.1, q: -18, elevator: 0.8, flap: -0.04 },
    yaw: { beta: 0.12, p: -0.03, r: -0.2, aileron: -0.003, rudder: 0.07 },
  },
  stallRad: { warn: 14 * DEG, clear: 11.5 * DEG },
  engine: { maxThrustN: 92_000, responseSec: 2.4, fuelKgPerHour: [[0, 500], [0.5, 1500], [1, 3300]] },
  gearContacts: gear(28_000, 7.6, -1.1, 3.1, 2.3), gearTravelSec: 7, flapTravelSec: 7, steerRad: 38 * DEG, handling: { maneuverG: 0.35, rollRps: 15 * DEG, lagSec: 0.5 },
  autopilot: { rotateMps: 52, patternMps: 86, approachMps: 62, cruiseMps: 150, climbMps: 8, bankRad: 30 * DEG },
  hullPointsM: hull(11.5, 11, 1.4, 1.4, 15.5, 1.2), ...assets('atlasB'),
}

/** 그리핀 C: 낮고 느리게 날며 자주 도는 지원 훈련기 */
const GRIFFIN_C: AircraftSpec = {
  specId: 'griffinC', revision: 1, dataSource: 'synthetic', role: '저고도 지원기',
  dryMassKg: 6500, maxMassKg: 10_500, seatCount: 2, payloadLimitKg: 1000, fuelCapacityKg: 3000,
  referenceAreaM2: 46, spanM: 17.5, chordM: 2.8, inertiaBodyKgM2: [27_000, 55_000, 78_000],
  aeroCurves: {
    ...HANI12.aeroCurves,
    cl: curve([-90, 0], [-40, -0.75], [-18, -0.85], [-12, -0.8], [0, 0.3], [10, 1.15], [14, 1.45], [17, 1.55], [19, 1.45], [23, 1.15], [30, 0.95], [45, 0.85], [90, 0]),
    cd: curve([-90, 1.4], [-40, 0.8], [-18, 0.19], [-12, 0.08], [-4, 0.033], [0, 0.031], [4, 0.041], [8, 0.067], [12, 0.112], [16, 0.17], [20, 0.27], [30, 0.6], [45, 1], [90, 1.5]),
    flapCl: 0.62, flapCd: 0.07, gearCd: 0.02,
    roll: { beta: -0.06, p: -0.46, r: 0.1, aileron: 0.075, rudder: -0.005 },
    pitch: { zero: 0.03, alpha: -0.95, q: -14, elevator: 0.78, flap: -0.04 },
    yaw: { beta: 0.12, p: -0.03, r: -0.2, aileron: -0.003, rudder: 0.08 },
  },
  stallRad: { warn: 16 * DEG, clear: 13 * DEG },
  engine: { maxThrustN: 42_000, responseSec: 1.3, fuelKgPerHour: [[0, 240], [0.5, 750], [1, 1600]] },
  gearContacts: gear(10_500, 4.8, -0.8, 2.2, 1.9), gearTravelSec: 4, flapTravelSec: 4, steerRad: 32 * DEG, handling: { maneuverG: 0.9, rollRps: 40 * DEG, lagSec: 0.25 },
  autopilot: { rotateMps: 46, patternMps: 78, approachMps: 56, cruiseMps: 130, climbMps: 9, bankRad: 35 * DEG },
  hullPointsM: hull(7.2, 7.4, 1.1, 0.8, 8.75, 0.5), ...assets('griffinC'),
}

export const AIRCRAFT: Record<AircraftId, AircraftSpec> = { hani12: HANI12, maru40: MARU40, lumenS: LUMEN_S, vectorF: VECTOR_F, atlasB: ATLAS_B, griffinC: GRIFFIN_C }
/** 기종이 적히지 않은 비행은 하늬 12다. M3까지의 비행 저장에는 기종이 없다. */
export const specOf = (id: AircraftId = 'hani12') => AIRCRAFT[id]
