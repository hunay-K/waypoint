// 공개 원본(표고, 위성 영상, 지오이드)을 필요한 범위만 읽는다. 내려받은 조각은 node_modules/.cache/waypoint-geo에 둔다.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fromUrl } from 'geotiff'

const CACHE = new URL('../node_modules/.cache/waypoint-geo/', import.meta.url)
mkdirSync(CACHE, { recursive: true })
export const AGENT = { 'user-agent': 'terrain-check/1.0' }
/** 활성 요청 수를 묶어 공개 서버에 몰리지 않게 한다. */
export async function each(items, limit, task) {
  const queue = [...items.entries()], out = []
  await Promise.all(Array.from({ length: limit }, async () => { for (let next; (next = queue.shift());) out[next[0]] = await task(next[1], next[0]) }))
  return out
}
async function retry(task, times = 6) {
  for (let i = 0; ; i++) try { return await task() } catch (e) { if (i >= times) throw e; await new Promise(r => setTimeout(r, 1000 * 2 ** i)) }
}
export async function cached(name, Kind, make) {
  const file = new URL(name.replace(/[^\w.-]/g, '_'), CACHE)
  if (existsSync(file)) { const b = readFileSync(file); return new Kind(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)) }
  const data = await retry(make)
  writeFileSync(file, new Uint8Array(data.buffer, data.byteOffset, data.byteLength))
  return data
}
const tiffs = new Map()
const open = url => { if (!tiffs.has(url)) tiffs.set(url, retry(() => fromUrl(url))); return tiffs.get(url) }
export const mix = (a, b, t) => a + (b - a) * t

// ── Copernicus DEM GLO-30. 값은 EGM2008 정표고(m)다. 목록에 없는 1도 칸은 바다다.
const DEM = 'https://copernicus-dem-30m.s3.amazonaws.com/'
const cellName = (lat, lon) => `Copernicus_DSM_COG_10_${lat < 0 ? 'S' : 'N'}${String(Math.abs(lat)).padStart(2, '0')}_00_${lon < 0 ? 'W' : 'E'}${String(Math.abs(lon)).padStart(3, '0')}_00_DEM`
let demCells
export async function demHas(lat, lon) {
  demCells ??= new Set(new TextDecoder().decode(await cached('dem-tile-list.txt', Uint8Array, async () => new Uint8Array(await (await fetch(DEM + 'tileList.txt', { headers: AGENT })).arrayBuffer()))).split(/\s+/))
  return demCells.has(cellName(lat, lon))
}
/** 한 1도 칸을 [배율별 개관]으로 통째로 읽는다. overview 0은 원본 3600칸이다. */
async function demCell(lat, lon, overview) {
  const width = 3600 >> overview
  if (!(await demHas(lat, lon))) return { width, data: null }
  const data = await cached(`dem-${lat}-${lon}-${overview}.f32`, Float32Array, async () => (await (await (await open(`${DEM}${cellName(lat, lon)}/${cellName(lat, lon)}.tif`)).getImage(overview)).readRasters())[0])
  return { width, data }
}
/** 범위의 정표고를 읽는 함수를 만든다. 바다는 0이다. */
export async function readDem([west, south, east, north], overview) {
  const cells = new Map(), names = []
  for (let lat = Math.floor(south - 0.01); lat <= Math.floor(north + 0.01); lat++) for (let lon = Math.floor(west - 0.01); lon <= Math.floor(east + 0.01); lon++) names.push([lat, lon])
  await each(names, 5, async ([lat, lon]) => cells.set(`${lat},${lon}`, await demCell(lat, lon, overview)))
  const pixel = (x, y) => { // 전 지구 화소 번호. x는 동쪽, y는 북쪽으로 커진다.
    const n = 3600 >> overview, lon = Math.floor(x / n), lat = Math.floor(y / n), cell = cells.get(`${lat},${lon}`)
    if (!cell) throw new Error(`읽지 않은 표고 칸 ${lat},${lon}`)
    return cell.data ? cell.data[(n - 1 - (y - lat * n)) * n + x - lon * n] : 0
  }
  const n = 3600 >> overview
  // 원본은 화소 중심이 경위도 격자선(서쪽 끝, 북쪽 끝)에 놓인다. 개관은 화소를 묶어 평균한 값이라 그만큼 중심이 옮겨진다.
  const shift = (2 ** overview - 1) / 2 / 2 ** overview
  return (lon, lat) => {
    const x = lon * n - shift, y = lat * n + shift - 1
    const [i, j] = [Math.floor(x), Math.floor(y)]
    return mix(mix(pixel(i, j), pixel(i + 1, j), x - i), mix(pixel(i, j + 1), pixel(i + 1, j + 1), x - i), y - j)
  }
}

