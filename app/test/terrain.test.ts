import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'
import { hasImage, hasTerrain, heightsFor } from '../src/render/terrain'
import { portOf } from '../src/world/airport/port'
import { geoidAt } from '../src/world/geoid'
import { packOf } from '../src/world/packs'
import { decodeTile, tileSizeDeg } from '../src/world/SurfaceProvider'

const PACK = packOf('asia-east')!, REGION = PACK.index
const tileOf = (level: number, lon: number, lat: number) => { const d = tileSizeDeg(level); return [level, Math.floor((lon + 180) / d), Math.floor((90 - lat) / d)] as const }
const read = async (level: number, x: number, y: number) => {
  const b = await readFile(`public/world/asia-east/height/${level}/${x}/${y}.bin`)
  return decodeTile(`${level}/${x}/${y}`, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, REGION, REGION.levels.find(l => l.level === level)!.scaleM)
}
const at = (h: Float32Array, i: number, j: number) => h[j * 65 + i]

test('화면용 지형은 정표고에 그 자리의 지오이드고를 더한 타원체고다', async () => {
  // 한라산 정상 부근
  const [level, x, y] = tileOf(11, 126.53, 33.36), tile = await read(level, x, y), heights = heightsFor(level, x, y, tile)
  const d = tileSizeDeg(level), k = 40 * 65 + 20
  expect(heights[k]).toBeCloseTo(tile.heightsM[k] + geoidAt(-180 + (x + 20 / 64) * d, 90 - (y + 40 / 64) * d), 1)
  expect(Math.max(...tile.heightsM)).toBeGreaterThan(1500)
})

test('바다와 자료가 없는 점은 평균 해면이고 0m 타원체고로 내려앉지 않는다', () => {
  const [level, x, y] = tileOf(10, 126.0, 35.0), heights = heightsFor(level, x, y, null), d = tileSizeDeg(level)
  expect(at(heights, 0, 0)).toBeCloseTo(geoidAt(-180 + x * d, 90 - y * d), 2)
  expect(at(heights, 0, 0)).toBeGreaterThan(15)
})

test('공항 포장면이 덮는 안쪽만 낮춰 겹쳐 보이지 않게 하고 가장자리는 그대로 잇는다', async () => {
  const port = portOf('gimpo')!, { pad } = port.data, [lon, lat] = port.data.reference
  const [level, x, y] = tileOf(13, lon, lat), tile = await read(level, x, y), heights = heightsFor(level, x, y, tile), d = tileSizeDeg(level)
  let inside = 0
  for (let j = 0; j < 65; j++) for (let i = 0; i < 65; i++) {
    const [plon, plat] = [-180 + (x + i / 64) * d, 90 - (y + j / 64) * d], drop = tile.heightsM[j * 65 + i] + geoidAt(plon, plat) - at(heights, i, j)
    const deep = Math.min(plon - pad.west, pad.east - plon, plat - pad.south, pad.north - plat)
    if (deep > 1e-6) { inside++; expect(drop).toBeGreaterThan(2) } else expect(Math.abs(drop)).toBeLessThan(0.01)
  }
  expect(inside).toBeGreaterThan(100)
})

test('자료가 있는 단계와 칸만 요청한다', () => {
  expect(hasTerrain(...swap(tileOf(13, 126.79, 37.56)))).toBe(true)
  expect(hasTerrain(...swap(tileOf(14, 126.79, 37.56)))).toBe(false)
  expect(hasTerrain(...swap(tileOf(10, 140, 37)))).toBe(false)
  expect(hasTerrain(0, 0, 0)).toBe(true)
  expect(hasImage(PACK, ...swap(tileOf(13, 126.79, 37.56)))).toBe(true)
  expect(hasImage(PACK, ...swap(tileOf(9, 140, 37)))).toBe(false)
})
const swap = ([level, x, y]: readonly [number, number, number]) => [x, y, level] as const
