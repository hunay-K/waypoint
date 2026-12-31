import type { Stage } from '../ops/operation'

export type TipId = 'services' | 'answer' | 'rate' | 'takeOver' | 'leave'
/** 안내할 때인지 판단하는 데 쓰는 비행의 지금 */
export interface Moment { stage: Stage; asking: boolean; auto: boolean; /** 배속을 쓸 수 없는 구간 */ limited: boolean; rate: number }
interface Tip { id: TipId; text: string; when(m: Moment): boolean }

const cruising = (m: Moment) => m.stage === 'airborne' && !m.limited
/** 첫 실지형 운항에서 한 번씩만 알리는 것. 앞의 것부터 보인다. */
export const TIPS: readonly Tip[] = [
  { id: 'services', text: '‘모두 시작’을 누르면 탑승과 급유, 점검을 함께 합니다. 끝나야 출발할 수 있습니다.', when: m => m.stage === 'parked' },
  { id: 'answer', text: '관제와 지상 요원의 안내에는 {KeyE} 키나 아래 버튼으로 답하세요. 답해야 다음으로 넘어갑니다.', when: m => m.asking },
  { id: 'rate', text: '{KeyT} 키를 누르면 2배속, 4배속으로 빨라집니다. 이륙과 접근, 응답을 기다리는 동안에는 저절로 1배속이 됩니다.', when: m => cruising(m) && m.rate === 1 },
  { id: 'takeOver', text: '지금은 입문 보조가 조종합니다. {KeyH} 키로 넘겨받고, {KeyP} 키로 멈춘 창에서 다시 맡길 수 있습니다.', when: m => cruising(m) && m.auto },
  { id: 'leave', text: '오래 비울 때는 {KeyP} 키로 멈추고 ‘저장 후 나가기’를 누르세요. 의뢰 화면에서 이어서 비행합니다.', when: cruising },
]

/** 보이던 안내는 그 일이 끝나면 본 것으로 치고, 다음 것을 고른다. */
export function nextTip(now: TipId | null, seen: readonly TipId[], m: Moment): { now: TipId | null; seen: readonly TipId[] } {
  if (now && TIPS.find(t => t.id === now)!.when(m)) return { now, seen }
  const after = now ? [...seen, now] : seen
  return { now: TIPS.find(t => !after.includes(t.id) && t.when(m))?.id ?? null, seen: after }
}
