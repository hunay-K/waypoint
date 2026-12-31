import { LESSONS, type LessonId } from './lessons'
import { TIPS, type TipId } from './tips'

/** 이 브라우저에만 두는 튜토리얼의 진행. 경력 저장과 보상에는 쓰지 않는다. */
export interface Progress {
  passed: readonly LessonId[]
  /** 이미 보인 첫 실지형 운항 안내 */
  tips: readonly TipId[]
  /** 처음 온 사람에게 권하는 줄에 답했는가 */
  greeted: boolean
  /** 메뉴에 경력 안내를 보인다. */
  guide: boolean
}
export const FRESH: Progress = { passed: [], tips: [], greeted: false, guide: false }

export function parseProgress(text: string | null): Progress {
  let raw: Record<string, unknown>
  try { raw = Object(JSON.parse(text ?? '')) } catch { return FRESH }
  const known = <T extends string>(all: readonly { id: T }[], v: unknown) => Array.isArray(v) ? all.map(x => x.id).filter(id => v.includes(id)) : []
  return { passed: known(LESSONS, raw.passed), tips: known(TIPS, raw.tips), greeted: raw.greeted === true, guide: raw.guide === true }
}

const KEY = 'waypoint.tutorial'
const listeners = new Set<() => void>()
const read = () => { try { return parseProgress(localStorage.getItem(KEY)) } catch { return FRESH } }
let now = read()
const apply = (next: Progress) => { now = next; listeners.forEach(f => f()) }
if (typeof addEventListener === 'function') addEventListener('storage', e => { if (e.key === KEY) apply(read()) })

export const progress = () => now
export function changeProgress(patch: Partial<Progress>) {
  apply({ ...now, ...patch })
  try { localStorage.setItem(KEY, JSON.stringify(now)) } catch { /* 저장이 막혀도 창을 닫을 때까지는 적용한다. */ }
}
export const onProgress = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }
