import { expect, test } from 'vitest'
import { cancel, expire, grant, occupy, queuePosition, release, request, type Reservation } from '../src/atc/reservations'
import { PLAYER } from '../src/ops/operation'

const ask = (list: Reservation[], aircraftId: string, resourceIds: string[], tick: number, expiryTick = tick + 6000) =>
  request(list, { sessionId: 's', requestId: `${aircraftId}:${resourceIds[0]}`, aircraftId, resourceIds, tick, expiryTick })
const states = (list: Reservation[]) => Object.fromEntries(list.map(r => [`${r.aircraftId}:${r.resourceId}`, r.state]))

test('ATC-01 세 기체가 한 주기장을 함께 요청하면 기체 ID 순으로 한 대만 승인한다', () => {
  let list: Reservation[] = []
  for (const id of ['C', 'A', 'B']) list = ask(list, id, ['stand:1'], 100)
  list = grant(list)
  expect(states(list)).toEqual({ 'A:stand:1': 'granted', 'B:stand:1': 'queued', 'C:stand:1': 'queued' })
  expect(grant(list)).toEqual(list)
  expect([queuePosition(list, 'B:stand:1'), queuePosition(list, 'C:stand:1')]).toEqual([1, 2])
})

test('AIRPORT-01 하나뿐인 주기장을 플레이어와 주변 항공기가 같은 틱에 요청하면 예약은 한 건이다', () => {
  for (const order of [[PLAYER, 'gimpo-1'], ['gimpo-1', PLAYER]]) {
    let list: Reservation[] = []
    for (const id of order) list = ask(list, id, ['gimpo/stand/1'], 5)
    // 먼저 부른 쪽이 아니라 기체 ID로 정해져 다시 계산해도 같은 쪽이 받는다.
    expect(states(grant(list))).toEqual({ 'PLAYER:gimpo/stand/1': 'granted', 'gimpo-1:gimpo/stand/1': 'queued' })
  }
})

test('ATC-02 기다리던 기체를 제거하면 다음 기체의 순번이 당겨진다', () => {
  let list: Reservation[] = []
  for (const [i, id] of ['A', 'B', 'C'].entries()) list = grant(ask(list, id, ['stand:1'], i))
  list = cancel(list, 'B:stand:1')
  expect(queuePosition(list, 'C:stand:1')).toBe(1)
  list = grant(release(occupy(list, 'A', 'stand:1'), 'A', 'stand:1'))
  expect(states(list)).toEqual({ 'C:stand:1': 'granted' })
})

test('점유한 자원은 비우기 전에는 취소나 시간 만료로 넘어가지 않는다', () => {
  let list = grant(ask([], 'A', ['runway'], 0, 60))
  list = occupy(list, 'A', 'runway')
  list = grant(ask(list, 'B', ['runway'], 1))
  list = grant(expire(cancel(list, 'A:runway'), 100_000))
  expect(states(list)).toEqual({ 'A:runway': 'occupied', 'B:runway': 'queued' })
  // 점유 전의 승인은 시간이 지나면 풀린다.
  let waiting = grant(ask([], 'A', ['runway'], 0, 60))
  waiting = grant(ask(waiting, 'B', ['runway'], 1))
  expect(states(grant(expire(waiting, 60)))).toEqual({ 'B:runway': 'granted' })
})

test('여러 구간을 함께 요청하면 모두 비었을 때만 한꺼번에 승인하고 그 사이 다른 기체를 막지 않는다', () => {
  let list = occupy(grant(ask([], 'AI', ['t1'], 0)), 'AI', 't1')
  list = grant(ask(list, 'ME', ['t1', 't2'], 1))
  expect(states(list)).toEqual({ 'AI:t1': 'occupied', 'ME:t1': 'queued', 'ME:t2': 'queued' })
  expect(queuePosition(list, 'ME:t1')).toBe(1)
  // 앞 기체가 길을 비우려면 다음 구간을 받을 수 있어야 한다.
  list = grant(ask(list, 'AI', ['t2'], 2))
  expect(states(list)['AI:t2']).toBe('granted')
  list = release(release(list, 'AI', 't1'), 'AI', 't2')
  expect(states(grant(list))).toEqual({ 'ME:t1': 'granted', 'ME:t2': 'granted' })
})

test('같은 요청 ID를 다시 보내면 한 건만 남는다', () => {
  const once = ask([], 'A', ['stand:1'], 5)
  expect(ask(once, 'A', ['stand:1'], 9)).toEqual(once)
})
