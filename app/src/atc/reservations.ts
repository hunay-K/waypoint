export interface Reservation {
  sessionId: string
  requestId: string
  aircraftId: string
  resourceId: string
  enqueueTick: number
  state: 'queued' | 'granted' | 'occupied'
  /** 이 틱까지 들어가지 않으면 풀린다. */
  expiryTick: number
}
type List = readonly Reservation[]

/** 같은 요청 ID는 한 번만 받는다. 여러 자원을 함께 요청하면 모두 비었을 때 한꺼번에 승인한다. */
export function request(list: List, r: { sessionId: string; requestId: string; aircraftId: string; resourceIds: readonly string[]; tick: number; expiryTick: number }): Reservation[] {
  if (list.some(x => x.requestId === r.requestId)) return [...list]
  const { sessionId, requestId, aircraftId } = r
  // 이미 가진 자원은 다시 줄을 서지 않는다.
  const wanted = r.resourceIds.filter(id => !list.some(x => x.aircraftId === aircraftId && x.resourceId === id && x.state !== 'queued'))
  return [...list, ...wanted.map((resourceId): Reservation => ({ sessionId, requestId, aircraftId, resourceId, enqueueTick: r.tick, state: 'queued', expiryTick: r.expiryTick }))]
}

/** 먼저 요청한 기체부터, 같은 틱이면 기체 ID 순으로 승인한다. */
export function grant(list: List): Reservation[] {
  const taken = new Set(list.filter(r => r.state !== 'queued').map(r => r.resourceId))
  const granted = new Set<string>()
  const queue = list.filter(r => r.state === 'queued').sort((a, b) => a.enqueueTick - b.enqueueTick || (a.aircraftId < b.aircraftId ? -1 : a.aircraftId > b.aircraftId ? 1 : 0))
  for (const { requestId } of queue) {
    if (granted.has(requestId)) continue
    const group = queue.filter(r => r.requestId === requestId)
    if (group.some(r => taken.has(r.resourceId))) continue
    granted.add(requestId)
    for (const r of group) taken.add(r.resourceId)
  }
  return granted.size ? list.map(r => r.state === 'queued' && granted.has(r.requestId) ? { ...r, state: 'granted' } : r) : [...list]
}

/** 실제로 들어갔음을 기록한다. 승인 없이 들어간 경우에도 비울 때까지 다른 기체에 넘기지 않는다. */
export const occupy = (list: List, aircraftId: string, resourceId: string): Reservation[] =>
  list.map(r => r.aircraftId === aircraftId && r.resourceId === resourceId ? { ...r, state: 'occupied' } : r)
export const release = (list: List, aircraftId: string, resourceId: string): Reservation[] =>
  list.filter(r => r.aircraftId !== aircraftId || r.resourceId !== resourceId)
/** 아직 들어가지 않은 요청만 거둔다. */
export const cancel = (list: List, requestId: string): Reservation[] => list.filter(r => r.requestId !== requestId || r.state === 'occupied')
export const expire = (list: List, tick: number): Reservation[] => list.filter(r => r.state !== 'granted' || r.expiryTick > tick)

export const holds = (list: List, aircraftId: string, resourceId: string) => list.some(r => r.aircraftId === aircraftId && r.resourceId === resourceId && r.state !== 'queued')
export const holder = (list: List, resourceId: string) => list.find(r => r.resourceId === resourceId && r.state !== 'queued')?.aircraftId ?? null

/** 같은 자원을 두고 앞에 있는 다른 기체의 수. 승인됐거나 없는 요청이면 0이다. */
export function queuePosition(list: List, requestId: string) {
  const mine = list.filter(r => r.requestId === requestId && r.state === 'queued')
  const ahead = new Set<string>()
  for (const m of mine) for (const r of list) {
    if (r.aircraftId === m.aircraftId || r.resourceId !== m.resourceId) continue
    if (r.state !== 'queued' || r.enqueueTick < m.enqueueTick || (r.enqueueTick === m.enqueueTick && r.aircraftId < m.aircraftId)) ahead.add(r.aircraftId)
  }
  return ahead.size
}

/** 실제로 들어가 있는 자원을 기록한다. 다른 기체가 가진 자원이면 빼앗지 않고 그대로 둔다. */
export function seize(list: List, r: { sessionId: string; aircraftId: string; resourceId: string; tick: number }): Reservation[] {
  const owner = holder(list, r.resourceId)
  if (owner && owner !== r.aircraftId) return [...list]
  if (list.some(x => x.aircraftId === r.aircraftId && x.resourceId === r.resourceId)) return occupy(list, r.aircraftId, r.resourceId)
  return [...list, { ...r, requestId: `${r.aircraftId}:${r.resourceId}:${r.tick}`, enqueueTick: r.tick, state: 'occupied', expiryTick: Infinity }]
}

/** 경로를 따라가며 지금 있는 구간은 점유하고 꼬리까지 빠져나온 구간은 놓는다. */
export function follow(list: List, r: { sessionId: string; aircraftId: string; portId: string; tick: number }, spans: readonly { id: string; from: number; to: number }[], doneM: number): Reservation[] {
  let out = [...list]
  for (const s of spans) {
    const resourceId = `${r.portId}/${s.id}`
    if (doneM - TAIL_M > s.to) { if (out.some(x => x.aircraftId === r.aircraftId && x.resourceId === resourceId)) out = release(out, r.aircraftId, resourceId) }
    else if (doneM > s.from && !out.some(x => x.aircraftId === r.aircraftId && x.resourceId === resourceId && x.state === 'occupied')) out = seize(out, { sessionId: r.sessionId, aircraftId: r.aircraftId, resourceId, tick: r.tick })
  }
  return out
}
const TAIL_M = 12
