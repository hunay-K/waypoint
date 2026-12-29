import { describe, expect, test } from 'vitest'
import { grant, holder, release, request, seize, type Reservation } from '../src/atc/reservations'
import { craftPose, moveTraffic, resumeTraffic, startTraffic, visit, type Traffic } from '../src/atc/traffic'
import { portOf } from '../src/world/airport/port'

const [gimpo, jeju] = [portOf('gimpo')!, portOf('jeju')!]
const MINUTE = 3600

function run(level: 'low' | 'normal', ticks: number, check?: (t: Traffic, list: Reservation[], tick: number) => void, from?: { traffic: Traffic; list: Reservation[]; tick: number }, port = gimpo) {
  let { traffic, list, tick } = from ?? { traffic: startTraffic(level, port, port.stands[0].id, 0), list: [] as Reservation[], tick: 0 }
  if (!from) list = seize(list, { sessionId: 's', aircraftId: 'PLAYER', resourceId: `${port.id}/stand/${port.stands[0].id}`, tick: 0 })
  for (const end = tick + ticks; tick < end;) {
    tick++
    const next = moveTraffic(traffic, list, { sessionId: 's', port, end: port.ends[0], tick })
    traffic = next.traffic
    list = grant(next.reservations)
    check?.(traffic, list, tick)
  }
  return { traffic, list, tick }
}