// ── 지오이드고 N. h(타원체고) = H(정표고) + N
export async function readGeoid([west, south, east, north], stepDeg) {
  const w = Math.round((east - west) / stepDeg) + 1, h = Math.round((north - south) / stepDeg) + 1
  const [x0, y0] = [Math.round((west + 180) * 24), Math.round((90 - north) * 24)], k = Math.round(stepDeg * 24)
  const all = await cached('geoid-earth.f32', Float32Array, async () => (await (await (await open('https://cdn.proj.org/us_nga_egm08_25.tif')).getImage()).readRasters())[0])
  const full = (w - 1) * k + 1, grid = Float32Array.from({ length: full * ((h - 1) * k + 1) }, (_, i) => all[(y0 + Math.floor(i / full)) * 8640 + (x0 + i % full) % 8640])
  const values = Array.from({ length: h }, (_, j) => Array.from({ length: w }, (_, i) => +grid[j * k * full + i * k].toFixed(3)))
  // 성긴 격자를 이은 값이 원래 격자와 얼마나 다른지 확인한다.
  let worst = 0
  for (let j = 0; j < (h - 1) * k; j++) for (let i = 0; i < (w - 1) * k; i++) {
    const [a, b] = [Math.floor(i / k), Math.floor(j / k)], [s, t] = [i / k - a, j / k - b]
    worst = Math.max(worst, Math.abs(grid[j * full + i] - mix(mix(values[b][a], values[b][a + 1], s), mix(values[b + 1][a], values[b + 1][a + 1], s), t)))
  }
  return { west, north, stepDeg, valuesM: values, maxInterpolationErrorM: +worst.toFixed(3) }
}

