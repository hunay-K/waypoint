import { describe, expect, test } from 'vitest'
import { HANI12 } from '../src/aircraft/hani12'
import { readout } from '../src/cockpit/readout'
import { toFrame, type SimFrame } from '../src/sim/frame'
import { createHost } from '../src/sim/host'
import { testFieldEnvironment } from '../src/world/testField'

const wind = { windEnuMps: [0, 0, 0] as const, gustMps: 0 }
const host = createHost({ sessionId: 's', start: { place: 'air', assist: 'stable', payloadKg: 850, fuelKg: 400, seed: 1, altitudeM: 500, speedMps: 80 }, wind })
host.advance(1)
const frame = toFrame(host.state, 's', testFieldEnvironment(wind), HANI12)
const at = (patch: Partial<SimFrame>) => readout({ ...frame, ...patch }, 'metric')

describe('계기 표시', () => {
  test('속도 두 가지와 높이 두 가지를 서로 다른 라벨로 표시한다', () => {
    const r = readout({ ...frame, airspeedMps: 80, groundSpeedMps: 70, heightM: 480, altitudeM: 500, climbMps: -2.5 }, 'metric')
    expect(r.airspeed).toEqual({ label: '대기속도', value: '288', unit: 'km/h' })
    expect(r.groundSpeed).toEqual({ label: '지면속도', value: '252', unit: 'km/h' })
    expect(r.height).toEqual({ label: '지면 위 높이', value: '480', unit: 'm' })
    expect(r.altitude).toEqual({ label: '고도 (시험장 기준면)', value: '500', unit: 'm' })
    expect(r.climb).toEqual({ label: '상승률', value: '-2.5', unit: 'm/s' })
  })
  test('항공 단위로 바꾼다', () => {
    const r = readout({ ...frame, airspeedMps: 80, altitudeM: 500, climbMps: 5.08, fuelKg: 400 }, 'aviation')
    expect(r.airspeed).toMatchObject({ value: '156', unit: 'kt' })
    expect(r.altitude).toMatchObject({ value: '1640', unit: 'ft' })
    expect(r.climb).toMatchObject({ value: '+1000', unit: 'ft/min' })
    expect(r.fuel).toMatchObject({ value: '882', unit: 'lb' })
  })
  test('화물편이 아니면 빈 화물칸, 화물편이면 무게와 상태를 보인다', () => {
    expect(at({}).cargo).toEqual({ weight: '없음', state: '빈 화물칸' })
    const chart = { ...frame.chart, cargo: { kg: 2500, state: '고정됨' } }
    expect(at({ chart }).cargo).toEqual({ weight: '2500 kg', state: '고정됨' })
    expect(readout({ ...frame, chart }, 'aviation').cargo.weight).toBe('5512 lb')
  })
  test('지면 자료가 없으면 높이를 0으로 만들지 않는다', () => {
    expect(at({ heightM: null }).height.value).toBe('자료 없음')
  })
  test('착륙 장치와 플랩은 전환 중과 완료를 구분한다', () => {
    expect(at({ gear01: 0, gearDown: false }).gear).toBe('올림')
    expect(at({ gear01: 0.4, gearDown: true }).gear).toBe('내리는 중')
    expect(at({ gear01: 0.4, gearDown: false }).gear).toBe('올리는 중')
    expect(at({ gear01: 1, gearDown: true }).gear).toBe('내림 고정')
    expect(at({ flap01: 0.5, flapTarget: 0.5 }).flap).toBe('50%')
    expect(at({ flap01: 0.2, flapTarget: 0.5 }).flap).toBe('20%, 50%로 이동 중')
  })
  test('선택값과 실제 작동 모드를 나란히 표시한다', () => {
    const r = at({ assist: { ...frame.assist, mode: 'stable', hdgOn: true, altOn: false, hdgRad: Math.PI / 2, altM: 700 } })
    expect(r).toMatchObject({ mode: '자세 안정', hdg: { selected: '090°', on: true }, alt: { selected: '700 m', on: false } })
  })
  test('바람은 불어오는 방향으로 표시한다', () => {
    expect(at({ windEnuMps: [5, 0, 0] }).wind).toBe('270°에서 5 m/s')
    expect(at({ windEnuMps: [0, 0, 1] }).wind).toBe('무풍')
  })
  test('방향은 000~359°로 표시한다', () => {
    expect(at({ headingRad: -0.001 }).heading).toBe('000°')
    expect(at({ headingRad: -Math.PI / 2 }).heading).toBe('270°')
  })
  test('실속과 낮은 연료, 장치를 내리지 않은 접근을 경고한다', () => {
    expect(at({ stall: true }).alerts).toContain('실속')
    expect(at({ fuelKg: 20 }).alerts).toContain('연료 부족')
    expect(at({ heightM: 60, climbMps: -3, gear01: 0, gearDown: false }).alerts).toContain('착륙 장치 확인')
    expect(at({}).alerts).toEqual([])
  })
  test('다음 목적지까지 거리와 도착 예상 시간을 표시하고, 다 돌면 활주로를 가리킨다', () => {
    const r = at({ goalIndex: 0, groundSpeedMps: 70 })
    expect(r.next).toMatchObject({ name: '이륙 후 직진', distance: expect.stringMatching(/km$/), eta: expect.stringMatching(/분|초/) })
    expect(at({ goalIndex: 4 }).next.name).toBe('활주로')
    expect(at({ groundSpeedMps: 0 }).next.eta).toBe('이동 전')
    // 목표에서 멀어지는 동안에는 도착 시간을 지어내지 않는다.
    expect(at({ goalIndex: 0, velocityLocalMps: [0, -70, 0] }).next.eta).toBe('멀어지는 중')
    // 비스듬히 날면 가까워지는 만큼만 센다.
    const near = { goalIndex: 0, localM: [0, 0, 240] as const }
    expect(at({ ...near, velocityLocalMps: [60, 42, 0], groundSpeedMps: 73 }).next.eta).toBe('1분 40초')
  })
})
