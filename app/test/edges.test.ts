import { readFile } from 'node:fs/promises'
import { describe, expect, test } from 'vitest'
import { EARTH, openPacks } from '../src/world/packs'
import { decodeTile, POSTS, tileSizeDeg } from '../src/world/SurfaceProvider'
import { earthTiles, idle } from './route.helpers'

const ground = earthTiles(), NEAR = 1e-6
const height = (lon: number, lat: number) => { const s = ground.sample(lon, lat); if ('missing' in s) throw new Error(s.missing); return s.altitudeM }

describe.each(openPacks().map(p => [p.index.id, p.index] as const))('%s의 테두리', (id, index) => {
  const [w, s, e, n] = index.bounds
  test('넘는 순간 닿는 땅의 높이가 뛰지 않는다', async () => {
    ground.request([w - 0.01, s - 0.01, e + 0.01, n + 0.01], 1)
    while (ground.waiting) await idle(5)
    let worst = 0
    for (let lat = s + 0.01; lat < n; lat += 0.02) for (const [x, out] of [[w, -NEAR], [e, NEAR]]) worst = Math.max(worst, Math.abs(height(x + out, lat) - height(x - out, lat)))
    for (let lon = w + 0.01; lon < e; lon += 0.02) for (const [y, out] of [[s, -NEAR], [n, NEAR]]) worst = Math.max(worst, Math.abs(height(lon, y + out) - height(lon, y - out)))
    expect(worst).toBeLessThan(1)
  }, 60_000)
  test('구역 밖에 그리는 땅은 비행 계산이 닿는 땅과 같다', async () => {
    ground.request([w - 2, s - 2, e + 2, n + 2], 1)
    while (ground.waiting) await idle(5)
    let worst = 0
    for (const l of index.levels.filter(l => l.level > EARTH.levels.at(-1)!.level && l.level < 10)) for (const [j, row] of l.rows.entries()) for (const [i, code] of [...row].entries()) {
      if (code !== '1') continue
      const [x, y] = [l.x0 + i, l.y0 + j], d = tileSizeDeg(l.level), b = await readFile(new URL(`../public/world/${id}/height/${l.level}/${x}/${y}.bin`, import.meta.url))
      const tile = await decodeTile('', b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, index, l.scaleM)
      for (let v = 0; v < POSTS - 1; v += 4) for (let u = 0; u < POSTS - 1; u += 4) {
        const lon = x * d - 180 + u / 64 * d, lat = 90 - y * d - v / 64 * d
        if (lon < w || lon > e || lat < s || lat > n) worst = Math.max(worst, Math.abs(tile.heightsM[v * POSTS + u] - height(lon, lat)))
      }
    }
    expect(worst).toBeLessThan(1)
  }, 60_000)
})
