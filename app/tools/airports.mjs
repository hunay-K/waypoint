// 공항 하나의 유도로 그래프, 평평하게 다듬은 바닥 높이, 바닥 모델을 만든다. make-world.mjs가 부른다.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import earcut from 'earcut'
import sharp from 'sharp'
import { findPath } from '../src/world/airport/graph.ts'
import { ecef, frameAt, geodetic } from '../src/world/GeoFrame.ts'
import { geoidAt } from '../src/world/geoid.ts'
import { tone } from './geo.mjs'
import { createModel, faces, fromLocal, mix, quad, rgb, unit } from './glb.mjs'

const FT = 0.3048
/** 바닥을 정하는 격자. 접촉 판정이 쓰는 13단계 지형 타일의 격자와 같다. */
export const PAD_LEVEL = 13
export const cellDeg = level => 180 / 2 ** level / 64
const CELL = cellDeg(PAD_LEVEL)
const NOTE = '바닥 색은 Sentinel-2 영상(Contains modified Copernicus Sentinel data 2025), 포장과 건물 윤곽은 OpenStreetMap(ODbL)에서 만들었다. 건물 높이와 노면 표시는 추정한 모양이다.'

// 주기장은 바로 앞이 열려 있어 스스로 드나들 수 있는 자리만 골랐다. 적지 않은 공항은 길이 양 끝까지 이어지는 자리에서 고른다(pickStands).
export const AIRPORTS = [
  { id: 'gimpo', region: 'asia-east', name: '김포', icao: 'RKSS', main: '14L/32R', timezone: 'Asia/Seoul', stands: ['128', '129', '130', '122', '19', '20', '21', '24', '25'] },
  { id: 'jeju', region: 'asia-east', name: '제주', icao: 'RKPC', main: '07/25', timezone: 'Asia/Seoul', stands: [[2269, 480], [2333, 448], [2388, 468], [2448, 496], [2512, 503], [2124, 484], [2197, 483], [2025, 454]] },
  { id: 'geneva', region: 'europe', name: '제네바', icao: 'LSGG', main: '04/22', timezone: 'Europe/Zurich' },
  { id: 'nice', region: 'europe', name: '니스', icao: 'LFMN', main: '04L/22R', timezone: 'Europe/Paris' },
  { id: 'seattle', region: 'america-north', name: '시애틀', icao: 'KSEA', main: '16L/34R', timezone: 'America/Los_Angeles' },
  { id: 'vancouver', region: 'america-north', name: '밴쿠버', icao: 'CYVR', main: '08R/26L', timezone: 'America/Vancouver' },
  { id: 'lima', region: 'america-south', name: '리마', icao: 'SPJC', main: '16R/34L', timezone: 'America/Lima' },
  { id: 'cusco', region: 'america-south', name: '쿠스코', icao: 'SPZO', main: '10/28', timezone: 'America/Lima', entryM: [420, 1760] },
  { id: 'sydney', region: 'oceania', name: '시드니', icao: 'YSSY', main: '16R/34L', timezone: 'Australia/Sydney' },
  { id: 'melbourne', region: 'oceania', name: '멜버른', icao: 'YMML', main: '16/34', timezone: 'Australia/Melbourne' },
  { id: 'nairobi', region: 'africa', name: '나이로비', icao: 'HKJK', main: '06/24', timezone: 'Africa/Nairobi', entryM: [420, 1150] },
  { id: 'mombasa', region: 'africa', name: '몸바사', icao: 'HKMO', main: '03/21', timezone: 'Africa/Nairobi' },
  // 구호 거점은 가상의 섬에 있다. 배치는 relief.mjs가 만든다.
  { id: 'relief-ua-west', region: 'relief-ua', name: '우크라이나 서부', icao: '', main: '08/26', timezone: 'UTC', at: [-18.4, 46.2] },
  { id: 'relief-ua-medical', region: 'relief-ua', name: '지역 의료 거점', icao: '', main: '12/30', timezone: 'UTC', at: [-17.6, 45.8] },
  { id: 'relief-sd-east', region: 'relief-sd', name: '수단 동부', icao: '', main: '02/20', timezone: 'UTC', at: [-7.4, -2.3] },
  { id: 'relief-sd-hub', region: 'relief-sd', name: '지역 구호 거점', icao: '', main: '09/27', timezone: 'UTC', at: [-6.6, -1.9] },
  { id: 'relief-gaza-sea', region: 'relief-gaza', name: '동지중해', icao: '', main: '06/24', timezone: 'UTC', at: [-24.2, 30.2] },
  { id: 'relief-gaza-hub', region: 'relief-gaza', name: '가자 구호 거점', icao: '', main: '15/33', timezone: 'UTC', at: [-23.4, 30.6] },
]
/** 주 활주로 양 끝에서 이 안에 있는 진입점에서 이륙을 시작한다. 끝까지 유도로가 없는 공항은 따로 적는다. */
const ENTRY_M = [420, 420]

