// 여섯 기종의 외관과 조종석, 합성 시험 비행장, 오로라 훈련 공역을 GLB로 만든다. 외부 모델이나 사진을 쓰지 않는다.
// 실행: npm run models   결과: public/models/*.glb   기종 하나만: npm run models -- maru40
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { runnerImport } from 'vite'
import * as atlasB from './atlasB.mjs'
import { add, box, createModel, cross, faces, fromLocal, loft, mix, mul, quad, rgb, sub, tube, unit } from './glb.mjs'
import * as griffinC from './griffinC.mjs'
import { hani12Cockpit } from './hani12-cockpit.mjs'
import { hani12Exterior } from './hani12-exterior.mjs'
import * as lumenS from './lumenS.mjs'
import * as maru40 from './maru40.mjs'
import * as vectorF from './vectorF.mjs'

// 확장자 없는 가져오기를 쓰는 게임 코드를 그대로 읽는다.
const game = async file => (await runnerImport(fileURLToPath(new URL(`../src/${file}.ts`, import.meta.url)), { configFile: false, logLevel: 'error' })).module
const { AIRCRAFT } = await game('aircraft/specs')
const layout = await game('cockpit/layout'), { ATLAS, basisOf, cockpitOf, HOME_VIEW, LABEL_PX, SCREEN_PX } = layout
const { AURORA_FIELD, COURSES } = await game('world/aurora')
const { TEST_FIELD } = await game('world/testField')

const NOTE = '코드로 만든 합성 시험 모델. 미완성이며 실제 기종이나 장소가 아니다.', CRAFT_NOTE = '코드로 만든 합성 모델. 가상의 기체이며 실제 기종이 아니다.'
// 시험 재현을 위해 같은 순서의 난수를 쓴다.
let seed = 12
const random = () => { seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x6d2b79f5 | 0; return ((seed ^ (seed >>> 13)) >>> 0) / 4294967296 }

/** 기체 축(전방, 우측, 하방)과 지역 축(동, 북, 상)에서 glTF(Y위, Z앞)로. 축 보정은 여기와 Cesium 로더에서 한 번씩만 한다. */
const fromBody = ([x, y, z]) => [-y, -z, x]
mkdirSync(new URL('../public/models/', import.meta.url), { recursive: true })

// ── 여섯 기종. 모양, 도장과 조종석은 기종마다 제 파일이 정하고 공통 틀은 airframe.mjs와 cockpit.mjs에 있다.

/** 계기 화면과 이름표가 놓이는 평면 */
function display(id) {
  const { SCREENS, LABELS } = cockpitOf(id)
  const screens = createModel({ screen: { color: '#ffffff' } }, fromBody, NOTE)
  const g = faces('screen')
  for (const [places, pixels] of [[SCREENS, SCREEN_PX], [LABELS, LABEL_PX]]) for (const [name, { corners }] of Object.entries(places)) {
    const p = pixels[name], [l, r, t, b] = [p.x / ATLAS.w, (p.x + p.w) / ATLAS.w, p.y / ATLAS.h, (p.y + p.h) / ATLAS.h]
    quad(g, corners, mul(basisOf(HOME_VIEW).forward, -1), null, [[l, t], [r, t], [r, b], [l, b]])
  }
  screens.node('SCREENS', [[g]])
  screens.write(`${id}-screens`)
}

const CRAFT = { hani12: { exterior: hani12Exterior, cockpit: hani12Cockpit }, maru40, lumenS, vectorF, atlasB, griffinC }, only = process.argv[2]
if (only) {
  display(only)
  await Promise.all([CRAFT[only].exterior(fromBody, CRAFT_NOTE, AIRCRAFT[only]), CRAFT[only].cockpit(fromBody, CRAFT_NOTE, layout)])
  // 멀리서 보는 주변 항공기용
  if (only === 'hani12') await hani12Exterior(fromBody, CRAFT_NOTE, AIRCRAFT.hani12, 'far')
  process.exit()
}
// 그늘을 구하는 계산이 많아 기종마다 따로 띄운 프로세스에서 함께 만든다.
const crafts = Object.keys(CRAFT).map(id => new Promise((done, fail) => spawn(process.execPath, [fileURLToPath(import.meta.url), id], { stdio: 'inherit' }).on('exit', code => code ? fail(new Error(`${id}: ${code}`)) : done())))

