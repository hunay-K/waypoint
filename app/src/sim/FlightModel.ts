import type { Controls, FlightEvent } from '../domain/types'

/** 화면과 계기가 읽는 한 틱의 상태. SI 단위와 rad를 쓴다. */
export interface Reading {
  tick: number
  speedMps: number
  altitudeM: number
  climbMps: number
  headingRad: number
  throttle01: number
  gearDown: boolean
  flap01: number
  aid: boolean
  airborne: boolean
  quality: boolean
  goalsDone: number
  distanceM: number
  /** 지금 E 응답을 받는 구간인지 */
  respond: boolean
  /** 응답 구간이 가까워 배속을 1배로 제한하는지 */
  slow: boolean
}

/**
 * 비행 계산과 화면, 경력 규칙 사이의 경계.
 * step은 정확히 1/60초를 진행하고 사건만 돌려준다. 금액과 저장을 알지 못한다.
 * V1 단축 코스만 이 인터페이스를 쓴다. 여섯 기종의 물리는 Worker에서 돌아 화면과 host, link로 연결한다(host.ts 참고).
 * 단축 운항을 없애면 이 파일과 v1Flight.ts를 지운다.
 */
export interface FlightModel {
  read(): Reading
  step(controls: Controls): FlightEvent[]
  /** 재개에 필요한 전체 상태. structuredClone으로 복사할 수 있는 값이어야 한다. */
  snapshot(): unknown
}

/** 모델을 읽어 그리기만 한다. 비행 상태를 바꾸지 않는다. */
export interface FlightRenderer {
  resize(): void
  draw(): void
}