const csv = readFileSync(new URL('sources/ourairports.csv', import.meta.url), 'utf8').trim().split('\n').map(l => l.split(',').map(v => v.replaceAll('"', '')))
/** 공표된 양 끝 표고. 공표하지 않은 끝은 null이고 표고 자료를 그대로 쓴다. */
const published = (icao, ref) => { const r = csv.find(r => r[2] === icao && `${r[8]}/${r[14]}` === ref); return [r?.[11], r?.[17]].map(v => v ? +v * FT : null) }

export function planAirport(config, source = JSON.parse(readFileSync(new URL(`sources/osm-${config.id}.json`, import.meta.url), 'utf8'))) {
  const [headM, tailM] = config.entryM ?? ENTRY_M
  const all = kind => source.elements.filter(e => e.kind === kind)
  const middle = line => [0, 1].map(k => line.reduce((s, p) => s + p[k], 0) / line.length)
  const runwayWay = ref => all('runway').find(r => r.ref === ref)
  const reference = middle([runwayWay(config.main).line[0], runwayWay(config.main).line.at(-1)])
  const flat = frameAt(ecef(...reference, 0))
  const xy = p => flat.toLocal(ecef(p[0], p[1], 0)).slice(0, 2)
  const back = ([e, n]) => { const g = geodetic(flat.toEcef([e, n, 0])); return [g.lonDeg, g.latDeg] }
  /** 활주로 이름의 앞쪽 끝에서 뒤쪽 끝으로 향하는 축 */
  const axis = ref => {
    let [a, b] = [runwayWay(ref).line[0], runwayWay(ref).line.at(-1)]
    const deg = +ref.slice(0, 2) * 10 * Math.PI / 180, [p, q] = [xy(a), xy(b)]
    if ((q[0] - p[0]) * Math.sin(deg) + (q[1] - p[1]) * Math.cos(deg) < 0) [a, b] = [b, a]
    const [s, t] = [xy(a), xy(b)], lengthM = Math.hypot(t[0] - s[0], t[1] - s[1]), u = [(t[0] - s[0]) / lengthM, (t[1] - s[1]) / lengthM]
    return {
      ref, a, b, lengthM, u, widthM: runwayWay(ref).widthM,
      rel: p => { const [x, y] = xy(p); return [(x - s[0]) * u[0] + (y - s[1]) * u[1], (x - s[0]) * u[1] - (y - s[1]) * u[0]] },
      point: (along, right) => back([s[0] + u[0] * along + u[1] * right, s[1] + u[1] * along - u[0] * right]),
    }
  }
  const runways = all('runway').map(r => axis(r.ref)).sort((a, b) => Number(b.ref === config.main) - Number(a.ref === config.main)), main = runways[0]

  // ── 유도로 선을 잇는 점의 그래프
  const key = p => `${p[0]},${p[1]}`, links = new Map(), at = new Map()
  const lines = [...all('taxiway'), ...all('parking_position')].map(e => e.line).filter(l => l.length > 1)
  for (const line of lines) for (let i = 1; i < line.length; i++) for (const [p, q] of [[line[i - 1], line[i]], [line[i], line[i - 1]]]) {
    at.set(key(p), p)
    if (!links.has(key(p))) links.set(key(p), new Set())
    links.get(key(p)).add(key(q))
  }
  const far = (p, q) => { const [a, b] = [xy(p), xy(q)]; return Math.hypot(a[0] - b[0], a[1] - b[1]) }
  const onMain = k => { const [s, r] = main.rel(at.get(k)); return Math.abs(r) < 4 && s > -50 && s < main.lengthM + 50 }
  const ends = [...links].filter(([k, n]) => n.size === 1 && !onMain(k)).map(([k]) => k)
  const nearest = (p, list) => list.reduce((m, k) => { const d = far(p, at.get(k)); return d < m.d ? { d, k } : m }, { d: Infinity })
  const stands = !config.stands ? pickStands() : config.stands.map((want, i) => {
    const target = Array.isArray(want) ? main.point(...want) : all('parking_position').find(e => e.ref === want).line[0]
    const { d, k } = nearest(target, ends)
    if (d > 12) throw new Error(`${config.id} 주기장 ${want}이 유도로에서 ${d.toFixed(0)}m 떨어져 있다.`)
    return { key: k, name: Array.isArray(want) ? `${i + 1}번` : `${want}번` }
  })
  function pickStands() {
    // 진입점 무리에서 다른 활주로 진입점을 지나지 않고 닿는 거리
    const reach = ok => {
      const cost = new Map([...links.keys()].filter(k => onMain(k) && ok(main.rel(at.get(k))[0])).map(k => [k, 0])), open = new Map(cost)
      while (open.size) {
        let k, least = Infinity
        for (const [n, d] of open) if (d < least) { least = d; k = n }
        open.delete(k)
        if (least && onMain(k)) continue
        for (const n of links.get(k)) { const d = least + far(at.get(k), at.get(n)); if (d < (cost.get(n) ?? Infinity)) { cost.set(n, d); open.set(n, d) } }
      }
      return cost
    }
    const [head, tail] = [reach(m => m < headM), reach(m => m > main.lengthM - tailM)]
    const walls = [...all('terminal'), ...all('hangar')].flatMap(b => b.line.slice(1).map((p, i) => [xy(b.line[i]), xy(p)]))
    const clear = k => { const p = xy(at.get(k)); return walls.every(w => toSegment(p, w) > 20) && runways.every(r => { const [s, o] = r.rel(at.get(k)); return Math.abs(o) > 140 || s < -140 || s > r.lengthM + 140 }) }
    const found = ends.filter(k => head.has(k) && tail.has(k) && clear(k)).map(k => ({ k, cost: head.get(k) + tail.get(k) })).sort((a, b) => a.cost - b.cost)
    const picked = []
    for (const { k } of found) if (picked.length < 8 && picked.every(o => far(at.get(o), at.get(k)) > 45)) picked.push(k)
    if (picked.length < 4) throw new Error(`${config.id}: 양 끝으로 길이 이어지는 주기장이 ${picked.length}곳뿐이다. 앞 ${head.size}, 뒤 ${tail.size}, 막다른 곳 ${ends.length}, 둘 다 ${found.length}. 진입점 ${[...links.keys()].filter(onMain).map(k => Math.round(main.rel(at.get(k))[0])).sort((a, b) => a - b)} / ${main.lengthM.toFixed(0)}m`)
    return picked.map((key, i) => ({ key, name: `${i + 1}번` }))
  }
  const isJunction = k => links.get(k).size !== 2 || onMain(k) || stands.some(s => s.key === k)
  const names = new Map(), nodeName = k => { if (!names.has(k)) names.set(k, `n${names.size + 1}`); return names.get(k) }
  const edges = []
  for (const k of links.keys()) if (isJunction(k)) for (let next of links.get(k)) {
    const line = [k]
    while (!isJunction(next)) { line.push(next); next = [...links.get(next)].find(x => x !== line.at(-2)) }
    line.push(next)
    if (key(at.get(k)) > key(at.get(next)) || k === next) continue
    const points = simplify(line.map(p => at.get(p)), xy, 0.25)
    edges.push({ id: `t${edges.length + 1}`, a: nodeName(k), b: nodeName(next), lengthM: +points.reduce((s, p, i) => i ? s + far(points[i - 1], p) : 0, 0).toFixed(1), line: points })
  }
  const nodes = Object.fromEntries([...names].map(([k, n]) => [n, { at: at.get(k), ...(onMain(k) ? { runwayM: +main.rel(at.get(k))[0].toFixed(1) } : {}) }]))
  // 한 줄 위의 두 점을 잇는 구간이 여럿이면 짧은 쪽만 남긴다.
  const graph = { nodes, edges: edges.filter(e => !edges.some(o => o !== e && ((o.a === e.a && o.b === e.b) || (o.a === e.b && o.b === e.a)) && (o.lengthM < e.lengthM || (o.lengthM === e.lengthM && o.id < e.id)))) }

  // ── 출발과 도착에 쓰는 길과 우회로만 남긴다.
  const used = new Set(), entries = Object.keys(nodes).filter(n => nodes[n].runwayM !== undefined)
  const missing = []
  for (const s of stands) {
    const from = nodeName(s.key)
    const keep = path => { if (path) path.edges.forEach(e => used.add(e)); return path }
    for (const [label, ok] of [['앞쪽 끝', m => m < headM], ['뒤쪽 끝', m => m > main.lengthM - tailM]]) {
      const best = keep(findPath(graph, from, n => ok(nodes[n].runwayM ?? NaN)))
      if (!best) { missing.push(`${s.name} → ${label}`); continue }
      for (const cut of [0.35, 0.65]) keep(findPath(graph, from, n => ok(nodes[n].runwayM ?? NaN), new Set([best.edges[Math.floor(best.edges.length * cut)]])))
    }
    for (const n of entries.filter(n => nodes[n].runwayM > 800 && nodes[n].runwayM < main.lengthM - 800 || nodes[n].runwayM > main.lengthM - 500 || nodes[n].runwayM < 500)) keep(findPath(graph, n, x => x === from))
  }
  if (missing.length) throw new Error(`${config.id} 길이 이어지지 않는다: ${missing.join(', ')}`)
  const kept = graph.edges.filter(e => used.has(e.id)), keptNodes = new Set(kept.flatMap(e => [e.a, e.b]))
  const taxi = { nodes: Object.fromEntries(Object.entries(nodes).filter(([n]) => keptNodes.has(n))), edges: kept }

  // ── 바닥 범위. 13단계 격자의 선에 맞춘다.
  const spread = [...runways.flatMap(r => [r.a, r.b]), ...stands.map(s => at.get(s.key)), ...all('terminal').flatMap(t => t.line)]
  const margin = [260 / (111320 * Math.cos(reference[1] * Math.PI / 180)), 260 / 111000]
  const x0 = Math.floor((Math.min(...spread.map(p => p[0])) - margin[0] + 180) / CELL), x1 = Math.ceil((Math.max(...spread.map(p => p[0])) + margin[0] + 180) / CELL)
  const y0 = Math.floor((90 - Math.max(...spread.map(p => p[1])) - margin[1]) / CELL), y1 = Math.ceil((90 - Math.min(...spread.map(p => p[1])) + margin[1]) / CELL)
  return {
    config, source, all, reference, xy, main, runways, taxi, taxiLines: all('taxiway').map(e => e.line), flat,
    stands: stands.map(s => {
      const n = nodeName(s.key), e = kept.find(e => e.a === n || e.b === n), line = e.a === n ? e.line : [...e.line].reverse()
      const [p, q] = [xy(line[0]), xy(line.find((l, i) => i && far(line[0], l) > 6) ?? line.at(-1))]
      return { id: s.name.replace('번', ''), name: s.name, node: n, at: at.get(s.key), headingDeg: +((Math.atan2(q[0] - p[0], q[1] - p[1]) * 180 / Math.PI + 360) % 360).toFixed(1), class: 'small' }
    }),
    pad: { x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1, west: x0 * CELL - 180, north: 90 - y0 * CELL, east: x1 * CELL - 180, south: 90 - y1 * CELL },
  }
}

