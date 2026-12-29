// 상세 구역의 실제 지형, 위성 영상, 공항 자료를 만든다. 내려받은 원본은 node_modules/.cache/waypoint-geo에 남겨 다시 쓴다.
// 구역의 테두리를 지구 전체의 지형에 이으므로 높이는 npm run globe를 먼저 실행한 뒤에 만든다.
// 실행: npm run world -- <구역> [airports|heights|imagery]   단계가 없으면 모두 만든다. npm run world -- geoid는 지오이드 격자만 만든다.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import sharp from 'sharp'
import { ROUTES } from '../src/world/routes.ts'
import { createSurfaceProvider } from '../src/world/SurfaceProvider.ts'
import { each, mix, readDem as realDem, readGeoid, readImagery as realImagery, sceneList, tone } from './geo.mjs'
import { island, isRelief, reliefAirport } from './relief.mjs'

// geotiff가 한 창을 여러 요청으로 나눠 받다가 끊기면 나머지 요청의 오류가 따로 올라온다. 읽기는 geo.mjs가 다시 시도한다.
process.on('unhandledRejection', e => console.warn('다시 받는 중:', e.cause?.code ?? e.message))

const GIMPO = [126.45, 37.3, 127.15, 37.8], JEJU = [126.1, 33.1, 127, 33.65], KOREA_NEAR = [[126.7, 37.47, 126.9, 37.65], [126.39, 33.44, 126.6, 33.57]]
const korea = [125.9, 32.9, 127.6, 38], koreaCorridor = (lon, lat) => lat > 33 && lat < 37.8 && Math.abs(lon - (126.49 + (lat - 33.51) / 4.05 * 0.27)) < 0.21
/**
 * bounds는 비행할 수 있는 범위 [서, 남, 동, 북]이다. 이 안은 빈칸 없이 지형이 있다. days는 영상을 고르는 기간이다.
 * unitM은 높이를 적는 단위 [지형, 공항 바닥]이다. 16비트에 담으므로 가장 높은 산에 맞춘다.
 */
const REGIONS = {
  'asia-east': {
    bounds: korea, days: ['2025-04-26', '2025-04-26'], sceneName: '2025-04-26', sceneBox: [124.5, 32.5, 128.6, 38.6],
    near: KOREA_NEAR, detail: [GIMPO, JEJU], wide: [[124.3, 32.1, 129.7, 38.9], [124.6, 32.2, 129.2, 38.8], [125.2, 32.3, 128.3, 38.6]],
    image: { 11: b => overlaps([125.98, 33, 127.32, 37.9], b), 12: b => koreaCorridor((b[0] + b[2]) / 2, (b[1] + b[3]) / 2) || overlaps(GIMPO, b) || overlaps(JEJU, b) },
  },
  europe: { bounds: [4.9, 43.1, 8.1, 46.75], unitM: [0.15, 0.05], days: ['2025-06-15', '2025-09-30'] },
  'america-north': { bounds: [-124.2, 46.9, -121.3, 49.75], unitM: [0.15, 0.05], days: ['2025-06-15', '2025-09-20'] },
  // 쿠스코는 동쪽 골짜기로 들어온다. 접근하는 골짜기까지 촘촘한 높이를 쓴다.
  'america-south': { bounds: [-77.9, -14.9, -71, -11.5], unitM: [0.2, 0.15], days: ['2025-01-01', '2025-12-20'], detail: { cusco: [-72.15, -13.75, -71.45, -13.35] } },
  oceania: { bounds: [144.1, -38.3, 151.9, -33.4], days: ['2025-01-01', '2025-12-20'] },
  africa: { bounds: [36.3, -4.7, 40.2, -0.9], unitM: [0.2, 0.1], days: ['2025-01-01', '2025-12-20'] },
}
const size = level => 180 / 2 ** level
const overlaps = (box, [w, s, e, n]) => e > box[0] && w < box[2] && n > box[1] && s < box[3]
const grow = ([w, s, e, n], x, y = x) => [w - x, s - y, e + x, n + y]
const tileBounds = (level, x, y) => { const d = size(level); return [x * d - 180, 90 - (y + 1) * d, (x + 1) * d - 180, 90 - y * d] }
function tilesOf(level, boxes) {
  const d = size(level), found = new Map()
  for (const [w, s, e, n] of boxes) for (let y = Math.floor((90 - n) / d); y <= Math.floor((90 - s) / d - 1e-9); y++) for (let x = Math.floor((w + 180) / d); x <= Math.floor((e + 180) / d - 1e-9); x++) found.set(`${x}/${y}`, [x, y])
  return [...found.values()]
}
/** 테두리 안쪽의 이 폭에서 상세 지형이 지구 전체의 성긴 지형으로 바뀐다. */
const EDGE_DEG = 0.25
/**
 * 구역 밖의 비행 계산은 지구 전체의 지형을 쓴다. 테두리에서 땅이 뛰지 않고 밖에 그린 땅이 닿는 땅과 같도록,
 * 테두리 안쪽에서 두 높이를 잇고 밖은 성긴 지형으로 채운다.
 */