// ── 합성 시험 비행장, 오로라 훈련 공역과 하늘

const sorted = v => [...new Set(v)].sort((a, b) => a - b)
/** 칸마다 한 색을 칠한 평면. 표시를 겹쳐 놓지 않고 같은 높이에서 나눠 깜박임을 없앤다. */
const tiles = (xs, ys, colorAt) => {
  const g = faces('ground')
  const [x, y] = [sorted(xs), sorted(ys)]
  for (let i = 0; i + 1 < x.length; i++) for (let j = 0; j + 1 < y.length; j++) {
    const color = colorAt((x[i] + x[i + 1]) / 2, (y[j] + y[j + 1]) / 2)
    if (color) quad(g, [[x[i], y[j], 0], [x[i + 1], y[j], 0], [x[i + 1], y[j + 1], 0], [x[i], y[j + 1], 0]], [0, 0, 1], color)
  }
  return [g]
}
/** 표시선을 칠한 활주로. 남쪽 끝의 중심이 원점이고 북쪽으로 뻗는다. */
function runway({ lengthM: L, widthM: W }, joints, asphalt) {
  const marks = []
  const mark = (x, y, w, h) => marks.push([x - w / 2, x + w / 2, y, y + h])
  for (let y = 90; y < L - 90; y += 50) mark(0, y, 0.9, 30)
  for (const s of [-1, 1]) {
    mark(s * (W / 2 - 1), 0, 0.9, L)
    for (const y of [6, L - 36]) for (let i = 0; i < 4; i++) mark(s * (3.2 + i * 4.2), y, 1.8, 30)
    for (const y of [300, L - 345]) mark(s * 9, y, 6, 45)
  }
  const paint = rgb('#e4e6e2')
  return tiles([-W / 2, W / 2, ...marks.flatMap(m => m.slice(0, 2))], [0, L, ...joints, ...marks.flatMap(m => m.slice(2))],
    (x, y) => marks.some(m => x > m[0] && x < m[1] && y > m[2] && y < m[3]) ? paint : asphalt.map(v => v * (0.94 + 0.08 * Math.abs(Math.sin(y * 0.7)))))
}
const cuts = (values, limit) => { const out = [...values]; let [p, w] = [400, 400]; while (p < limit) { out.push(p, -p); w *= 1.13; p += w } out.push(limit, -limit); return out }
const fadeTo = (haze, reachM) => (c, e, n) => { const t = Math.min(1, Math.max(0, (Math.hypot(e, n - 1200) - 3000) / reachM)) ** 0.7; return c.map((v, i) => mix(v, haze[i], t)) }
const tinted = (parts, color) => { for (const g of parts) g.colors = g.positions.map(() => color); return parts }

/** 하늘 반구. glow는 [높이각, 방위]의 색을 고친다. */
function sky(name, stops, rows, sectors, glow = (_deg, _turn, c) => c) {
  const dome = createModel({ sky: { color: '#ffffff', unlit: true, twoSided: true } }, fromLocal, NOTE)
  const g = faces('sky')
  const colorAt = deg => { const i = Math.max(1, stops.findIndex(s => s[0] >= deg)); const [a, b] = [stops[i - 1], stops[i]]; return a[1].map((v, k) => mix(v, b[1][k], (deg - a[0]) / (b[0] - a[0]))) }
  const R = 27_000, point = (deg, j) => { const [a, t] = [deg * Math.PI / 180, j / sectors * 2 * Math.PI]; return [Math.cos(a) * Math.sin(t) * R, Math.cos(a) * Math.cos(t) * R, Math.sin(a) * R] }
  for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j < sectors; j++) {
    const p = [point(rows[i], j), point(rows[i], j + 1), point(rows[i + 1], j + 1), point(rows[i + 1], j)]
    quad(g, p, unit(mul(p[0], -1)))
    const c = (deg, k) => glow(deg, k % sectors / sectors, colorAt(deg))
    g.colors.push(c(rows[i], j), c(rows[i], j + 1), c(rows[i + 1], j + 1), c(rows[i + 1], j))
  }
  dome.node('SKY', [[g]])
  dome.write(name)
}