const toSegment = (p, [a, b]) => { const d = [b[0] - a[0], b[1] - a[1]], t = Math.min(1, Math.max(0, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2 || 1))); return Math.hypot(p[0] - a[0] - d[0] * t, p[1] - a[1] - d[1] * t) }

function simplify(points, xy, tolerance) {
  if (points.length < 3) return points
  const [a, b] = [xy(points[0]), xy(points.at(-1))], d = [b[0] - a[0], b[1] - a[1]], n = Math.hypot(...d) || 1
  let worst = 0, index = 0
  points.forEach((p, i) => { const q = xy(p), v = n > 1 ? Math.abs((q[0] - a[0]) * d[1] - (q[1] - a[1]) * d[0]) / n : Math.hypot(q[0] - a[0], q[1] - a[1]); if (v > worst) { worst = v; index = i } })
  return worst <= tolerance ? [points[0], points.at(-1)] : [...simplify(points.slice(0, index + 1), xy, tolerance).slice(0, -1), ...simplify(points.slice(index), xy, tolerance)]
}

/**
 * 활주로는 표고 자료를 길게 다듬은 뒤 공표된 양 끝 표고에 맞춘다. 표면 모델에 섞인 건물과 주기된 항공기는 포장면의 낮은 값만 남기고
 * 나머지를 매끄럽게 이어 지운다.
 */