// ── Sentinel-2 L2A 자연색(TCI). UTM 좌표의 10m 화소다.
const K0 = 0.9996, A = 6378137, F = 1 / 298.257223563, NN = F / (2 - F)
const R = A / (1 + NN) * (1 + NN ** 2 / 4 + NN ** 4 / 64)
const ALPHA = [NN / 2 - 2 / 3 * NN ** 2 + 5 / 16 * NN ** 3, 13 / 48 * NN ** 2 - 3 / 5 * NN ** 3, 61 / 240 * NN ** 3]
export function utm(lonDeg, latDeg, zone, south = false) {
  const [phi, lam] = [latDeg * Math.PI / 180, (lonDeg - (zone * 6 - 183)) * Math.PI / 180]
  const c = 2 * Math.sqrt(NN) / (1 + NN)
  const t = Math.sinh(Math.atanh(Math.sin(phi)) - c * Math.atanh(c * Math.sin(phi)))
  const [xi, eta] = [Math.atan2(t, Math.cos(lam)), Math.atanh(Math.sin(lam) / Math.sqrt(1 + t * t))]
  const sum = (f, g) => ALPHA.reduce((s, a, i) => s + a * f(2 * (i + 1) * xi) * g(2 * (i + 1) * eta), 0)
  return [500000 + K0 * R * (eta + sum(Math.cos, Math.sinh)), K0 * R * (xi + sum(Math.sin, Math.cosh)) + (south ? 1e7 : 0)]
}
/** 구역을 덮는 장면 목록. 같은 날 한 번에 찍힌 구역은 days의 시작과 끝을 같게 준다. 격자 칸마다 구름과 빈 곳이 가장 적은 장면을 고른다. */
export async function sceneList({ name, bbox, days: [first, last], cloud }) {
  const text = new TextDecoder().decode(await cached(`scenes-${name}.json`, Uint8Array, async () => {
    const features = []
    let body = { collections: ['sentinel-2-l2a'], bbox, datetime: `${first}T00:00:00Z/${last}T23:59:59Z`, limit: 200, ...(cloud ? { query: { 'eo:cloud_cover': { lt: cloud } } } : {}) }
    while (body) {
      const page = await (await fetch('https://earth-search.aws.element84.com/v1/search', { method: 'POST', headers: { 'content-type': 'application/json', ...AGENT }, body: JSON.stringify(body) })).json()
      if (!page.features) throw new Error('장면 목록을 받지 못했다.')
      features.push(...page.features.map(f => ({ id: f.id, bbox: f.bbox, properties: { cloud: f.properties['eo:cloud_cover'], empty: f.properties['s2:nodata_pixel_percentage'] }, assets: { visual: { href: f.assets.visual.href } } })))
      body = page.links?.find(l => l.rel === 'next')?.body ?? null
    }
    return new TextEncoder().encode(JSON.stringify({ features }))
  }))
  const all = JSON.parse(text).features.map(f => { const grid = f.id.split('_')[1]; return { id: f.id, grid, zone: parseInt(grid), south: grid.at(-3) < 'N', url: f.assets.visual.href, box: f.bbox, cloud: f.properties.cloud, empty: f.properties.empty } })
  if (!cloud) return all
  const byGrid = Map.groupBy(all, s => s.grid)
  return [...byGrid.values()].flatMap(list => {
    list.sort((a, b) => a.cloud + a.empty * 0.3 - b.cloud - b.empty * 0.3)
    // 가장 좋은 장면에도 빈 곳이 있으면 다른 날의 장면으로 메운다.
    return list.slice(0, list[0].empty > 4 ? 3 : 1)
  })
}
/** 여러 장면을 이어 한 점의 색을 읽는 함수를 만든다. overview 1은 20m, 2는 40m다. */
export async function readImagery(scenes, [west, south, east, north], overview) {
  const size = 10 * 2 ** overview
  const parts = (await each(scenes, 4, async scene => {
    // 원본을 열기 전에 겹치는 격자 칸만 남긴다. 한 칸은 110km다.
    if (scene.box && (scene.box[0] > east || scene.box[2] < west || scene.box[1] > north || scene.box[3] < south)) return null
    const image = await (await open(scene.url)).getImage(0), full = await (await open(scene.url)).getImage(overview)
    const [ox, oy] = image.getOrigin(), W = full.getWidth(), H = full.getHeight()
    const corners = []
    for (let i = 0; i <= 8; i++) for (const p of [[mix(west, east, i / 8), south], [mix(west, east, i / 8), north], [west, mix(south, north, i / 8)], [east, mix(south, north, i / 8)]]) corners.push(utm(p[0], p[1], scene.zone, scene.south))
    const at = (v, o, s) => (v - o) / s
    const [xs, ys] = [corners.map(c => at(c[0], ox, size)), corners.map(c => at(c[1], oy, -size))]
    const win = [Math.max(0, Math.floor(Math.min(...xs)) - 2), Math.max(0, Math.floor(Math.min(...ys)) - 2), Math.min(W, Math.ceil(Math.max(...xs)) + 2), Math.min(H, Math.ceil(Math.max(...ys)) + 2)]
    if (win[2] - win[0] < 4 || win[3] - win[1] < 4) return null
    const w = win[2] - win[0], h = win[3] - win[1], STRIP = 512
    const data = await cached(`tci-${scene.id}-${overview}-${win.join('-')}.u8`, Uint8Array, async () => {
      // 띠로 나눠 받아, 끊기면 받은 띠 다음부터 이어받는다.
      const all = new Uint8Array(w * h * 3)
      for (let y = win[1]; y < win[3]; y += STRIP) {
        const strip = [win[0], y, win[2], Math.min(win[3], y + STRIP)]
        all.set(await cached(`tci-${scene.id}-${overview}-${strip.join('-')}.u8`, Uint8Array, async () => new Uint8Array(await full.readRasters({ window: strip, interleave: true }))), (y - win[1]) * w * 3)
      }
      return all
    })
    return { zone: scene.zone, south: scene.south, ox, oy, win, w, h, data }
  })).filter(Boolean)
  /** 경위도 범위를 w×h 화소의 RGBA로 그린다. 겹치는 장면은 가장자리에서 먼 쪽을 쓰고, 자료가 없는 화소는 투명하다. */
  return ([west, south, east, north], w, h) => {
    const out = Buffer.alloc(w * h * 4), depth = new Float32Array(w * h).fill(1), G = 24
    for (const p of parts) {
      // 좌표 변환은 성긴 격자에서만 하고 사이는 잇는다. 한 칸이 화소보다 충분히 작아 차이가 없다.
      const xy = Array.from({ length: (G + 1) ** 2 }, (_, k) => { const [e, n] = utm(mix(west, east, (k % (G + 1)) / G), mix(north, south, Math.floor(k / (G + 1)) / G), p.zone, p.south); return [(e - p.ox) / size - 0.5 - p.win[0], (p.oy - n) / size - 0.5 - p.win[1]] })
      const xs = xy.map(v => v[0]), ys = xy.map(v => v[1])
      if (Math.max(...xs) < 0 || Math.min(...xs) > p.w || Math.max(...ys) < 0 || Math.min(...ys) > p.h) continue
      const d = p.data, row = p.w * 3
      for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
        const [gx, gy] = [(px + 0.5) / w * G, (py + 0.5) / h * G], [a, b] = [Math.floor(gx), Math.floor(gy)], [s, t] = [gx - a, gy - b], k = b * (G + 1) + a
        const x = mix(mix(xs[k], xs[k + 1], s), mix(xs[k + G + 1], xs[k + G + 2], s), t), y = mix(mix(ys[k], ys[k + 1], s), mix(ys[k + G + 1], ys[k + G + 2], s), t)
        const [i, j] = [Math.floor(x), Math.floor(y)], at = py * w + px
        if (i < 0 || j < 0 || i + 1 >= p.w || j + 1 >= p.h) continue
        const deep = Math.min(x, y, p.w - x, p.h - y)
        if (deep <= depth[at]) continue
        const o = j * row + i * 3
        // 장면의 관측 범위 밖은 0으로 채워져 있다.
        if (!(d[o] + d[o + 1] + d[o + 2]) || !(d[o + row + 3] + d[o + row + 4] + d[o + row + 5])) continue
        depth[at] = deep
        for (let c = 0; c < 3; c++) out[at * 4 + c] = mix(mix(d[o + c], d[o + 3 + c], x - i), mix(d[o + row + c], d[o + row + 3 + c], x - i), y - j)
        out[at * 4 + 3] = 255
      }
    }
    return out
  }
}

/** 원본은 어두운 편이라 중간 밝기를 올린다. 바닥 모델과 지형 영상에 같은 보정을 쓴다. */
const CURVE = Uint8Array.from({ length: 256 }, (_, v) => Math.round(Math.min(1, (v / 255) ** 0.82 * 1.04) * 255))
export function tone(rgba) { for (let i = 0; i < rgba.length; i++) if (i % 4 !== 3) rgba[i] = CURVE[rgba[i]]; return rgba }
