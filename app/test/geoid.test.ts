import { expect, test } from 'vitest'
import { geoidAt } from '../src/world/geoid'

// 기대값은 EGM2008 2.5분 원본에서 읽은 값이다.
test.each([
  ['김포', 126.79, 37.56, 22.67], ['제네바', 6.11, 46.24, 50.28], ['쿠스코', -71.94, -13.54, 46.32], ['시드니', 151.18, -33.95, 22.05],
  ['몸바사', 39.6, -4.03, -28.45], ['시애틀', -122.31, 47.45, -22.09],
])('%s의 지오이드고는 원본과 0.5m 안에서 같다', (_, lon, lat, n) => {
  expect(Math.abs(geoidAt(lon, lat) - n)).toBeLessThan(0.5)
})

test('상세 격자의 가장자리에서 값이 갑자기 뛰지 않는다', () => {
  let worst = 0
  for (const [lon0, lat0, lon1, lat1] of [[120, 35, 134, 35], [5, 38, 5, 52], [-80, -13, -66, -13], [142, -36, 156, -36], [36, -10, 36, 6], [-127, 47, -118, 47]])
    for (let i = 0; i < 1400; i++) { const at = (t: number) => geoidAt(lon0 + (lon1 - lon0) * t / 1400, lat0 + (lat1 - lat0) * t / 1400); worst = Math.max(worst, Math.abs(at(i + 1) - at(i))) }
  expect(worst).toBeLessThan(1.2) // 약 1km마다
})

test('날짜 변경선과 극에서도 값이 이어진다', () => {
  expect(Math.abs(geoidAt(179.9999, 10) - geoidAt(-179.9999, 10))).toBeLessThan(0.05)
  expect(Math.abs(geoidAt(180, 0) - 21.28)).toBeLessThan(2)
  expect(Number.isFinite(geoidAt(0, 90)) && Number.isFinite(geoidAt(12, -90))).toBe(true)
})