export function shapePad(plan, dem, unitM) {
  const { pad, xy, runways, taxiLines, main, config } = plan
  const profiles = runways.map(r => {
    const count = Math.ceil(r.lengthM / 20) + 1
    const raw = Array.from({ length: count }, (_, i) => {
      const v = [-14, -7, 0, 7, 14].map(k => dem(...r.point(Math.min(i * 20, r.lengthM), k))).sort((a, b) => a - b)
      return v[2]
    })
    const smooth = raw.map((_, i) => { let [s, w] = [0, 0]; for (let k = -12; k <= 12; k++) { const j = Math.min(count - 1, Math.max(0, i + k)), g = Math.exp(-((k / 6) ** 2) / 2); s += raw[j] * g; w += g } return s / w })
    const ends = published(config.icao, r.ref)
    const shift = [ends[0] ?? smooth[0], ends[1] ?? smooth.at(-1)].map((v, i) => v - smooth.at(-i))
    return { ...r, shift, ends, active: r === main, heightAt: s => { const x = Math.min(count - 1.001, Math.max(0, s / 20)), i = Math.floor(x); return mix(smooth[i], smooth[i + 1], x - i) + (r === main ? mix(...shift, Math.min(1, Math.max(0, s / r.lengthM))) : 0) } }
  })
  const posts = Array.from({ length: pad.w * pad.h }, (_, k) => ({ i: k % pad.w, j: Math.floor(k / pad.w) }))
  const lonLat = ({ i, j }) => [pad.west + i * CELL, pad.north - j * CELL]
  const taxi = taxiLines.flatMap(l => l.slice(1).map((p, i) => [xy(l[i]), xy(p)]))
  // 공표 표고에 맞춘 만큼은 활주로에서 멀어질수록 줄여 바깥 지형과 이어지게 한다.
  const lift = p => { const [s, r] = profiles[0].rel(p); const t = Math.min(1, Math.max(0, s / main.lengthM)); const away = Math.min(1, Math.max(0, 1 - (Math.abs(r) - 500) / 500)) * Math.min(1, Math.max(0, 1 - Math.max(-s, s - main.lengthM) / 260)); return mix(...profiles[0].shift, t) * Math.max(0, away) }
  const fixed = posts.map(post => {
    const p = lonLat(post)
    if (!post.i || !post.j || post.i === pad.w - 1 || post.j === pad.h - 1) return dem(...p)
    for (const r of profiles) { const [s, off] = r.rel(p); if (Math.abs(off) < 75 && s > -120 && s < r.lengthM + 120) return r.heightAt(s) }
    const here = xy(p)
    if (taxi.every(s => toSegment(here, s) > 32)) return null
    const around = []
    for (const [e, n] of [[0, 0], [-40, 0], [40, 0], [0, -40], [0, 40], [-28, -28], [28, 28], [-28, 28], [28, -28]]) around.push(dem(p[0] + e / 88000, p[1] + n / 111000))
    return around.sort((a, b) => a - b)[2] + lift(p)
  })
  const known = fixed.filter(v => v !== null), start = known.reduce((s, v) => s + v, 0) / known.length
  const h = fixed.map(v => v ?? start)
  // 정해진 점 사이를 고무막처럼 잇는다.
  for (let pass = 0; pass < 3000; pass++) for (let k = 0; k < h.length; k++) if (fixed[k] === null) h[k] += 1.8 * ((h[k - 1] + h[k + 1] + h[k - pad.w] + h[k + pad.w]) / 4 - h[k])
  // 유도로의 잔 굴곡만 한 번 더 다듬고 활주로와 가장자리는 그대로 둔다.
  const keep = posts.map(post => { const p = lonLat(post); return !post.i || !post.j || post.i === pad.w - 1 || post.j === pad.h - 1 || profiles.some(r => { const [s, off] = r.rel(p); return Math.abs(off) < 75 && s > -120 && s < r.lengthM + 120 }) })
  for (let pass = 0; pass < 12; pass++) { const old = [...h]; for (let k = 0; k < h.length; k++) if (!keep[k]) h[k] = (old[k] * 2 + old[k - 1] + old[k + 1] + old[k - pad.w] + old[k + pad.w]) / 6 }
  // 타일에 적는 단위와 같게 맞춰 모델과 접촉면이 같은 높이가 되게 한다.
  pad.heights = Float64Array.from(h, v => Math.round(v / unitM) * unitM)
  pad.profiles = profiles
  return pad
}
/** 바닥 격자를 삼각형 면으로 읽은 높이. 모델의 면과 같다. */
const padHeight = pad => (lon, lat) => {
  const x = Math.min(pad.w - 1.001, Math.max(0, (lon - pad.west) / CELL)), y = Math.min(pad.h - 1.001, Math.max(0, (pad.north - lat) / CELL))
  const [i, j] = [Math.floor(x), Math.floor(y)], [s, t] = [x - i, y - j], H = (a, b) => pad.heights[(j + b) * pad.w + i + a]
  return s + t <= 1 ? H(0, 0) + (H(1, 0) - H(0, 0)) * s + (H(0, 1) - H(0, 0)) * t : H(1, 1) + (H(0, 1) - H(1, 1)) * (1 - s) + (H(1, 0) - H(1, 1)) * (1 - t)
}

