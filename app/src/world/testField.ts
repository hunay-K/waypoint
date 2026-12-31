import type { V3 } from '../domain/types'
import type { AircraftSpec } from '../aircraft/hani12'
import type { World } from '../sim/host'
import { createFlight, type Environment, type Goal, type Start } from '../sim/state'

/**
 * 합성 시험 비행장. 실제 공항이나 지형이 아니다.
 * 원점은 활주로 남쪽 끝의 중심이고 활주로는 북쪽으로 뻗는다. 지면은 높이 0m의 평면이다.
 */
export const TEST_FIELD = {
  sceneId: 'synthetic-test-field',
  name: '합성 시험 비행장',
  runway: { lengthM: 2400, widthM: 45 },
  start: [0, 60, 0] as V3,
  goals: [
    { id: 'pattern-1', name: '이륙 후 직진', centerM: [0, 4200, 240], radiusM: 600 },
    { id: 'pattern-2', name: '첫 선회', centerM: [-2800, 4200, 240], radiusM: 600 },
    { id: 'pattern-3', name: '배풍 구간', centerM: [-2800, -4600, 240], radiusM: 700 },
    { id: 'pattern-4', name: '최종 접근', centerM: [0, -4800, 240], radiusM: 800 },
  ] as (Goal & { name: string })[],
}

type Wind = { windEnuMps: V3; gustMps: number }
/** 원점에서 북쪽으로 뻗은 활주로 하나가 있는 높이 0m의 풀밭 */
export const flatEnvironment = (wind: Wind, { lengthM, widthM }: { lengthM: number; widthM: number }): Omit<Environment, 'goals' | 'chart'> => ({
  ...wind,
  grip01: 1,
  gravityMps2: 9.80665,
  at: posM => ({ up: [0, 0, 1], altitudeM: posM[2] }),
  surface: ([east, north]) => Math.abs(east) <= widthM / 2 && north >= 0 && north <= lengthM
    ? { id: 'runway', altitudeM: 0, friction: 1 } : { id: 'grass', altitudeM: 0, friction: 0.55 },
  tileId: () => 'local',
  mayTouch: (_posM, altitudeM) => altitudeM < 30,
  runway: ([east, north]) => ({ along: north, right: east, headingRad: 0, lengthM, altitudeM: 0 }),
  taxi: null,
})
const { lengthM, widthM } = TEST_FIELD.runway

export const testFieldEnvironment = (wind: Wind): Environment => ({
  ...flatEnvironment(wind, TEST_FIELD.runway),
  goals: TEST_FIELD.goals,
  chart: {
    altitudeLabel: '고도 (시험장 기준면)', routeName: '장주 비행', route: TEST_FIELD.goals, last: { name: '활주로', centerM: [0, 320, 0] }, now: null,
    runways: [{ from: [0, 0, 0], to: [0, lengthM, 0], widthM }], taxi: [], spanM: 9000,
  },
})

/** 조종을 배우는 비행. 목표를 보이거나 세지 않지만 입문 보조가 활주로로 돌아올 길은 남긴다. 공중이면 활주로의 남쪽 끝에서 approachM만큼 앞에서 시작한다. */
export interface Drill { approachM: number }
export function testFieldWorld(start: Start, wind: Wind, spec: AircraftSpec, drill?: Drill): World {
  const field = testFieldEnvironment(wind), env = drill ? { ...field, goals: [], nav: TEST_FIELD.goals, chart: { ...field.chart, route: [] } } : field
  const create = () => {
    const { state } = createFlight(spec, start, env)
    return drill && start.place === 'air' ? { ...state, posM: [0, -drill.approachM, state.posM[2]] as V3 } : state
  }
  return { create, env: () => env }
}
