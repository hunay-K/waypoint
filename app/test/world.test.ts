import { expect, test } from 'vitest'
import type { V3 } from '../src/domain/types'
import { frameAt, geodetic, ecef, relocate, WGS84 } from '../src/world/GeoFrame'
import { add, dot, fromAttitude, length, rotate, scale, sub } from '../src/sim/math'

const DEG = Math.PI / 180
const gap = (a: V3, b: V3) => length(sub(a, b))

test('경도, 위도, 타원체고를 ECEF로 바꾸고 되돌린다', () => {
  // 적도와 극은 손으로 계산할 수 있다.
  expect(gap(ecef(0, 0, 0), [WGS84.a, 0, 0])).toBeLessThan(1e-6)
  expect(gap(ecef(0, 90, 0), [0, 0, 6356752.314245])).toBeLessThan(1e-5)
  for (const [lon, lat, h] of [[126.79, 37.56, 34], [126.49, 33.51, 9000], [179.95, -5, 0], [-179.95, 71, 12000], [10, 89.99, 50]]) {
    const back = geodetic(ecef(lon, lat, h))
    expect(back.lonDeg).toBeCloseTo(lon, 9)
    expect(back.latDeg).toBeCloseTo(lat, 9)
    expect(back.heightM).toBeCloseTo(h, 5)
  }
})

test('지역 좌표의 축은 동, 북, 상이다', () => {
  const at = ecef(126.79, 37.56, 34), f = frameAt(at)
  expect(gap(f.toEcef([0, 0, 0]), at)).toBeLessThan(1e-6)
  expect(gap(f.toEcef([0, 0, 100]), ecef(126.79, 37.56, 134))).toBeLessThan(1e-6)
  expect(f.toLocal(ecef(126.7901, 37.56, 34))[0]).toBeGreaterThan(8)
  expect(f.toLocal(ecef(126.79, 37.5601, 34))[1]).toBeGreaterThan(11)
})

test('WORLD-01 기준점을 10km마다 20번 옮겨도 위치와 속력을 보존한다', () => {
  let frame = frameAt(ecef(126.79, 37.56, 2400))
  let body = { posM: [0, 0, 0] as V3, velMps: [-12, -124, 3] as V3, qBodyToLocal: fromAttitude(190 * DEG, 2 * DEG, 5 * DEG) }
  for (let i = 0; i < 20; i++) {
    body = { ...body, posM: add(body.posM, scale(body.velMps, 10_000 / length(body.velMps))) }
    const [where, ahead, speed] = [frame.toEcef(body.posM), frame.direction(rotate(body.qBodyToLocal, [1, 0, 0])), length(body.velMps)]
    const next = frameAt(where)
    body = relocate(body, frame, next)
    frame = next
    expect(gap(frame.toEcef(body.posM), where)).toBeLessThan(0.01)
    expect(Math.abs(length(body.velMps) - speed)).toBeLessThan(0.001)
    expect(gap(frame.direction(rotate(body.qBodyToLocal, [1, 0, 0])), ahead)).toBeLessThan(1e-9)
  }
})

test('축이 정확히 반 바퀴 도는 전환에서도 위치, 속도와 자세를 보존한다', () => {
  const at = ecef(40, 86, 0), north = frameAt(at), back = frameAt(at, scale(north.north, -1))
  expect(dot(back.north, north.north)).toBeCloseTo(-1, 9)
  const body = { posM: [300, -200, 900] as V3, velMps: [10, 120, -2] as V3, qBodyToLocal: fromAttitude(70 * DEG, 4 * DEG, 10 * DEG) }
  const moved = relocate(body, back, north)
  expect(gap(moved.posM, [-300, 200, 900])).toBeLessThan(1e-6)
  expect(gap(moved.velMps, [-10, -120, -2])).toBeLessThan(1e-6)
  for (const axis of [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as V3[]) expect(gap(north.direction(rotate(moved.qBodyToLocal, axis)), back.direction(rotate(body.qBodyToLocal, axis)))).toBeLessThan(1e-9)
})

test('날짜 변경선을 지나도 위치와 방향이 이어진다', () => {
  const west = frameAt(ecef(179.95, 10, 1000)), east = frameAt(ecef(-179.95, 10, 1000))
  expect(west.toLocal(ecef(-179.95, 10, 1000))[0]).toBeCloseTo(10_966, -2)
  const moved = relocate({ posM: [6000, 0, 0], velMps: [120, 0, 0], qBodyToLocal: fromAttitude(90 * DEG, 0, 0) }, west, east)
  expect(moved.posM[0]).toBeCloseTo(6000 - 10_966, -2)
  expect(moved.velMps[0]).toBeGreaterThan(119.99)
})