const path = (points, put) => points.map((p, i) => `${i ? 'L' : 'M'}${put(p).map(v => v.toFixed(2)).join(' ')}`).join('')
/** 포장면을 그린 SVG. 바닥 그림과 접촉면의 포장 구역이 같은 그림을 쓴다. */
function drawing(plan, W, H, paint) {
  const { pad, all, taxiLines, runways } = plan
  const put = p => [(p[0] - pad.west) / (pad.east - pad.west) * W, (pad.north - p[1]) / (pad.north - pad.south) * H]
  const px = H / ((pad.north - pad.south) * 111000)
  const stroke = (lines, w, color) => `<path d="${lines.map(l => path(l, put)).join('')}" fill="none" stroke="${color}" stroke-width="${(w * px).toFixed(2)}" stroke-linejoin="round" stroke-linecap="round"/>`
  const parked = all('parking_position').map(e => e.line).filter(l => l.length > 1)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
${all('apron').map(a => `<path d="${path(a.line, put)}Z" fill="${paint.apron}"/>`).join('')}
${stroke(parked, 46, paint.apron)}${stroke(taxiLines, 34, paint.shoulder)}${stroke(taxiLines, 22, paint.taxi)}
${runways.map(r => stroke([[r.point(-20, 0), r.point(r.lengthM + 20, 0)]], r.widthM + 14, paint.shoulder).replace('round"/>', 'butt"/>') + stroke([[r.point(0, 0), r.point(r.lengthM, 0)]], r.widthM, paint.runway).replace('round"/>', 'butt"/>')).join('')}
</svg>`
}

export async function pavedMask(plan) {
  const { pad } = plan, M = 8
  const w = Math.round((pad.east - pad.west) * 111320 * Math.cos(pad.north * Math.PI / 180) / M), h = Math.round((pad.north - pad.south) * 111000 / M)
  const one = '#ffffff'
  const { data, info } = await sharp(Buffer.from(drawing(plan, w, h, { apron: one, shoulder: one, taxi: one, runway: one }))).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const bits = Buffer.alloc(Math.ceil(w * h / 8))
  for (let k = 0; k < w * h; k++) if (data[k * info.channels + 3] > 127) bits[k >> 3] |= 1 << (k & 7)
  return { west: pad.west, north: pad.north, lonStepDeg: (pad.east - pad.west) / w, latStepDeg: (pad.north - pad.south) / h, w, h, bits: bits.toString('base64') }
}

// ── 노면 숫자. 왼쪽 아래가 원점인 3×5 칸의 획이다.
const BARS = { top: [0, 4.2, 3, 5], mid: [0, 2.1, 3, 2.9], low: [0, 0, 3, 0.8], ul: [0, 2.5, 0.8, 5], ur: [2.2, 2.5, 3, 5], ll: [0, 0, 0.8, 2.5], lr: [2.2, 0, 3, 2.5] }
const GLYPHS = {
  0: 'top low ul ur ll lr', 1: 'ur lr', 2: 'top mid low ur ll', 3: 'top mid low ur lr', 4: 'mid ul ur lr', 5: 'top mid low ul lr', 6: 'top mid low ul ll lr', 7: 'top ur lr', 8: 'top mid low ul ur ll lr', 9: 'top mid low ul ur lr', L: 'low ul ll', R: 'top mid ul ur ll lr', C: 'top low ul ll',
}

export async function buildModel(plan, imagery) {
  const { pad, runways, taxiLines, all, reference, config } = plan
  const heightAt = padHeight(pad), h0 = heightAt(...reference)
  const frame = frameAt(ecef(...reference, h0 + geoidAt(...reference)))
  const place = (lon, lat, up = 0) => frame.toLocal(ecef(lon, lat, heightAt(lon, lat) + geoidAt(lon, lat) + up))

  const W = 4096, H = Math.round(W * (pad.north - pad.south) / ((pad.east - pad.west) * Math.cos(reference[1] * Math.PI / 180)))
  const [bw, bh] = [W / 4, Math.ceil(H / 4)]
  const base = tone(imagery([pad.west, pad.south, pad.east, pad.north], bw, bh))
  // 10m 화소를 늘린 바닥이 밋밋해 보이지 않도록 밝기에 고운 얼룩을 더한다.
  let seed = 7
  const noise = Buffer.alloc(512 * 512 * 4)
  for (let k = 0; k < 512 * 512; k++) { seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x6d2b79f5 | 0; const v = ((seed ^ (seed >>> 13)) >>> 0) / 4294967296; noise.set([v > 0.5 ? 255 : 0, v > 0.5 ? 255 : 0, v > 0.5 ? 235 : 0, Math.abs(v - 0.5) * 52], k * 4) }
  const paint = { apron: '#8d918f', shoulder: '#77797680', taxi: '#686c6e', runway: '#4b5054' }
  const jpeg = await sharp(await sharp(base, { raw: { width: bw, height: bh, channels: 4 } }).resize(W, H, { kernel: 'cubic' }).png().toBuffer())
    .composite([{ input: noise, raw: { width: 512, height: 512, channels: 4 }, tile: true }, { input: Buffer.from(drawing(plan, W, H, paint)) }, { input: noise, raw: { width: 512, height: 512, channels: 4 }, tile: true }])
    .jpeg({ quality: 76, mozjpeg: true }).toBuffer()

  const model = createModel({
    pad: { color: '#ffffff', rough: 1, jpeg }, asphalt: { color: '#454b4f', rough: 0.95 }, paint: { color: '#e6e7e2', rough: 0.9 }, yellow: { color: '#d8a92c', rough: 0.9 },
    solid: { color: '#ffffff', rough: 0.85 },
  }, fromLocal, config.at ? '가상의 섬에 만든 거점. 실제 장소의 자료를 쓰지 않았다.' : NOTE)

  const ground = faces('pad')
  for (let j = 0; j < pad.h; j++) for (let i = 0; i < pad.w; i++) {
    const [lon, lat] = [pad.west + i * CELL, pad.north - j * CELL]
    ground.positions.push(place(lon, lat)); ground.normals.push([0, 0, 1]); ground.uvs.push([i / (pad.w - 1), j / (pad.h - 1)])
    if (i && j) { const k = j * pad.w + i; ground.indices.push(k - pad.w - 1, k - 1, k - pad.w, k - pad.w, k - 1, k) }
  }
  // 둘레를 아래로 접어 바깥 지형과의 틈을 가린다.
  const rim = []
  for (let i = 0; i < pad.w; i++) rim.push([i, 0])
  for (let j = 1; j < pad.h; j++) rim.push([pad.w - 1, j])
  for (let i = pad.w - 2; i >= 0; i--) rim.push([i, pad.h - 1])
  for (let j = pad.h - 2; j >= 0; j--) rim.push([0, j])
  for (let r = 0; r + 1 < rim.length; r++) {
    const [a, b] = [rim[r], rim[r + 1]].map(([i, j]) => ({ p: [pad.west + i * CELL, pad.north - j * CELL], uv: [i / (pad.w - 1), j / (pad.h - 1)] }))
    const at = ground.positions.length
    ground.positions.push(place(...a.p), place(...b.p), place(...b.p, -8), place(...a.p, -8)); for (let k = 0; k < 4; k++) ground.normals.push([0, 0, 1]); ground.uvs.push(a.uv, b.uv, b.uv, a.uv)
    ground.indices.push(at, at + 1, at + 2, at, at + 2, at + 3, at, at + 2, at + 1, at, at + 3, at + 2)
  }
  model.node('PAD', [[ground]])

  for (const r of runways) {
    const strip = faces('asphalt'), marks = faces('paint')
    const area = (g, s0, s1, r0, r1, up, step = 20) => {
      const cuts = Math.max(1, Math.ceil((s1 - s0) / step))
      for (let i = 0; i < cuts; i++) { const [a, b] = [mix(s0, s1, i / cuts), mix(s0, s1, (i + 1) / cuts)]; quad(g, [[a, r0], [b, r0], [b, r1], [a, r1]].map(p => place(...r.point(...p), up)), [0, 0, 1]) }
    }
    const half = r.widthM / 2
    for (const [a, b] of [[-half, -half / 3], [-half / 3, half / 3], [half / 3, half]]) area(strip, 0, r.lengthM, a, b, 0.02)
    for (const s of [-1, 1]) area(marks, 0, r.lengthM, s * (half - 1.4) - 0.45, s * (half - 1.4) + 0.45, 0.035)
    for (let s = 130; s < r.lengthM - 150; s += 50) area(marks, s, s + 30, -0.45, 0.45, 0.035, 30)
    for (const end of [0, 1]) {
      const from = s => end ? r.lengthM - s : s, side = v => end ? -v : v
      const box = (s0, s1, r0, r1) => area(marks, Math.min(from(s0), from(s1)), Math.max(from(s0), from(s1)), Math.min(side(r0), side(r1)), Math.max(side(r0), side(r1)), 0.035)
      for (let i = 0; i < 6; i++) for (const s of [-1, 1]) box(8, 38, s * (3.4 + i * 3) - 0.9, s * (3.4 + i * 3) + 0.9)
      for (const s of [-1, 1]) { box(320, 370, s * 9 - 3, s * 9 + 3); for (const [d, n] of [[170, 3], [470, 2], [620, 1]]) for (let i = 0; i < n; i++) box(d, d + 22, s * (8 + i * 3) - 0.9, s * (8 + i * 3) + 0.9) }
      const [digits, letter] = [r.ref.split('/')[end].slice(0, 2), r.ref.split('/')[end].slice(2)]
      const glyph = (c, s0, r0, k) => { for (const name of GLYPHS[c].split(' ')) { const [x0, y0, x1, y1] = BARS[name]; box(s0 + y0 * k * 1.2, s0 + y1 * k * 1.2, r0 + x0 * k, r0 + x1 * k) } }
      const top = letter ? 76 : 52
      digits.split('').forEach((c, i) => glyph(c, top, i ? 1.2 : -7.2, 2))
      if (letter) glyph(letter, 52, -3, 2)
    }
    model.node(`RUNWAY_${r.ref}`, [[strip, marks]])
  }

  const guide = faces('yellow')
  for (const line of taxiLines) for (let i = 1; i < line.length; i++) {
    const [a, b] = [place(...line[i - 1], 0.03), place(...line[i], 0.03)], d = unit([b[0] - a[0], b[1] - a[1], 0]), n = [d[1] * 0.18, -d[0] * 0.18, 0]
    quad(guide, [[a, 1], [b, 1], [b, -1], [a, -1]].map(([p, s]) => p.map((v, k) => v + n[k] * s)), [0, 0, 1])
  }
  model.node('TAXI_LINES', [[guide]])

  const solid = faces('solid')
  for (const b of [...all('terminal'), ...all('hangar')]) {
    const ring = b.line.slice(0, -1).filter((p, i, l) => i === 0 || p[0] !== l[i - 1][0] || p[1] !== l[i - 1][1])
    if (ring.some(p => p[0] < pad.west || p[0] > pad.east || p[1] < pad.south || p[1] > pad.north)) continue
    const low = Math.min(...ring.map(p => place(...p)[2])) - 1, top = Math.max(...ring.map(p => place(...p)[2])) + (b.kind === 'hangar' ? 14 : (b.levels ?? 3) * 5 + 3)
    const [wall, glass, roof] = [b.kind === 'hangar' ? '#aeb7ba' : '#ccd3d4', '#4d6676', '#e2e6e6'].map(rgb)
    const xyRing = ring.map(p => place(...p).slice(0, 2)), area2 = xyRing.reduce((s, p, i) => { const q = xyRing[(i + 1) % xyRing.length]; return s + p[0] * q[1] - q[0] * p[1] }, 0)
    xyRing.forEach((p, i) => {
      const q = xyRing[(i + 1) % xyRing.length], n = unit([(q[1] - p[1]) * Math.sign(area2), (p[0] - q[0]) * Math.sign(area2), 0])
      const bands = b.kind === 'hangar' ? [[low, top, wall]] : [[low, mix(low, top, 0.25), wall], [mix(low, top, 0.25), mix(low, top, 0.8), glass], [mix(low, top, 0.8), top, wall]]
      for (const [z0, z1, color] of bands) quad(solid, [[...p, z0], [...q, z0], [...q, z1], [...p, z1]], n, color)
    })
    const at = solid.positions.length, tri = earcut(xyRing.flat())
    for (const p of xyRing) { solid.positions.push([...p, top]); solid.normals.push([0, 0, 1]); solid.colors.push(roof) }
    for (let k = 0; k < tri.length; k += 3) { const [a, b2, c] = [tri[k], tri[k + 1], tri[k + 2]].map(v => xyRing[v]); const ccw = (b2[0] - a[0]) * (c[1] - a[1]) - (b2[1] - a[1]) * (c[0] - a[0]) > 0; solid.indices.push(at + tri[k], at + tri[k + (ccw ? 1 : 2)], at + tri[k + (ccw ? 2 : 1)]) }
  }
  model.node('BUILDINGS', [[solid]])
  model.write(config.id)
  return h0
}

/** 실행 중에 쓰는 공항 자료. 좌표는 WGS84 경위도, 높이는 EGM2008 정표고다. */
export async function writeAirport(plan, h0) {
  const { config, source, runways, taxi, stands, reference, pad } = plan
  const round = p => p.map(v => +v.toFixed(7))
  const data = {
    airportId: config.id, name: config.name, icao: config.icao, timezone: config.timezone, entryM: config.entryM ?? ENTRY_M,
    ...config.at ? { sourceId: 'synthetic', sourceRevision: 'tools/relief.mjs', datum: 'EGM2008', license: source.license }
      : {
        sourceId: 'osm+ourairports+copernicus-dem', sourceRevision: `OSM ${source.timestamp}, OurAirports 2026-12-28, GLO-30`, datum: 'EGM2008',
        license: 'Contains information from OpenStreetMap, made available under the Open Database License (ODbL) 1.0. This derived file is offered under the same license.',
      },
    referenceHeightM: +h0.toFixed(2), reference: round(reference), validationStatus: config.at ? 'synthetic' : 'operational', allowedAircraft: ['hani12', 'maru40'],
    runways: runways.map((r, i) => {
      const [a, b] = r.ref.split('/'), p = pad.profiles.find(p => p.ref === r.ref)
      return {
        id: r.ref, active: i === 0, widthM: r.widthM, lengthM: +r.lengthM.toFixed(1),
        ends: [{ name: a, at: round(r.a), altitudeM: +p.heightAt(0).toFixed(2), ...(p.ends[0] === null ? {} : { publishedM: +p.ends[0].toFixed(2) }) }, { name: b, at: round(r.b), altitudeM: +p.heightAt(r.lengthM).toFixed(2), ...(p.ends[1] === null ? {} : { publishedM: +p.ends[1].toFixed(2) }) }],
      }
    }),
    stands: stands.map(s => ({ ...s, at: round(s.at) })),
    taxi: { nodes: Object.fromEntries(Object.entries(taxi.nodes).map(([k, n]) => [k, { ...n, at: round(n.at) }])), edges: taxi.edges.map(e => ({ ...e, line: e.line.map(round) })) },
    pad: { west: pad.west, east: pad.east, south: pad.south, north: pad.north }, paved: await pavedMask(plan),
  }
  mkdirSync(new URL('../src/world/airport/', import.meta.url), { recursive: true })
  const text = JSON.stringify(data, null, 1).replace(/\[\s+(-?[\d.]+),\s+(-?[\d.]+)\s+\]/g, '[$1, $2]')
  writeFileSync(new URL(`../src/world/airport/${config.id}.json`, import.meta.url), text + '\n')
  console.log(`${config.id}.json  ${(text.length / 1024).toFixed(0)} KB, 유도로 ${taxi.edges.length}구간, 주기장 ${stands.length}곳, 활주로 끝 보정 ${pad.profiles[0].shift.map(v => v.toFixed(2)).join('/')}m`)
}