describe('주변 항공기', () => {
  test('끔, 낮음, 보통에 따라 대수가 다르고 끔이면 아무 일도 하지 않는다', () => {
    expect((['off', 'low', 'normal'] as const).map(l => startTraffic(l, gimpo, null, 0).craft.length)).toEqual([0, 2, 4])
    const off = startTraffic('off', gimpo, null, 0)
    expect(moveTraffic(off, [], { sessionId: 's', port: gimpo, end: gimpo.ends[0], tick: 1 })).toEqual({ traffic: off, reservations: [] })
  })

  test.each([['김포', gimpo], ['제주', jeju]])('%s에서 40분 동안 한 자원을 두 대가 쓰지 않고, 뜨고 내리기를 되풀이한다', (_name, port) => {
    const modes = new Map<string, Set<string>>()
    run('normal', 40 * MINUTE, (t, list, tick) => {
      if (tick % 20) return
      const used = list.filter(r => r.state !== 'queued').map(r => r.resourceId)
      expect(new Set(used).size).toBe(used.length)
      for (const c of t.craft) {
        if (!modes.has(c.id)) modes.set(c.id, new Set())
        modes.get(c.id)!.add(c.mode)
        // 땅에 있는 기체는 언제나 실제로 있는 자리를 예약해 둔다.
        if (c.mode === 'takeoff' && c.upM === 0) expect(holder(list, `${port.id}/runway`)).toBe(c.id)
        if (c.mode === 'parked') expect(holder(list, `${port.id}/stand/${c.standId}`)).toBe(c.id)
      }
      // 땅 위의 두 기체가 겹치지 않는다.
      const down = t.craft.filter(c => c.mode !== 'away').map(c => craftPose(c, port, port.ends[0], tick)).filter(p => p.aboveM < 5)
      for (let i = 0; i < down.length; i++) for (let j = 0; j < i; j++) expect(Math.hypot(down[i].at[0] - down[j].at[0], down[i].at[1] - down[j].at[1])).toBeGreaterThan(15)
    }, undefined, port)
    for (const seen of modes.values()) for (const mode of ['parked', 'taxi', 'takeoff', 'away', 'approach', 'rollout']) expect(seen).toContain(mode)
  })

  test('현재 구간과 다음 구간만 예약한다', () => {
    run('normal', 6 * MINUTE, (t, list, tick) => {
      if (tick % 30) return
      // 짧은 구간은 다음 구간과 묶으므로 현재 구간의 끝에서 40m 안에 시작하는 곳까지다.
      for (const c of t.craft) for (const r of list) {
        const s = r.aircraftId === c.id && c.route?.spans.find(s => `gimpo/${s.id}` === r.resourceId), here = c.route?.spans.find(s => s.to > c.doneM)
        if (s && here && r.state !== 'occupied') expect(s.from - here.to).toBeLessThan(40)
      }
    })
  })

  test('플레이어가 활주로를 먼저 잡으면 들어가지 않고 정지선에서 기다린다', () => {
    let traffic = startTraffic('low', gimpo, gimpo.stands[0].id, 0), list: Reservation[] = seize([], { sessionId: 's', aircraftId: 'PLAYER', resourceId: 'gimpo/runway', tick: 0 })
    for (let tick = 1; tick < 12 * MINUTE; tick++) {
      const next = moveTraffic(traffic, list, { sessionId: 's', port: gimpo, end: gimpo.ends[0], tick })
      traffic = next.traffic
      list = grant(next.reservations)
      expect(holder(list, 'gimpo/runway')).toBe('PLAYER')
      expect(traffic.craft.some(c => c.upM === 0 && ['takeoff', 'rollout'].includes(c.mode))).toBe(false)
    }
    expect(traffic.craft.some(c => c.mode === 'taxi' && c.speedMps === 0)).toBe(true)
  })

  test('정지선에서 먼저 기다리던 출발 기체도 활주로를 기다리는 플레이어에게 순서를 넘기고, 그 뒤에 이륙한다', () => {
    let traffic = startTraffic('low', jeju, null, 0), list: Reservation[] = seize([], { sessionId: 's', aircraftId: 'OTHER', resourceId: 'jeju/runway', tick: 0 }), tick = 0
    const step = () => { tick++; const next = moveTraffic(traffic, list, { sessionId: 's', port: jeju, end: jeju.ends[0], tick }); traffic = next.traffic; list = grant(next.reservations) }
    const departing = () => list.some(r => r.resourceId === 'jeju/runway' && r.state === 'queued' && traffic.craft.some(c => c.id === r.aircraftId && c.mode === 'taxi'))
    while (!departing() && tick < 10 * MINUTE) step()
    expect(departing()).toBe(true)
    for (let i = 0; i < 60; i++) step()
    list = request(list, { sessionId: 's', requestId: 'landing', aircraftId: 'PLAYER', resourceIds: ['jeju/runway'], tick, expiryTick: Infinity })
    step()
    list = release(list, 'OTHER', 'jeju/runway')
    step()
    expect(holder(list, 'jeju/runway')).toBe('PLAYER')
    list = release(list, 'PLAYER', 'jeju/runway')
    for (let i = 0; i < 3 * MINUTE && !traffic.craft.some(c => c.mode === 'takeoff' && c.upM === 0); i++) step()
    expect(traffic.craft.some(c => c.mode === 'takeoff' && c.upM === 0)).toBe(true)
  })

  test('다른 공항으로 떠나면 요약해 두고 돌아오면 같은 기체를 되살린다', () => {
    const before = run('normal', 5 * MINUTE)
    const away = visit(before.traffic, before.list, 'normal', jeju, null, before.tick)
    expect(away.traffic.airportId).toBe('jeju')
    expect(away.traffic.craft.every(c => c.id.startsWith('jeju'))).toBe(true)
    expect(away.reservations.some(r => r.aircraftId.startsWith('gimpo'))).toBe(false)
    const back = visit(away.traffic, away.reservations, 'normal', gimpo, null, before.tick + 60 * MINUTE)
    expect(back.traffic.craft.map(c => c.id)).toEqual(before.traffic.craft.map(c => c.id))
    expect(back.traffic.craft.every(c => c.mode === 'parked' || c.mode === 'away')).toBe(true)
  })

  test('다시 불러오면 예약을 비우고 실제 위치부터 점유한다', () => {
    const { traffic, tick } = run('normal', 3 * MINUTE)
    const list = grant(resumeTraffic(traffic, [], { sessionId: 's2', port: gimpo, end: gimpo.ends[0], tick }))
    expect(list.every(r => r.sessionId === 's2' && r.state === 'occupied')).toBe(true)
    for (const c of traffic.craft.filter(c => c.mode === 'parked')) expect(holder(list, `gimpo/stand/${c.standId}`)).toBe(c.id)
    run('normal', 5 * MINUTE, (_t, now) => { const used = now.filter(r => r.state !== 'queued').map(r => r.resourceId); expect(new Set(used).size).toBe(used.length) }, { traffic, list, tick })
  })
})
