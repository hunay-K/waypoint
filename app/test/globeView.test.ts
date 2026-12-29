import { describe, expect, test } from 'vitest'
import { fit, groups, line, project, turn, unproject, type GlobeView } from '../src/ui/globeView'
import { REGIONS } from '../src/world/regions'

const airports = REGIONS.flatMap(r => r.airports)
const from: GlobeView = { lonDeg: 176, latDeg: -17, zoom: 3 }

describe('WORLD-02 날짜 변경선을 지나는 지도', () => {
  test('카메라가 지구를 반대쪽으로 돌지 않고 짧은 쪽으로 간다', () => {
    const lons = Array.from({ length: 21 }, (_, i) => turn(from, { ...from, lonDeg: -176 }, i / 20).lonDeg)
    const steps = lons.slice(1).map((v, i) => ((v - lons[i] + 540) % 360 + 360) % 360 - 180)
    expect(steps.every(s => s > 0 && s < 1)).toBe(true)
    expect(steps.reduce((a, b) => a + b)).toBeCloseTo(8)
    expect(lons.every(l => l >= -180 && l < 180)).toBe(true)
  })
  test('경도 180도와 -180도의 점은 화면의 같은 자리이고, 표식은 공항마다 하나다', () => {
    const [a, b] = [180, -180].map(lon => project(from, [lon, -17]))
    expect(a.x).toBeCloseTo(b.x, 9)
    expect(a.visible && b.visible).toBe(true)
    for (const zoom of [1, 8]) {
      const ids = groups(REGIONS, zoom).flatMap(g => g.airports.map(x => x.id))
      expect(ids.toSorted()).toEqual(airports.map(x => x.id).toSorted())
    }
  })
  test('변경선을 넘는 항로도 짧은 쪽으로 이어진다', () => {
    const points = line([179, 60], [-179, 60])
    expect(points.every(([lon]) => Math.abs(lon) >= 179 - 1e-6)).toBe(true)
  })
})

test('화면에서 고른 점은 그 자리의 경위도로 되돌아오고, 지구 밖이면 없다', () => {
  for (const at of [[170, -30], [-175, 10], [179.9, -17]] as [number, number][]) {
    const p = project(from, at), back = unproject(from, p.x, p.y)!
    expect(back[0]).toBeCloseTo(at[0], 6)
    expect(back[1]).toBeCloseTo(at[1], 6)
  }
  expect(unproject({ ...from, zoom: 1 }, 0.95, 0.95)).toBeNull()
  expect(project(from, [-4, 17]).visible).toBe(false)
})

test('멀리서는 나라마다 공항 수를 묶고, 확대하면 공항을 하나씩 보여 준다', () => {
  const far = groups(REGIONS, 1)
  expect(far.find(g => g.name === '대한민국')!.airports).toHaveLength(2)
  expect(far.find(g => g.name === '스위스')!.airports).toHaveLength(1)
  expect(far.filter(g => g.name === '가상 거점')).toHaveLength(3)
  expect(groups(REGIONS, 6)).toHaveLength(18)
})

test('두 공항이 함께 보이도록 가운데와 크기를 맞춘다', () => {
  for (const r of REGIONS) {
    const [a, b] = r.airports.map(x => x.at), view = fit([a, b])
    for (const at of [a, b]) { const p = project(view, at); expect(p.visible && Math.hypot(p.x, p.y) < 0.8, r.name).toBe(true) }
  }
})
