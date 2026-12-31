import { aircraft, balance, money } from '../domain/pilot'
import type { Save } from '../domain/types'

export type CareerStep = 'accept' | 'depart' | 'settle' | 'hangar' | 'plane'
export const CAREER: readonly { id: CareerStep; name: string }[] = [
  { id: 'accept', name: '의뢰 수락' }, { id: 'depart', name: '출발' }, { id: 'settle', name: '운임 받기' }, { id: 'hangar', name: '격납고 마련' }, { id: 'plane', name: '첫 기체 구매' },
]

/** 경력에서 지금 할 일. 따로 저장하지 않고 경력 기록만 보고 정한다. 첫 기체를 사면 끝난다. */
export function careerStep({ pilot, hangar, airframes, contract }: Save): CareerStep | null {
  if (airframes.length) return null
  if (hangar) return 'plane'
  if (pilot.xp > 0) return 'hangar'
  return !contract ? 'accept' : contract.status === 'pending' ? 'settle' : 'depart'
}

const PAX = balance.jobs.find(j => j.id === 'pax')!
/** 여객 우수 운항으로 이 금액을 버는 데 필요한 횟수 */
const flights = (needCR: number) => { const n = Math.ceil(needCR / (PAX.fee + balance.qualityCR)), word = ['', '한', '두', '세', '네', '다섯'][n]; return word ? `${word} 번` : `${n}번` }

export function careerText(save: Save): string | null {
  const step = careerStep(save), { credits } = save.pilot, plane = aircraft('hani12')
  switch (step) {
    case 'accept': return '‘여객 운송 편도’를 고르고 ‘의뢰 수락’을 누르세요. 하늬 12는 무료로 빌립니다.'
    case 'depart': return save.contract!.status === 'flying' ? '진행 중인 비행이 있습니다. ‘이어서 비행’을 누르면 멈춘 곳에서 이어집니다.'
      : '처음에는 1~2분이면 끝나는 ‘단축 운항’을 고르고 ‘보조 조종으로 출발’을 누르세요. 보수는 실지형 운항과 같습니다.'
    case 'settle': return '도착했습니다. ‘운임 받기’를 눌러야 돈과 경험치가 들어옵니다.'
    case 'hangar': {
      const need = balance.hangarCR + plane.price - credits, price = `격납고 ${money(balance.hangarCR)}와 ${plane.name} ${money(plane.price)}`
      return need > 0 ? `다음 목표는 내 기체입니다. ${price}가 필요합니다. 여객 우수 운항 ${flights(need)}이면 모입니다.` : `${price}를 모두 살 수 있습니다. ‘격납고’에서 거점을 고르고 ‘격납고 구매’를 누르세요.`
    }
    case 'plane': {
      const need = plane.price - credits
      return need > 0 ? `이제 ${plane.name}를 살 차례입니다. 여객 우수 운항 ${flights(need)}이면 ${money(plane.price)}가 모입니다.` : `‘격납고’에서 ${plane.name}를 고르고 ‘기체 구매’를 누르세요. 내 기체로 운항하면 구간마다 ${money(balance.ownedCR)}을 더 받습니다.`
    }
    default: return null
  }
}
