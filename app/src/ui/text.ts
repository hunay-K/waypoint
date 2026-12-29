import type { Offer } from '../domain/contracts'
import { balance } from '../domain/pilot'
import { withKeys } from '../input/keys'
import type { ContractRecord, JobKind } from '../domain/types'
import type { TrainingKind } from '../world/aurora'
import { airportName, regionOf } from '../world/regions'

interface JobText { summary: string; load: string; bonus: string; seconds: number }

// seconds는 V1 단축 코스를 보조 조종 1배속으로 비행한 실측값(node test/core.cjs)이다.
const TEXT: Record<JobKind, JobText> = {
  pax: { summary: '여행객 10명을 태우고 도착지까지 편안하게 운항합니다.', load: '승객 10명', bonus: '급선회와 급격한 기울임 없이 비행하면 받습니다.', seconds: 79 },
  freight: { summary: '공연 장비를 싣고 무거운 기체로 부드럽게 착륙합니다.', load: '공연 장비', bonus: '초속 5m 이하로 부드럽게 접지하면 받습니다.', seconds: 86 },
  survey: { summary: '상층 관측 지점 세 곳을 지나며 가상 기상 자료를 수집합니다.', load: '관측 장비', bonus: '초속 5m 이하로 부드럽게 접지하면 받습니다.', seconds: 69 },
  control: { summary: '공중 경기에서 점령 고리 네 곳을 차례로 통과하고 귀환합니다.', load: '훈련 장비', bonus: '초속 5m 이하로 부드럽게 접지하면 받습니다.', seconds: 61 },
  light: { summary: '채점 구간 세 곳에서 신호에 맞춰 {KeyE} 키를 눌러 빛 표식을 남깁니다.', load: '훈련 장비', bonus: '초속 5m 이하로 부드럽게 접지하면 받습니다.', seconds: 76 },
  assist: { summary: '모의 구조팀의 호출 네 건에 순서대로 {KeyE} 키로 응답합니다.', load: '훈련 장비', bonus: '초속 5m 이하로 부드럽게 접지하면 받습니다.', seconds: 81 },
}

/** 입문 보조로 1배속으로 훈련을 마칠 때까지 계산한 시간 (test/training.test.ts) */
export const TRAINING_SEC: Record<TrainingKind, number> = { survey: 1020, control: 560, light: 710, assist: 680 }

export const jobName = (kind: JobKind) => balance.jobs.find(j => j.id === kind)!.name

export function jobText(kind: JobKind, from: string): JobText {
  if (!regionOf(from)?.relief) return { ...TEXT[kind], summary: withKeys(TEXT[kind].summary) }
  return kind === 'pax'
    ? { ...TEXT.pax, summary: '구호 인력을 태우고 가상의 지원 거점으로 이동합니다.', load: '구호 인력 10명' }
    : { ...TEXT.freight, summary: '가상의 지원 거점에 보낼 의료 물품을 운송합니다.', load: '의료 물품' }
}

export const routeText = (stops: readonly string[]) =>
  stops[0] === 'aurora' ? airportName('aurora') : stops.map(airportName).join(' → ')

export const contractStops = (c: ContractRecord) => [c.legs[0].from, ...c.legs.map(l => l.to)]

export const SHAPE: Record<Offer['shape'], string> = { single: '편도', round: '왕복', via: '경유', urgent: '긴급' }

export function duration(seconds: number) {
  const s = Math.round(seconds)
  return s < 60 ? `${s}초` : `${Math.floor(s / 60)}분 ${s % 60}초`
}

/** 분 단위로 어림한 시간 */
export function roughly(seconds: number) {
  const m = Math.round(seconds / 60)
  return m < 60 ? `약 ${m}분` : `약 ${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}`
}

export function lockText(lock: NonNullable<Offer['lock']>) {
  return [
    lock.xp && `XP ${lock.xp} 부족`,
    lock.reputation && `평판 ${lock.reputation} 부족`,
    lock.level && `레벨 ${lock.level} 필요`,
  ].filter(Boolean).join(', ')
}
