import { describe, expect, test } from 'vitest'
import { alongRunway, endFor, onPaved, onRunway, portOf, type Port, type XY } from '../src/world/airport/port'
import { headingAt, inStand, pointAt, project, routeIn, routeOut } from '../src/world/airport/taxi'

const ports = ['gimpo', 'jeju'].map(id => portOf(id)!)
const gap = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1])
const cases = ports.flatMap(port => port.ends.flatMap(end => port.stands.map(stand => [`${port.id} ${end.name} ${stand.id}`, port, end, stand] as const)))

describe('공항', () => {
  test('활주로 방향과 길이가 공표된 이름, 양 끝과 맞는다', () => {
    const facts = ports.flatMap((p: Port) => p.ends.map(e => [e.name, Math.round(((e.headingRad * 180 / Math.PI) + 360) % 360 / 10), Math.round(e.lengthM / 10), Math.round(e.altitudeM)]))
    expect(facts).toEqual([['14L', 14, 360, 12], ['32R', 32, 360, 13], ['07', 6, 318, 26], ['25', 24, 318, 23]])
    for (const p of ports) for (const e of p.ends) {
      expect(alongRunway(e, e.start)[0]).toBeCloseTo(0, 6)
      const other = p.ends.find(x => x !== e)!
      expect(alongRunway(e, other.start)[0]).toBeCloseTo(e.lengthM, 0)
      expect(onRunway(p, e.start.map((v, i) => v + e.dir[i] * 50) as unknown as XY)).toBe(true)
    }
    expect(portOf('없는 공항')).toBeNull()
  })
  test('바람을 안고 뜨고 내리는 쪽을 고르고 무풍이면 첫 방향을 쓴다', () => {
    const [gimpo, jeju] = ports
    const wind = (fromDeg: number, mps = 5) => [-mps * Math.sin(fromDeg * Math.PI / 180), -mps * Math.cos(fromDeg * Math.PI / 180), 0] as const
    expect([endFor(gimpo, wind(140)).name, endFor(gimpo, wind(320)).name, endFor(gimpo, [0, 0, 0]).name]).toEqual(['14L', '32R', '14L'])
    expect([endFor(jeju, wind(60)).name, endFor(jeju, wind(250)).name]).toEqual(['07', '25'])
  })
})

describe('지상 이동 경로', () => {
  test.each(cases)('%s 출발 경로는 주기장에서 정지선을 거쳐 활주로 시작 쪽에 정렬한다', (_name, port, end, stand) => {
    const r = routeOut(port, stand, end)!
    expect(gap(r.points[0], stand.at)).toBeLessThan(1)
    const last = r.alongM.at(-1)!
    const [along, right] = alongRunway(end, pointAt(r, last))
    expect(along).toBeGreaterThan(20)
    expect(along).toBeLessThan(400)
    expect(Math.abs(right)).toBeLessThan(1)
    expect(Math.abs(Math.sin(headingAt(r, last - 1) - end.headingRad))).toBeLessThan(0.02)
    expect(Math.cos(headingAt(r, last - 1) - end.headingRad)).toBeGreaterThan(0)
    expect(Math.abs(alongRunway(end, pointAt(r, r.holdM!))[1])).toBeGreaterThan(70)
    // 구간은 빈틈없이 이어지고 경로는 포장면을 벗어나지 않는다.
    r.spans.slice(1).forEach((s, i) => expect(s.from).toBeCloseTo(r.spans[i].to, 6))
    const off = Array.from({ length: Math.floor(last / 5) }, (_, i) => pointAt(r, i * 5)).filter(p => !onPaved(port, p))
    expect(off.length * 5).toBeLessThan(0.06 * last + 30)
  })
  test.each(cases)('%s 도착 경로는 앞쪽 출구로 나가 주기장 가운데에서 끝난다', (_name, port, end, stand) => {
    const r = routeIn(port, end, 1100, 1400, stand)!
    expect(alongRunway(end, r.points[0])).toEqual([expect.closeTo(1100, 3), expect.closeTo(0, 3)])
    const exit = pointAt(r, r.spans[0].from)
    expect(alongRunway(end, exit)[0]).toBeGreaterThanOrEqual(1400)
    expect(gap(pointAt(r, r.alongM.at(-1)!), stand.at)).toBeLessThan(1)
    expect(r.holdM).toBeNull()
  })
  test('앞에 출구가 없으면 되돌아 나갈 길을 찾는다', () => {
    const [port] = ports, r = routeIn(port, port.ends[0], 3580, 3600, port.stands[0])!
    expect(alongRunway(port.ends[0], pointAt(r, r.spans[0].from))[0]).toBeLessThan(3580)
  })
  test('경로 위 위치는 가까운 구간에서 찾아 뒤로 튀지 않는다', () => {
    const port = ports[0], r = routeOut(port, port.stands[0], port.ends[0])!
    for (const m of [0, 40, 300, r.holdM!]) expect(Math.abs(project(r, pointAt(r, m), Math.max(0, m - 10)) - m)).toBeLessThan(1)
  })
  test('주기장 안인지는 바퀴 위치마다 정한 네모로 판정한다', () => {
    const s = ports[0].stands[0]
    expect(inStand(s, s.at)).toBe(true)
    expect(inStand(s, [s.at[0] + 30, s.at[1]])).toBe(false)
  })
})