{
  const HAZE = rgb('#c3d5df')
  const model = createModel({ ground: { color: '#ffffff', rough: 1 }, solid: { color: '#ffffff', rough: 0.9 }, goal: { color: '#ff9d5c', unlit: true, alpha: 0.85, twoSided: true } }, fromLocal, NOTE)
  const { lengthM: L, widthM: W } = TEST_FIELD.runway
  model.node('RUNWAY', runway(TEST_FIELD.runway, [700, 1400], rgb('#4d5559')))
  const greens = ['#7c9a5e', '#8ba666', '#6d8e59', '#9dac6b', '#748f63', '#a7a873', '#688653'].map(rgb)
  const fade = fadeTo(HAZE, 19_000)
  const apron = (e, n) => e > 60 && e < 230 && n > 1000 && n < 1300 || e > 22 && e <= 60 && n > 1080 && n < 1110
  model.node('GRASS', tiles(cuts([-W / 2, W / 2, -60, 60, 230, -120, 120], 30_000), cuts([0, L, 1000, 1080, 1110, 1300, 1700, 2100, -200, -90], 30_000), (e, n) => {
    if (Math.abs(e) < W / 2 && n > 0 && n < L) return null
    if (apron(e, n)) return rgb('#7b8488')
    if (Math.abs(e) < 120 && n > -200 && n < 2700) return fade(rgb('#87a268'), e, n)
    return fade(greens[Math.floor(random() * greens.length)], e, n)
  }))
  const solid = []
  const block = (c, h, color) => solid.push(box('solid', c, h, rgb(color)))
  block([170, 1190, 9], [26, 34, 9], '#d9dfe2'); block([170, 1190, 18.6], [27, 35, 0.6], '#f08a45'); block([143.6, 1190, 6.5], [0.5, 24, 6.5], '#34495a')
  block([205, 1110, 12], [4, 4, 12], '#e4e8ea'); block([205, 1110, 26], [6, 6, 2.4], '#20343f'); block([205, 1110, 28.8], [6.6, 6.6, 0.5], '#f08a45')
  for (let i = 0; i < 26; i++) block([-700 - random() * 900, 500 + random() * 1500, 3], [5 + random() * 4, 6 + random() * 5, 3 + random() * 2], ['#d8cbb8', '#c9b3a0', '#dcd8d0'][i % 3])
  const tree = (e, n, h) => solid.push(tinted(tube('solid', [e, n, 0], [e, n, h], h * 0.3, 0.05, 6), rgb(h > 11 ? '#4c6f48' : '#5d8052')))
  for (let i = 0; i < 900; i++) {
    const [e, n] = [(random() - 0.5) * 7000, (random() - 0.5) * 11_000 + 600]
    if (Math.abs(e) > 160 + (n < 0 || n > L ? 60 : 0) && !apron(e, n) && !(e > 100 && e < 260 && n > 950 && n < 1350)) tree(e, n, 7 + random() * 8)
  }
  model.node('OBJECTS', solid)
  TEST_FIELD.goals.forEach((goal, i) => {
    const h = goal.centerM[2]
    const gem = [[0, 0, 26], [18, 0, 0], [0, 18, 0], [-18, 0, 0], [0, -18, 0], [0, 0, -26]].map(p => add(p, [0, 0, h]))
    const g = faces('goal')
    for (const [a, b] of [[1, 2], [2, 3], [3, 4], [4, 1]]) for (const tip of [0, 5]) { const p = [gem[tip], gem[a], gem[b]]; quad(g, p, unit(sub(mul(p.reduce(add), 1 / 3), [0, 0, h]))) }
    model.node(`GOAL_${i}`, [[g], tube('goal', [0, 0, 0], [0, 0, h - 26], 1.2, 1.2, 8)], { pivot: [goal.centerM[0], goal.centerM[1], 0] })
  })
  model.write('test-field')
  sky('sky', [[-4, HAZE], [1.5, HAZE], [8, rgb('#a5c8e0')], [25, rgb('#6fa5cf')], [90, rgb('#3f78ad')]], [-4, 0, 1.5, 3, 5, 8, 12, 17, 25, 36, 50, 68, 90], 48)
}