async function edgeOf(box) {
  const world = new URL('../public/world/earth/height/', import.meta.url), far = createSurfaceProvider(JSON.parse(readFileSync(new URL('../src/world/earth.json', import.meta.url), 'utf8')), {
    load: async id => { const b = await readFile(new URL(`${id}.bin`, world)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) },
  })
  far.request(grow(box, 3), 1)
  while (far.waiting) { if (far.failures) throw new Error('지구 전체의 높이가 없다. npm run globe를 먼저 실행한다.'); await new Promise(r => setTimeout(r, 5)) }
  return (lon, lat, h) => {
    const t = Math.min(lon - box[0], box[2] - lon, lat - box[1], box[3] - lat) / EDGE_DEG
    return t >= 1 ? h : t <= 0 ? far.sample(lon, lat).altitudeM : mix(far.sample(lon, lat).altitudeM, h, t * t * (3 - 2 * t))
  }
}
/** 단계마다 있는 타일을 줄 문자열로 적는다. 1은 파일, s는 전부 바다, 0은 없음이다. */
function index(level, tiles) {
  const xs = tiles.map(t => t.x), ys = tiles.map(t => t.y), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0 + 1, h = Math.max(...ys) - y0 + 1
  const rows = Array.from({ length: h }, () => Array(w).fill('0'))
  for (const t of tiles) rows[t.y - y0][t.x - x0] = t.sea ? 's' : '1'
  return { level, x0, y0, rows: rows.map(r => r.join('')) }
}
const json = (path, value) => writeFileSync(new URL(path, import.meta.url), JSON.stringify(value).replace(/("rows":\[|"valuesM":\[|\],)/g, '$1\n') + '\n')
const lap = (() => { let t = Date.now(); return text => { console.log(`${text}  (${((Date.now() - t) / 1000).toFixed(0)}초)`); t = Date.now() } })()

const [id, ...stages] = process.argv.slice(2)
if (id === 'geoid') {
  // 지구 전체는 성기게, 상세 구역 둘레는 촘촘하게 둔다. 앞에 있는 격자를 먼저 쓴다.
  const boxes = { 'asia-east': [124, 32, 130, 39] }
  for (const [name, { bounds: b }] of Object.entries(REGIONS)) boxes[name] ??= [Math.floor(b[0] - 1), Math.floor(b[1] - 1), Math.ceil(b[2] + 1), Math.ceil(b[3] + 1)]
  const grids = []
  for (const box of Object.values(boxes)) grids.push(await readGeoid(box, 0.125))
  grids.push(await readGeoid([-180, -90, 180, 90], 4))
  json('../src/world/geoid.json', { source: 'NGA EGM2008 2.5분 격자 (공개 도메인), https://cdn.proj.org/us_nga_egm08_25.tif', grids: grids.map(g => ({ ...g, valuesM: g.valuesM.map(r => r.map(v => g.stepDeg < 1 ? v : +v.toFixed(1))) })) })
  lap(`geoid.json  격자마다 최대 오차 ${grids.map(g => g.maxInterpolationErrorM).join(', ')}m`)
  process.exit()
}
const made = isRelief(id) ? island(id) : null
const region = made ? { bounds: made.bounds } : REGIONS[id]
if (!region) throw new Error(`구역을 적는다: ${Object.keys(REGIONS).join(', ')}, relief-ua, relief-sd, relief-gaza`)
const readDem = made ? async () => made.heightAt : realDem, readImagery = made ? async () => made.paint : realImagery
const wanted = name => !stages.length || stages.includes(name)
const OUT = new URL(`../public/world/${id}/`, import.meta.url)
const write = (path, data) => { const url = new URL(path, OUT); mkdirSync(new URL('./', url), { recursive: true }); writeFileSync(url, data) }
const { bounds, unitM: [TERRAIN_M, PAD_M] = [0.1, 0.05] } = region
const { AIRPORTS, buildModel, cellDeg, PAD_LEVEL, planAirport, shapePad, writeAirport } = await import('./airports.mjs')
const plans = AIRPORTS.filter(a => a.region === id).map(a => planAirport(a, ...made ? [reliefAirport(a)] : []))
const padBox = p => [p.pad.west, p.pad.south, p.pad.east, p.pad.north]
const near = region.near ?? plans.map(p => grow(padBox(p), 0.04))
const detail = Array.isArray(region.detail) ? region.detail : plans.map(p => region.detail?.[p.config.id] ?? grow(padBox(p), 0.25, 0.2))
const wide = region.wide ?? [grow(bounds, 1), grow(bounds, 0.6), grow(bounds, 0.3)]
const scenes = () => made ? [] : sceneList({ name: region.sceneName ?? id, bbox: region.sceneBox ?? grow(bounds, 0.05), days: region.days, ...(region.sceneName ? {} : { cloud: 12 }) })

/** 두 공항을 잇는 길에서 떨어진 거리(km) */
const track = [plans[0].reference, ...ROUTES[id].via.map(v => v[1]), plans[1].reference]
const fromTrackKm = (lon, lat) => {
  const k = Math.cos(lat * Math.PI / 180), p = q => [(q[0] - lon) * k * 111.32, (q[1] - lat) * 111]
  return Math.min(...track.slice(1).map((q, i) => { const [a, b] = [p(track[i]), p(q)], d = [b[0] - a[0], b[1] - a[1]], t = Math.min(1, Math.max(0, -(a[0] * d[0] + a[1] * d[1]) / (d[0] ** 2 + d[1] ** 2))); return Math.hypot(a[0] + d[0] * t, a[1] + d[1] * t) }))
}
const within = km => b => fromTrackKm((b[0] + b[2]) / 2, (b[1] + b[3]) / 2) < km + (b[3] - b[1]) * 60

if (wanted('airports') || wanted('heights')) for (const plan of plans) shapePad(plan, await readDem(padBox(plan), 0), PAD_M)
if (wanted('airports')) {
  const list = await scenes()
  for (const plan of plans) await writeAirport(plan, await buildModel(plan, await readImagery(list, padBox(plan), 0)))
  lap(`${id} 공항 자료와 바닥 모델`)
}

if (wanted('heights')) {
  rmSync(new URL('height/', OUT), { recursive: true, force: true })
  // 상자에 걸친 타일은 상자 밖까지 이어지므로 그만큼 넓게 읽는다.
  const coarse = await readDem(wide[0], 3), fine = await Promise.all(detail.map(b => readDem(grow(b, size(11)), 1))), native = await Promise.all(near.map(b => readDem(grow(b, size(13)), 0)))
  const choose = (boxes, readers, lon, lat) => readers[boxes.findIndex(b => lon >= b[0] - 0.1 && lon <= b[2] + 0.1 && lat >= b[1] - 0.1 && lat <= b[3] + 0.1)]
  const eased = await edgeOf(bounds)
  lap(`${id} 표고 원본 읽기`)
  const levels = [], peaks = new Map()
  let bytes = 0
  for (const [level, boxes] of [...region.wide ? [[6, [wide[0]]]] : [], [7, [wide[0]]], [8, [wide[1]]], [9, [wide[2]]], [10, [bounds]], [11, detail], [12, detail], [13, near]]) {
    const cell = cellDeg(level), scale = level === PAD_LEVEL ? PAD_M : TERRAIN_M, made = []
    for (const [x, y] of tilesOf(level, boxes)) {
      const heights = new Int16Array(65 * 65), kinds = new Uint8Array(65 * 65)
      let peak = -Infinity
      for (let j = 0; j < 65; j++) for (let i = 0; i < 65; i++) {
        const [X, Y] = [x * 64 + i, y * 64 + j], lon = X * cell - 180, lat = 90 - Y * cell
        const pad = level === PAD_LEVEL && plans.find(({ pad: p }) => X >= p.x0 && X < p.x0 + p.w && Y >= p.y0 && Y < p.y0 + p.h)?.pad
        const h = pad ? pad.heights[(Y - pad.y0) * pad.w + X - pad.x0]
          : eased(lon, lat, level <= 10 ? coarse(Math.min(wide[0][2] - 0.01, Math.max(wide[0][0] + 0.01, lon)), Math.min(wide[0][3] - 0.01, Math.max(wide[0][1] + 0.01, lat)))
          : level === PAD_LEVEL ? choose(near, native, lon, lat)(lon, lat) : choose(detail, fine, lon, lat)(lon, lat))
        heights[j * 65 + i] = Math.round(h / scale)
        // 표고 원본은 바다를 정확히 0m로 채운다.
        kinds[j * 65 + i] = Number(h === 0)
        peak = Math.max(peak, h)
      }
      if (level >= 10) { const k = `${x >> (level - 10)}/${y >> (level - 10)}`; peaks.set(k, Math.max(peaks.get(k) ?? 0, peak)) }
      if (peak / scale > 32767) throw new Error(`${id} ${level}/${x}/${y}의 ${peak.toFixed(0)}m는 ${scale}m 단위로 적을 수 없다.`)
      const sea = kinds.every(k => k === 1)
      made.push({ x, y, sea })
      if (sea) continue
      const file = gzipSync(Buffer.concat([Buffer.from(heights.buffer), Buffer.from(kinds.buffer)]), { level: 9 })
      bytes += file.length
      write(`height/${level}/${x}/${y}.bin`, file)
    }
    levels.push({ ...index(level, made), scaleM: scale })
  }
  const ten = levels.find(l => l.level === 10)
  json(`../src/world/${id}.json`, {
    id, version: '1', datum: 'EGM2008', bounds,
    source: made ? '절차 생성한 가상의 섬 (tools/relief.mjs)' : 'Copernicus DEM GLO-30. produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved',
    levels, peaksM: ten.rows.map((r, j) => [...r].map((_, i) => Math.ceil(peaks.get(`${ten.x0 + i}/${ten.y0 + j}`) ?? 0))),
  })
  lap(`${id} 높이 타일 ${levels.reduce((s, l) => s + l.rows.join('').replace(/[^1]/g, '').length, 0)}개, ${(bytes / 1e6).toFixed(1)} MB`)
}

if (wanted('imagery')) {
  rmSync(new URL('image/', OUT), { recursive: true, force: true })
  const sea = await readDem(grow(bounds, 0.4), 3), list = await scenes()
  const land = b => { for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) if (sea(b[0] + (b[2] - b[0]) * i / 8, b[1] + (b[3] - b[1]) * j / 8) !== 0) return true; return false }
  const image = region.image ?? { 10: within(40), 11: b => within(12)(b) || detail.some(d => overlaps(d, b)), 12: b => within(2.5)(b) || plans.some(p => overlaps(grow(padBox(p), 0.12, 0.1), b)) }
  const levels = []
  let bytes = 0
  for (const [level, overview] of [[7, 4], [8, 4], [9, 4], [10, 3], [11, 2], [12, 1], [13, 0]]) {
    const all = tilesOf(level, level === 13 ? near : [bounds]).map(([x, y]) => ({ x, y, b: tileBounds(level, x, y) })).filter(t => (level < 11 || land(t.b)) && (image[level]?.(t.b) ?? true))
    // 원본을 한꺼번에 펴지 않도록 묶음마다 읽는다.
    const span = level < 11 ? 2 : 0.7, made = []
    for (const tiles of Map.groupBy(all, t => `${Math.floor(t.b[0] / span)}/${Math.floor(t.b[1] / span)}`).values()) {
      const box = [Math.min(...tiles.map(t => t.b[0])), Math.min(...tiles.map(t => t.b[1])), Math.max(...tiles.map(t => t.b[2])), Math.max(...tiles.map(t => t.b[3]))]
      const draw = await readImagery(list, box, overview)
      await each(tiles, 8, async ({ x, y, b }) => {
        const pixels = tone(draw(b, 256, 256))
        if (pixels.every((v, i) => i % 4 !== 3 || v === 0)) return
        const full = pixels.every((v, i) => i % 4 !== 3 || v === 255), picture = sharp(pixels, { raw: { width: 256, height: 256, channels: 4 } })
        const file = await (full ? picture.removeAlpha() : picture).webp({ quality: level >= 12 ? 70 : 74 }).toBuffer()
        bytes += file.length
        made.push({ x, y })
        write(`image/${level}/${x}/${y}.webp`, file)
      })
    }
    levels.push(index(level, made))
    lap(`${id} 영상 ${level}단계 ${made.length}개, 누적 ${(bytes / 1e6).toFixed(1)} MB`)
  }
  json(`../src/world/${id}-imagery.json`, { ...made ? { date: '가상', credit: '절차 생성한 가상의 섬' } : { date: region.sceneName ?? `${region.days[0]}~${region.days[1]}`, credit: 'Contains modified Copernicus Sentinel data 2025' }, levels })
}