// 오로라 훈련 공역. 지구 위의 장소가 아니며 눈 덮인 들과 극광은 모두 지어낸 풍경이다.
{
  const HAZE = rgb('#5d8a9c')
  const model = createModel({ ground: { color: '#ffffff', rough: 1 }, solid: { color: '#ffffff', rough: 0.8 }, sign: { color: '#ffffff', unlit: true, alpha: 0.9, twoSided: true } }, fromLocal, NOTE)
  const { lengthM: L, widthM: W } = AURORA_FIELD
  model.node('RUNWAY', runway(AURORA_FIELD, [700, 1400, 2100], rgb('#39444c')))
  const snow = ['#a9c0cc', '#b7ccd5', '#9ab4c3', '#c2d3d9', '#a1bac9', '#8fabbd', '#b0c7cb'].map(rgb), ice = rgb('#4f86a0')
  const fade = fadeTo(HAZE, 24_000)
  const apron = (e, n) => e > 70 && e < 260 && n > 1200 && n < 1560 || e > W / 2 && e <= 70 && n > 1340 && n < 1380
  model.node('GRASS', tiles(cuts([-W / 2, W / 2, 70, 260, -130, 130], 66_000), cuts([0, L, 1200, 1340, 1380, 1560, -300, L + 300], 66_000), (e, n) => {
    if (Math.abs(e) < W / 2 && n > 0 && n < L) return null
    if (apron(e, n)) return rgb('#6c7f8a')
    if (Math.abs(e) < 130 && n > -300 && n < L + 300) return fade(rgb('#a5bcc8'), e, n)
    return fade(random() < 0.12 ? ice : snow[Math.floor(random() * snow.length)], e, n)
  }))
  const solid = []
  const block = (c, h, color) => solid.push(box('solid', c, h, rgb(color)))
  for (const n of [1290, 1450]) { block([205, n, 10], [30, 52, 10], '#dbe6ea'); block([205, n, 20.6], [31, 53, 0.6], '#3fb8ad'); block([174.6, n, 7], [0.5, 38, 7], '#22404f') }
  block([245, 1180, 14], [5, 5, 14], '#dbe6ea'); block([245, 1180, 30], [8, 8, 2.6], '#173240'); block([245, 1180, 33], [8.6, 8.6, 0.5], '#3fb8ad')
  // 활주로 가장자리의 등과 들판의 얼음 기둥은 속도와 높이를 가늠하게 한다.
  for (let y = 0; y <= L; y += 100) for (const s of [-1, 1]) solid.push(tinted(tube('sign', [s * (W / 2 + 3), y, 0], [s * (W / 2 + 3), y, 1], 0.7, 0.5, 6), rgb(y % L ? '#ffe9b8' : '#ff8b6b')))
  for (let i = 0; i < 1100; i++) {
    const [e, n, h] = [(random() - 0.5) * 24_000, (random() - 0.5) * 28_000 + 1500, 8 + random() * 22]
    if (Math.abs(e) > 300 || n < -1500 || n > L + 1500) solid.push(tinted(tube('solid', [e, n, 0], [e + h * 0.15, n, h], h * 0.26, 0.05, 5), rgb(h > 20 ? '#7fb2c6' : '#d5e5ea')))
  }
  model.node('OBJECTS', solid)

  /** 중심 둘레를 도는 관. u와 v는 고리가 놓이는 면의 두 축이다. */
  const hoop = (center, u, v, radius, r, color) => {
    const rings = Array.from({ length: 49 }, (_, i) => { const a = i / 24 * Math.PI, out = add(mul(u, Math.cos(a)), mul(v, Math.sin(a))), n = cross(u, v); return Array.from({ length: 8 }, (_, j) => { const b = j / 4 * Math.PI; return add(add(center, mul(out, radius + Math.cos(b) * r)), mul(n, Math.sin(b) * r)) }) })
    return tinted(loft(rings, 'sign', { caps: false }), color)
  }
  const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1]
  const OUTLINE = {
    triangle: [[0, 1.15], [1, -0.75], [-1, -0.75]], square: [[-0.85, 0.85], [0.85, 0.85], [0.85, -0.85], [-0.85, -0.85]], diamond: [[0, 1.15], [1, 0], [0, -1.15], [-1, 0]],
    circle: Array.from({ length: 28 }, (_, i) => [Math.sin(i / 14 * Math.PI), Math.cos(i / 14 * Math.PI)]),
  }
  const plate = (shape, center, u, v, size, color) => { const g = faces('sign'); quad(g, OUTLINE[shape].map(([a, b]) => add(center, add(mul(u, a * size), mul(v, b * size)))), cross(u, v), color); return [g] }
  for (const [kind, { goals }] of Object.entries(COURSES)) goals.forEach((goal, i) => {
    const h = goal.centerM[2], course = [...goal.course, 0], across = [goal.course[1], -goal.course[0], 0]
    const color = rgb(goal.sign?.color ?? (goal.ringM ? '#ffc75c' : '#7ff0d2')), parts = []
    if (goal.sign) {
      // 땅에 펼친 큰 도형과, 멀리서도 보이도록 지나갈 높이보다 아래에 세운 같은 도형
      parts.push(plate(goal.sign.shape, [0, 0, 8], across, course, 320, color), plate(goal.sign.shape, [0, 0, h * 0.5], across, Z, 90, color), tinted(tube('sign', [0, 0, 0], [0, 0, h * 0.5 - 70], 5, 5, 8), color))
    } else if (goal.ringM) parts.push(hoop([0, 0, h], across, Z, goal.ringM, 9, color), tinted(tube('sign', [0, 0, 0], [0, 0, h - goal.ringM], 4, 4, 8), color))
    else {
      for (const dz of [-1, 1]) parts.push(hoop([0, 0, h + dz * goal.tallM], X, Y, goal.zoneM, 5, color))
      for (let k = 0; k < 8; k++) { const [x, y] = [Math.cos(k / 4 * Math.PI) * goal.zoneM, Math.sin(k / 4 * Math.PI) * goal.zoneM]; parts.push(tinted(tube('sign', [x, y, h - goal.tallM], [x, y, h + goal.tallM], 3, 3, 6), color)) }
    }
    model.node(`GOAL_${kind}_${i}`, parts, { pivot: [goal.centerM[0], goal.centerM[1], 0] })
  })
  model.write('aurora-field')

  // 북쪽 하늘에 걸린 두 겹의 빛 장막
  const curtain = (deg, turn, low, high, wave, phase) => {
    const bend = low + Math.sin(turn * 2 * Math.PI * wave + phase) * 5, t = (deg - bend) / (high - bend)
    return t < 0 || t > 1 ? 0 : Math.min(1, t * 9) * (1 - t) ** 1.4 * (0.55 + 0.45 * Math.sin(turn * 2 * Math.PI * wave * 9 + phase * 3)) * (0.35 + 0.65 * Math.cos(turn * 2 * Math.PI) ** 2)
  }
  const [green, violet] = [rgb('#56f0b4'), rgb('#9a7bea')]
  sky('aurora-sky', [[-4, HAZE], [1, HAZE], [7, rgb('#3d6d88')], [22, rgb('#24466b')], [90, rgb('#122748')]], [-4, 0, 1, 2.5, 4, 6, 8, ...Array.from({ length: 28 }, (_, i) => 10 + i * 2), 72, 80, 90], 192, (deg, turn, c) => {
    const [a, b] = [curtain(deg, turn, 14, 40, 2, 0.6), curtain(deg, turn, 28, 62, 3, 2.1)]
    return c.map((v, i) => Math.min(1, v + green[i] * a * 0.75 + violet[i] * (b * 0.55 + a * a * 0.12)))
  })
}

await Promise.all(crafts)
