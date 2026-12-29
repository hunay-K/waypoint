// 기체 외관을 만드는 공통 틀. 기종 파일은 단면의 표, 날개의 자리, 도장과 부품만 정하고, 그림 자리, 그늘, 노드는 여기서 맡는다.
// 좌표는 기체 축(전방, 우측, 하방) m이다. 오른쪽을 만들고 왼쪽은 뒤집어 쓴다.
import { add, createModel, cross, dot, mix, mul, rgb, sub, unit } from './glb.mjs'
import { clamp, curve, DEG, easel, finish, foil, jpeg, lathe, letters, lettersWidth, mirrored, occluder, orm, pad, pipe, png, rim, shade, sheet, steps, svg, turned, worn } from './craft.mjs'
import sharp from 'sharp'

export const TONE = { dark: rgb('#22282c'), steel: rgb('#b9c2c8'), pale: rgb('#dfe4e6'), burnt: rgb('#75665a') }
export const LINE = '#7f8a91'
const SHEET = 2048

/** 네 표로 정한 동체의 겉면. deg는 꼭대기에서 잰 각도이고 square가 클수록 단면의 모서리가 각진다. */
export const hullOf = ({ roof, belly, half, waist }, square = 2.2) => {
  const k = 2 / square
  return (x, deg) => { const [s, c] = [Math.sin(deg * DEG), Math.cos(deg * DEG)], z = waist(x); return [x, half(x) * Math.sign(s) * Math.abs(s) ** k, c > 0 ? z - (z - roof(x)) * c ** k : z + (belly(x) - z) * (-c) ** k] }
}
const chordPoint = (s, f) => add(s.le, [-f * s.chord, 0, 0])
/** 뿌리와 끝의 단면 [앞전 x, y, z, 시위, 두께비]를 곧게 잇는 날개. s는 뿌리에서 날개를 따라 잰 거리다. */
export function straight(root, tip) {
  const across = Math.hypot(tip[1] - root[1], tip[2] - root[2]), out = [0, (tip[1] - root[1]) / across, (tip[2] - root[2]) / across]
  const upright = Math.abs(out[2]) > Math.abs(out[1]), up = upright ? [0, -out[2], out[1]] : [0, out[2], -out[1]]
  // 날개는 y로, 수직꼬리는 z로 자리를 고른다.
  return v => { const t = upright ? (v - root[2]) / (tip[2] - root[2]) : (v - root[1]) / (tip[1] - root[1]), at = i => mix(root[i], tip[i], t); return { le: [at(0), at(1), at(2)], chord: at(3), thick: at(4), up, s: t * across } }
}
/** 끝을 둥글게 닫는 단면들. from에서 reach만큼 더 나간다. */
export const closing = (at, from, reach) => [[0, 1], [0.45, 0.975], [0.75, 0.92], [0.92, 0.83], [1, 0.7]].map(([t, k]) => { const s = at(from + reach * t); return { ...s, le: add(s.le, [-(1 - k) * 0.45 * s.chord, 0, 0]), chord: s.chord * k, thick: s.thick * k ** 2 } })

// ── 그림

/** 부품의 크기(m)로 그림의 자리를 잡는다. 동체가 위를 채우고 나머지는 같은 축척으로 줄지어 놓인다. */
export function pack({ hull: [front, length, girth], wing, tail, fin: [finX, finZ, ...fin], pod: [podX, podLength, podGirth] = [0, 0.1, 0.1] }) {
  const h = Math.min(940, Math.round(SHEET * girth / length / 2) * 2)
  for (let px = 240; px > 40; px--) {
    let [x, y, row] = [8, h + 12, 0]
    const spots = [wing, tail, wing, tail, fin, [podLength, podGirth]].map(size => {
      const [w, tall] = size.map(v => Math.ceil(v * px))
      if (x + w > SHEET - 8) [x, y, row] = [8, y + row + 10, 0]
      const spot = { x, y, w, h: tall }
      x += w + 12; row = Math.max(row, tall)
      return x > SHEET + 4 ? null : spot
    })
    if (spots.every(Boolean) && y + row < SHEET - 6) return { hull: { front, length, h }, wing: [spots[0], spots[2]], tail: [spots[1], spots[3]], fin: { ...spots[4], front: finX, top: finZ }, pod: { ...spots[5], front: podX, length: podLength }, px }
  }
  throw new Error('그림 한 장에 부품이 들어가지 않는다.')
}
const uv = ([x, y]) => [x / SHEET, y / SHEET]
/** 겉면의 자리를 그림의 자리(px)로 옮기는 식 */
const mapping = ({ hull, wing, tail, fin, pod, px }) => ({
  onHull: (x, deg, side = 1) => [(hull.front - x) / hull.length * SHEET, hull.h / 2 + side * deg / 180 * (hull.h / 2 - 2)],
  onWing: (side, s, d) => [wing[side > 0 ? 0 : 1].x + s * px, wing[side > 0 ? 0 : 1].y + d * px],
  onTail: (side, s, d) => [tail[side > 0 ? 0 : 1].x + s * px, tail[side > 0 ? 0 : 1].y + d * px],
  onFin: (x, z) => [fin.x + (fin.front - x) * px, fin.y + (z - fin.top) * px],
  onPod: (x, deg) => [pod.x + (pod.front - x) / pod.length * pod.w, pod.y + (deg + 180) / 360 * pod.h],
})
export const line = points => points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('')
export const area = points => line(points) + 'Z'

/** 도장을 칠하는 붓. girth는 글자와 창의 높이를 각도로 바꿀 때 쓰는 동체의 반지름이다. */
function brush(sheetPlan, base, girth) {
  const at = mapping(sheetPlan), { onHull, onWing } = at, a = easel(SHEET, SHEET, base, 0.3), both = f => { f(1); f(-1) }, { length, h } = sheetPlan.hull
  const seam = (d, width = 1.4) => { a.put(d, { stroke: LINE, width, opacity: 0.62, rough: 0.6 }) }
  const rivets = d => a.put(d, { stroke: '#6d777d', width: 1.6, dash: '1.6 5.5', opacity: 0.34 })
  /** 동체에 붙인 둥근 네모. 너비와 높이는 m다. */
  const box = (x, deg, w, tall, r, s) => { const [cx, cy] = onHull(x, deg, s), [p, q] = [w * SHEET / length / 2, tall / girth(x) / Math.PI * (h / 2 - 2) / 2]; return `M${cx - p + r},${cy - q}H${cx + p - r}Q${cx + p},${cy - q} ${cx + p},${cy - q + r}V${cy + q - r}Q${cx + p},${cy + q} ${cx + p - r},${cy + q}H${cx - p + r}Q${cx - p},${cy + q} ${cx - p},${cy + q - r}V${cy - q + r}Q${cx - p},${cy - q} ${cx - p + r},${cy - q}Z` }
  return {
    ...at, a, both, seam, rivets, box, px: sheetPlan.px,
    /** 조종실 유리 한 장. 테두리를 굵게 두르고 유리를 얹는다. */
    pane(corners, s, k = 1) { const d = area(corners.map(([x, deg]) => onHull(x, deg, s))); a.put(d, { fill: '#59636a', stroke: '#59636a', width: 19 * k, rough: 0.42, metal: 0.5 }); a.put(d, { fill: '#20272c', stroke: '#20272c', width: 11 * k, rough: 0.7 }); a.put(d, { fill: '#0c141a', stroke: '#0c141a', width: 6 * k, rough: 0.05, metal: 0.25 }) },
    /** 창 하나. drawn은 햇빛 가리개를 내린 비율이다. */
    window(x, deg, w, tall, s, drawn = 0, k = 1) {
      a.put(box(x, deg, w + 0.09, tall + 0.09, 20 * k, s), { fill: '#a9b3b8', rough: 0.35, metal: 0.75 })
      a.put(box(x, deg, w + 0.035, tall + 0.035, 17 * k, s), { fill: '#1b2226', rough: 0.7 })
      a.put(box(x, deg, w, tall, 15 * k, s), { fill: '#14202a', rough: 0.06, metal: 0.2 })
      if (drawn) a.put(box(x, deg - (1 - drawn) * (tall - 0.02) / girth(x) / DEG / 2, w - 0.02, (tall - 0.02) * drawn, 8 * k, s), { fill: '#b9bbb4', opacity: 0.8 })
    },
    hatch(x, deg, w, tall, s, r = 12) { const d = box(x, deg, w, tall, r, s); a.put(d, { stroke: '#5d686f', width: 2.4, opacity: 0.85, rough: 0.7 }); a.put(box(x, deg, w - 0.03, tall - 0.03, r - 2, s), { stroke: '#ffffff', width: 1, opacity: 0.5 }) },
    /** 글자. 왼쪽은 앞에서 뒤로, 오른쪽은 뒤에서 앞으로 읽힌다. */
    write: (text, x, deg, tall, stroke, width) => both(s => { const long = lettersWidth(text) * tall; a.put(letters(text, (u, v) => onHull(s < 0 ? x + long / 2 - u * tall : x - long / 2 + u * tall, deg + v * tall / girth(x) / DEG, s)).d, { stroke, width, rough: 0.3 }) }),
    /** 동체를 한 바퀴 도는 이음선과 못 */
    ring(x, nails = true) { seam(line(steps(40, t => onHull(x, mix(-180, 180, t))))); if (nails) { rivets(line(steps(40, t => onHull(x + 0.035, mix(-180, 180, t))))); rivets(line(steps(40, t => onHull(x - 0.035, mix(-180, 180, t))))) } },
    /** 동체를 앞뒤로 긋는 이음선과 못 */
    stringer(deg, x0, x1) { both(s => { seam(line(steps(60, t => onHull(mix(x0, x1, t), deg, s))), 1.1); rivets(line(steps(60, t => onHull(mix(x0, x1, t), deg + 1.4, s)))) }) },
    /** 날개의 바탕색. 위와 아래를 따로 칠한다. */
    plain(on, span, chord, top, bottom, rough = 0.36) { for (const side of [1, -1]) a.put(area([on(side, -0.1, -0.05), on(side, span, -0.05), on(side, span, chord), on(side, -0.1, chord)]), { fill: side > 0 ? top : bottom, rough }) },
    /** 날개와 수평꼬리의 앞전 덮개, 이음선과 못. extra(side)에서 더 칠한다. */
    surface(on, wingAt, from, to, extra, { gap = 0.75, boot = '#23292d' } = {}) { for (const side of [1, -1]) {
      const ys = steps(30, t => mix(from, to, t)), run = f => line(ys.map(y => { const w = wingAt(y); return on(side, w.s, f * w.chord) }))
      a.put(area([...ys.map(y => on(side, wingAt(y).s, -0.02)), ...[...ys].reverse().map(y => on(side, wingAt(y).s, 0.055 * wingAt(y).chord))]), { fill: boot, rough: 0.78 })
      for (const f of [0.2, 0.62]) { seam(run(f)); rivets(run(f + 0.012)) }
      rivets(run(0.09)); rivets(run(0.4))
      for (let y = from + gap; y < to; y += gap) { const w = wingAt(y); seam(line([on(side, w.s, 0.06 * w.chord), on(side, w.s, 0.74 * w.chord)]), 1.1); rivets(line([on(side, w.s + 0.03, 0.06 * w.chord), on(side, w.s + 0.03, 0.74 * w.chord)])) }
      extra?.(side)
    } },
    /** 날개 위의 둥근 점 */
    spot(side, w, f, r, style) { const [cx, cy] = onWing(side, w.s, f * w.chord); a.put(`M${cx - r},${cy}A${r},${r} 0 1 1 ${cx + r},${cy}A${r},${r} 0 1 1 ${cx - r},${cy}Z`, style) },
  }
}

// ── 부품

/** 비틀린 깃과 반짝이는 앞덮개. 하늬 12의 반지름 1.13 m가 기준이다. */
function propeller(pick, { r = 1.13, blades = 4, tip = rgb('#f0c04a'), spinner = rgb('#e3e7ea'), wide = 1 }) {
  const k = r / 1.13, chord = curve([[0.12, 0.09], [0.3, 0.13], [0.6, 0.175], [0.85, 0.16], [1.05, 0.11], [1.13, 0.03]]), twist = curve([[0.12, 66], [0.5, 42], [1.13, 22]])
  const vanes = Array.from({ length: blades }, (_, i) => {
    const a = i * 2 * Math.PI / blades + 0.4, out = [0, Math.sin(a), Math.cos(a)], tangent = [0, Math.cos(a), -Math.sin(a)], m = pick(12, 3)
    return sheet('part', steps(m, t => { const d = mix(0.12, 1.13, t), c = chord(d) * wide * k, w = twist(d) * DEG, dir = add(mul(tangent, Math.cos(w)), [Math.sin(w), 0, 0]), up = cross(out, dir), th = mix(0.2, 0.07, t); return Array.from({ length: pick(10, 4) }, (_, j) => { const b = j / pick(10, 4) * 2 * Math.PI; return add(mul(out, d * k), add(mul(dir, Math.cos(b) * c / 2), mul(up, Math.sin(b) * c * th / 2 * (1 + 0.5 * Math.cos(b))))) }) }), { closed: true, caps: true, color: i => i / m > 0.9 ? tip : i / m > 0.82 ? TONE.dark : i / m > 0.76 ? rgb('#e9ecec') : TONE.dark })
  }).flat()
  const hub = lathe('metal', [-0.12 * k, 0, 0], [1, 0, 0], [[0, 0.215], [0.05, 0.22], [0.14, 0.215], [0.26, 0.18], [0.38, 0.115], [0.46, 0.05], [0.49, 0.005]].map(p => mul(p, k)), { seg: pick(28, 10), color: spinner })
  const disc = sheet('disc', [Array.from({ length: pick(40, 16) }, (_, i) => { const a = i / pick(20, 8) * Math.PI; return [0.02, Math.sin(a) * 1.14 * k, Math.cos(a) * 1.14 * k] }), Array.from({ length: pick(40, 16) }, () => [0.02, 0, 0])], { closed: true, facing: [1, 0, 0] })
  return [...vanes, ...hub, ...disc]
}
/** 위로 휘어 오르는 날개 끝. arc만큼 휜 뒤 high만큼 곧게 선다. chord와 back은 끝의 시위와 앞전 자리, rise는 날개의 기울기다. */
export const winglet = (at, { bend, arc, high, end, chord: last, back, rise, n }) => {
  const from = at(bend)
  let [y, z] = [from.le[1], from.le[2]], done = 0
  return steps(n, t => {
    const s = t * (arc + high), turn = d => mix(rise, end, clamp(d / arc))
    for (let d = done; d < s - 1e-9; d += 0.005) { y += Math.cos(turn(d)) * 0.005; z -= Math.sin(turn(d)) * 0.005 }
    done = s
    const a = turn(s), tip = t > 0.93 ? Math.sqrt(1 - ((t - 0.93) / 0.07) ** 2 * 0.75) : 1, chord = mix(from.chord, last, t ** 0.8) * tip
    return { le: [mix(from.le[0], back, t ** 1.25) - (1 - tip) * 0.2, y, z], chord, thick: mix(0.11, 0.09, t) * (0.35 + 0.65 * tip), up: [0, -Math.sin(a), -Math.cos(a)], s: from.s + s }
  })
}
/**
 * 투명한 덮개. 밖에서는 하늘이 비치는 검은 유리로 보인다. [앞, 뒤], 반너비와 높이로 정하고 z는 아래 테두리의 높이다.
 * bows는 틀이 도는 자리(앞에서 뒤로 0~1)와 굵기, color는 틀의 색이다. rise와 swell은 길이를 따라 높이와 너비가 변하는 비율이다.
 */
export function bubble({ x: [x0, x1], half, high, z, bows, color, rail = 0.03, rise = [[0, 0], [0.1, 0.4], [0.24, 0.8], [0.42, 1], [0.66, 0.93], [0.86, 0.6], [1, 0]], swell = [[0, 0.12], [0.12, 0.6], [0.3, 0.93], [0.5, 1], [0.78, 0.86], [1, 0.12]] }) {
  const h = curve(rise), w = curve(swell), hoop = (t, out = 0) => steps(22, k => { const a = k * Math.PI; return [mix(x0, x1, t), -Math.cos(a) * (half * w(t) + out), z - Math.sin(a) ** 0.9 * (high * h(t) + out)] })
  return [
    ...sheet('glass', steps(30, t => hoop(t)), { facing: [0, 0, -1] }),
    ...bows.flatMap(([t, r]) => pipe('part', hoop(t, 0.004), r, { seg: 8, color })),
    ...[-1, 1].flatMap(s => pipe('part', steps(26, t => [mix(x0, x1, t), s * (half * w(t) + 0.004), z]), rail, { seg: 8, color })),
    // 양쪽 테가 만나는 앞 끝
    ...pipe('part', [[x0 - 0.004, -half * w(0) - rail * 0.8, z], [x0 + rail * 0.3, 0, z], [x0 - 0.004, half * w(0) + rail * 0.8, z]], rail, { seg: 8, color }),
  ]
}
/** 앞뒤로 긴 통. 단면은 모서리가 둥근 네모이고 w는 반너비, up과 down은 중심에서 위아래의 높이다. 덮개, 바퀴집, 막대에 쓴다. */
export const barrel = (material, xs, { y = 0, z = 0, w, up, down = up, square = 2.3, seg = 28, color = null, uv = null, caps = true }) => {
  const k = 2 / square, at = v => typeof v === 'function' ? v : () => v, [mid, high] = [at(y), at(z)]
  return sheet(material, xs.map(x => Array.from({ length: seg }, (_, j) => { const a = j / seg * 2 * Math.PI - Math.PI, [s, c] = [Math.sin(a), Math.cos(a)]; return [x, mid(x) + w(x) * Math.sign(s) * Math.abs(s) ** k, high(x) - Math.sign(c) * Math.abs(c) ** k * (c > 0 ? up(x) : down(x))] })), { closed: true, caps, color, uv: uv && ((i, j) => uv(xs[i], j / seg * 360 - 180)) })
}
/** 얇은 안테나. way가 -1이면 위로 선다. */
export const blade = (x, z, h, way, color, y = 0) => foil('part', [[0, 0], [0.7, 0.05], [1, 0.12]].map(([t, back]) => ({ le: [x - back, y, z + way * h * t], chord: 0.2 - 0.09 * t, thick: 0.13, up: [0, 1, 0] })), { n: 5, color })
/** 앞전의 착륙등, 플랩을 받치는 덮개, 정전기를 빼는 가는 막대 */
export const underwing = (wingAt, { tracks, wicks, light, k = 1, color = rgb('#dfe4e5') }) => [
  ...tracks.flatMap(y => lathe('part', add(chordPoint(wingAt(y), 0.66), [0, 0, 0.09 * k]), [-1, 0, 0.1], steps(10, t => [mix(-0.42, 0.5, t) * k, 0.055 * k * Math.sin(Math.PI * t ** 0.7) ** 0.8]), { seg: 12, color })),
  ...wicks.flatMap(y => { const p = chordPoint(wingAt(y), 1); return pipe('part', [p, add(p, [-0.17, 0, 0.012])], 0.0045, { seg: 5, color: TONE.dark }) }),
  ...pad('lens', add(wingAt(light).le, [0.004, 0, 0.01]), [0.035 * k, 0.13 * k, 0.045 * k], 0.034 * k),
]
/** 프로펠러 엔진의 덮개. mouth는 아래쪽 흡입구 [x, 중심에서 아래로, 반너비, 반높이], stubs는 배기관의 길 [x, 옆, 아래]다. */
export function turboprop({ pick, near, uv, onPod }, { y, z, up, down, xs, mouth: [mx, mz, mw, mh], stubs, stubR = 0.082 }) {
  const around = pick(36, 12), k = stubR / 0.082
  if (!near) return barrel('skin', xs, { y, z, w: up, up, down, square: 2 / 0.9, seg: around, uv: (x, d) => uv(onPod(x, d)) })
  const lip = steps(27, t => { const a = t * 2 * Math.PI; return [mx, y + Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.75 * mw, z + mz + Math.sin(a) * mh] }).slice(0, -1)
  return [
    ...barrel('skin', xs, { y, z, w: up, up, down, square: 2 / 0.9, seg: around, uv: (x, d) => uv(onPod(x, d)) }),
    ...rim('metal', lip, [1, 0, 0], [[0.022, -0.02], [0.018, 0.02], [0.004, 0.03], [-0.008, 0.02], [-0.01, -0.02]].map(p => mul(p, k)), { color: TONE.steel }), ...sheet('rubber', [lip.map(p => add(p, [-0.004, 0, 0])), lip.map(() => [mx - 0.004, y, z + mz])], { closed: true, facing: [1, 0, 0] }),
    ...[-1, 1].flatMap(s => { const p = stubs.map(([a, b, c]) => [a, y + s * b, z + c]); return [...pipe('metal', p, t => stubR + 0.012 * k * t, { seg: 16, color: TONE.burnt, squash: 1.25, caps: false }), ...lathe('rubber', add(p.at(-1), [0.03 * k, 0, 0]), [-1, 0, 0], [[0, stubR + 0.008 * k], [0.001, 0.002]], { seg: 16 })] }),
  ]
}
/** 제트 엔진. 둥근 입술, 깃이 보이는 팬, 뒤로 좁아지는 배기구가 있다. x는 앞 끝, table은 [앞에서 잰 거리, 반지름]이다. 그림에서는 앞 끝이 0이고 뒤로 갈수록 작아진다. */
export function turbofan({ uv, onPod }, { x, y, z, table, fan = 22, nozzle = 0.32 }) {
  const r = curve(table), length = table.at(-1)[0], mouth = table[0][1], back = r(length), axis = [x, y, z]
  const xs = [0, 0.02, 0.05, ...steps(12, t => mix(0.1, 1, t ** 1.1) * length)]
  const depth = mouth * 0.85, inner = mouth * 0.92, hoop = ([d, r]) => Array.from({ length: 36 }, (_, j) => { const a = j / 18 * Math.PI; return [x - d, y + Math.sin(a) * r, z - Math.cos(a) * r] })
  return [
    ...barrel('skin', xs.map(d => x - d), { y, z, w: v => r(x - v), up: v => r(x - v), square: 2, seg: 30, caps: 'end', uv: (v, d) => uv(onPod(v - x, d)) }),
    // 반짝이는 입술과 안쪽 벽
    ...sheet('metal', [[0.075, r(0.075) + 0.006], [0.03, r(0.03) + 0.008], [0.004, mouth + 0.002], [-0.012, mouth * 0.965], [0.004, inner * 0.99], [0.06, inner * 0.97]].map(hoop), { closed: true, facing: [1, 0, 0], color: rgb('#d5dce0') }),
    ...sheet('part', [[0.06, inner * 0.97], [depth, inner * 0.96]].map(hoop), { closed: true, facing: [1, 0, 0], color: rgb('#9aa5ab') }),
    ...lathe('part', [x - depth, y, z], [1, 0, 0], [[-0.02, inner * 0.97], [0, 0.01]], { seg: 32, color: rgb('#15191c') }),
    ...Array.from({ length: fan }, (_, i) => { const a = i / fan * 2 * Math.PI, out = [0, Math.sin(a), -Math.cos(a)], turn = [0, Math.cos(a), Math.sin(a)]; return sheet('metal', steps(2, t => { const d = mix(0.24, 0.965, t) * inner, w = d * Math.PI / fan * 0.92, lean = mix(0.5, 1.1, t) * w; return [-1, 0, 1].map(s => add([x - depth + 0.05 - s * lean + 0.02 * s * s, y, z], add(mul(out, d), mul(turn, s * w)))) }), { facing: [1, 0, 0], color: rgb('#8d979d') }) }).flat(),
    ...lathe('part', [x - depth, y, z], [1, 0, 0], [[0, inner * 0.27], [inner * 0.16, inner * 0.24], [inner * 0.36, inner * 0.12], [inner * 0.42, 0.004]], { seg: 24, color: rgb('#2b3136') }),
    // 배기구
    ...lathe('metal', [x - length + 0.04, y, z], [-1, 0, 0], [[0, back * 0.985], [nozzle * 0.6, back * 0.9], [nozzle, back * 0.8], [nozzle, back * 0.76], [nozzle * 0.2, back * 0.8]], { seg: 32, color: TONE.burnt, caps: false }),
    ...lathe('rubber', [x - length - nozzle * 0.15, y, z], [-1, 0, 0], [[0, back * 0.86], [0.002, 0.003]], { seg: 28 }),
    ...lathe('metal', [x - length - nozzle * 0.1, y, z], [-1, 0, 0], [[0, back * 0.42], [nozzle * 0.9, back * 0.3], [nozzle * 1.7, 0.01]], { seg: 24, color: rgb('#5f564e') }),
  ]
}

/** 멀리서 보는 바퀴. 하늬 12의 크기만 쓴다. */
const farGears = (contacts, top) => contacts.map(({ id, positionM: [x, y, z], steers }) => { const r = steers ? 0.27 : 0.35; return { id, contact: [x, y, z], pivot: [x, y, top], parts: [...lathe('rubber', [0, -0.14, z - top - r], [0, 1, 0], [[0, r * 0.8], [0.04, r], [0.24, r], [0.28, r * 0.8]], { seg: 12 }), ...pipe('part', [[0, 0, -0.1], [0, 0, z - top - r]], 0.05, { seg: 6, color: TONE.pale })] } })
/**
 * 착륙 장치. 노드의 원점이 접히는 축이고, 완충 기둥이 눌리면 함께 올라간다. k는 하늬 12에 견준 크기다.
 * top은 접히는 축의 높이이고 앞과 옆이 다르면 { nose, main }으로 적는다. nose와 main은 바퀴를 다는 방법이다. fork는 하나, twin은 나란히 둘, bogie는 앞뒤로 두 쌍이다. door는 덮개의 색, flip은 덮개를 다는 쪽(바깥 1, 안 -1)이다.
 */
function gears(contacts, { top: tops, k = 1, nose: front = 'fork', main = 'twin', door, flip = 1 }) {
  const { pale: PALE, steel: STEEL, dark: DARK } = TONE
  return contacts.map(({ id, positionM: [x, y, z], steers: nose }) => {
    const r = (nose ? 0.27 : 0.35) * k, kind = nose ? front : main, side = Math.sign(y), top = nose ? tops.nose ?? tops : tops.main ?? tops, axle = z - top - r, parts = [], doors = rgb(door), round = kind === 'bogie' ? 24 : 36
    const wheel = (at, w, ahead = 0) => parts.push(
      ...lathe('rubber', [ahead, at - w, axle], [0, 1, 0], [[0, r * 0.6], [0.004, r * 0.8], [w * 0.3, r * 0.955], [w * 0.62, r * 0.995], [w * 0.8, r], [w * 0.84, r * 0.985], [w * 0.88, r], [w * 1.12, r], [w * 1.16, r * 0.985], [w * 1.2, r], [w * 1.38, r * 0.995], [w * 1.7, r * 0.955], [w * 2 - 0.004, r * 0.8], [w * 2, r * 0.6]], { seg: round }),
      ...(kind === 'bogie' ? [Math.sign(at)] : [-1, 1]).flatMap(s => [...lathe('part', [ahead, at + s * w * 0.72, axle], [0, s, 0], [[0, r * 0.61], [w * 0.2, r * 0.58], [w * 0.1, r * 0.44], [w * 0.16, r * 0.2], [w * 0.42, r * 0.15], [w * 0.46, 0.004]], { seg: round === 36 ? 28 : 20, color: PALE }), ...Array.from({ length: round / 6 }, (_, i) => { const a = i / round * 12 * Math.PI; return lathe('metal', [ahead + Math.cos(a) * r * 0.32, at + s * w * 0.8, axle + Math.sin(a) * r * 0.32], [0, s, 0], [[0, 0.014 * k], [0.016 * k, 0.013 * k], [0.017 * k, 0.002]], { seg: 6, color: STEEL }) }).flat()]))
    const link = (a, b, w) => parts.push(...pipe('part', [a, b], w * k, { seg: 8, color: PALE }))
    // 겉 기둥, 반짝이는 속 기둥, 비틀림을 막는 가위 모양 팔
    const barrel = Math.min(0.6, axle - 0.05)
    parts.push(...lathe('part', [0, 0, -0.12], [0, 0, 1], [[0, 0.07 * k], [barrel - 0.1, 0.07 * k], [barrel - 0.08, 0.082 * k], [barrel - 0.02, 0.082 * k], [barrel, 0.06 * k]], { seg: 18, color: PALE }), ...lathe('metal', [0, 0, barrel - 0.2], [0, 0, 1], [[0, 0.046 * k], [axle - barrel + 0.14, 0.046 * k]], { seg: 16, color: rgb('#eef1f3') }))
    if (axle > 0.62) { link([-0.09, 0, 0.42], [-0.2, 0, 0.55], 0.018); link([-0.2, 0, 0.55], [-0.06, 0, axle - 0.06], 0.018) }
    if (kind === 'fork') {
      const w = (nose ? 0.075 : 0.1) * k, legs = w + 0.04 * k, reach = Math.min(0.17 * k, axle * 0.3) + (nose ? 0 : 0.06 * k)
      for (const s of [-1, 1]) parts.push(...pad('part', [0, s * legs, axle - (nose ? 0.14 : 0.19) * k], [0.035 * k, 0.014 * k, reach], 0.012, { color: PALE }))
      parts.push(...pad('part', [0, 0, axle - (nose ? 0.31 : 0.42) * k], [0.05 * k, legs + 0.015 * k, 0.035 * k], 0.02, { color: PALE }), ...pipe('metal', [[0, -legs - 0.025 * k, axle], [0, legs + 0.025 * k, axle]], 0.022 * k, { seg: 10, color: STEEL }))
      wheel(0, w)
    } else for (const ahead of kind === 'bogie' ? [-1.12 * r, 1.12 * r] : [0]) {
      const out = (nose ? 0.105 : 0.135) * k, w = (nose ? 0.06 : 0.078) * k
      parts.push(...pipe('metal', [[ahead, -out - 0.065 * k, axle], [ahead, out + 0.065 * k, axle]], 0.03 * k, { seg: 12, color: STEEL }))
      if (!nose) parts.push(...lathe('metal', [ahead, -0.05 * k, axle], [0, 1, 0], [[0, r * 0.5], [0.1 * k, r * 0.5]], { seg: 24, color: rgb('#8b8f92') }), ...pad('part', [ahead - 0.13 * k, 0, axle], [0.04 * k, 0.05 * k, 0.07 * k], 0.02, { color: DARK }))
      wheel(-out, w, ahead); wheel(out, w, ahead)
    }
    if (kind === 'bogie') parts.push(...pipe('part', [[-1.12 * r, 0, axle], [1.12 * r, 0, axle]], 0.055 * k, { seg: 12, color: PALE }))
    if (nose) {
      link([0.05, 0, 0.25], [0.42 * k, 0, -0.1], 0.026)
      const [lx, lz] = [0.07 * k, Math.min(0.36, axle * 0.45)]
      parts.push(...lathe('part', [lx, 0, lz], [1, 0, 0], [[0, 0.03], [0.03, 0.065], [0.075, 0.07]], { seg: 16, color: DARK, caps: false }), ...lathe('lens', [lx + 0.07, 0, lz], [1, 0, 0], [[0, 0.067], [0.012, 0.05], [0.016, 0.004]], { seg: 16 }))
      for (const s of [-1, 1]) parts.push(...pad('part', [0.05, s * 0.19 * k, Math.min(0.44, axle * 0.55)], [0.36 * k, 0.008, Math.min(0.11 * k, axle * 0.3)], 0.007, { color: doors }))
    } else {
      link([0.05, 0, 0.3], [0.5 * k, 0, -0.06], 0.03); link([0, -side * 0.05, 0.3], [0, -side * 0.42 * k, -0.02], 0.026)
      parts.push(...pipe('part', [[-0.075 * k, 0.02, 0], [-0.1 * k, 0.03, Math.min(0.4, axle * 0.6)], [-0.16 * k, 0.03, Math.min(0.62, axle * 0.85)], [-0.1 * k, 0.03, axle - 0.04]], 0.008, { seg: 6, color: DARK }))
      parts.push(...pad('part', [0, flip * side * 0.36 * k, 0.2], [0.42 * k, 0.01, 0.24 * k], 0.009, { color: doors }), ...pipe('part', [[0, flip * side * 0.06, 0.24], [0, flip * side * 0.35 * k, 0.22]], 0.014, { seg: 6, color: PALE }))
    }
    return { id, contact: [x, y, z], pivot: [x, y, top], parts }
  })
}

// ── 조립

/**
 * 기종의 정의로 외관 GLB를 쓴다. detail이 far면 멀리서 보는 주변 항공기용으로 면과 그림을 줄인다.
 * sheet: 그림의 자리, base: 바탕색, girth(x): 동체 반지름, paint(붓): 도장
 * hull(x, deg), stations(pick): 동체, wing: { at, root, inner, outer, n, flap, aileron, end(pick) }, tail: { at, root, tip, n, round, elevator, hinge }
 * fin: { at, from, to, n, cap(pick), extra, rudder, post, twin }, props: { at, …propeller }, gear, parts(도구): 나머지 부품
 */
export async function airframe(toGl, note, design, spec, detail = 'near') {
  const near = detail === 'near', pick = (a, b) => near ? a : b, plan = design.sheet, { onHull, onWing, onTail, onFin, onPod } = mapping(plan)
  const b = brush(plan, design.base, design.girth)
  design.paint(b)
  const [paint, matter] = await Promise.all(near ? [worn(b.a.color(), SHEET, design.dirt ?? 0.2).then(v => jpeg(v, 86)), png(b.a.matter())] : [sharp(b.a.color()).resize(512).png().toBuffer().then(v => jpeg(v, 80)), png(svg(8, 8, `<rect width="8" height="8" fill="${orm(0.35)}"/>`))])
  const model = createModel({
    skin: { color: '#ffffff', rough: 1, metal: 1, orm: matter, jpeg: paint },
    part: { color: '#ffffff', rough: 0.5 }, metal: { color: '#ffffff', rough: 0.28, metal: 0.95 }, rubber: { color: '#ffffff', rough: 0.92 }, lens: { color: '#ffffff', rough: 0.06, metal: 0.5, glow: '#5a5a50' },
    red: { color: '#ffffff', rough: 0.15, glow: '#d02a1c' }, green: { color: '#ffffff', rough: 0.15, glow: '#12b45e' }, white: { color: '#ffffff', rough: 0.15, glow: '#ffffff' }, disc: { color: '#aebbc2', alpha: 0.12, rough: 1, twoSided: true },
    ...design.glass ? { glass: { color: '#ffffff', rough: 0.05, metal: 0.35 } } : {},
  }, toGl, note, { compact: true })
  // 엔진 덮개의 글자는 뒤집은 쪽에서도 바로 읽혀야 하므로 안팎의 그림을 맞바꾼다.
  const POD = plan.pod, inPod = (u, v) => u > POD.x / SHEET && u < (POD.x + POD.w) / SHEET && v > POD.y / SHEET, opposite = parts => mirrored(parts).map(g => ({ ...g, uvs: g.uvs.map(([u, v]) => inPod(u, v) ? [u, (2 * POD.y + POD.h) / SHEET - v] : [u, v]) }))
  // 재질의 종류가 늘면 셰이더를 준비하느라 비행 화면이 늦게 열린다. 색은 재질이 아니라 꼭짓점에 적어 종류를 줄인다.
  const TINT = { rubber: rgb('#25282a'), lens: rgb('#dfe9ee'), red: rgb('#c8281e'), green: rgb('#12a05a'), white: rgb('#ffffff'), glass: rgb('#101b23') }
  const smooth = parts => finish(parts.map(g => TINT[g.material] && !g.colors.length ? { ...g, colors: g.positions.map(() => TINT[g.material]) } : g)), both = parts => [...parts, ...opposite(parts)]
  const ball = (material, at, r, long = 1) => lathe(material, at, [1, 0, 0], steps(pick(8, 3), t => [-Math.cos(t * Math.PI) * r * long, Math.sin(t * Math.PI) * r]), { seg: pick(12, 6) })
  const { wing: W, tail: T, fin: F, hull } = design

  const seg = pick(56, 18), xs = design.stations(pick)
  const body = sheet('skin', xs.map(x => Array.from({ length: seg }, (_, j) => hull(x, j / seg * 360 - 180))), { closed: true, caps: true, uv: (i, j) => uv(onHull(xs[i], j / seg * 360 - 180)) })

  // 오른쪽 날개
  const sections = [W.root, ...steps(pick(...W.n), t => mix(W.inner, W.outer, t))].map(W.at), end = W.end(pick), wingUv = list => (side, i, f) => uv(onWing(side, list[i].s, f * list[i].chord)), n = pick(14, 5)
  const strip = (a, c, m) => steps(m, t => W.at(mix(a, c, t)))
  const wing = [...foil('skin', sections, { to: 0.74, uv: wingUv(sections), n, caps: [false, false] }), ...foil('skin', end, { uv: wingUv(end), n, caps: [true, true] })]
  for (const [a, c] of [[W.root, W.flap[0] - 0.02], [W.flap[1] + 0.02, W.aileron[0] - 0.02], [W.aileron[1] + 0.02, W.outer]]) if (c - a > 0.03) { const s = strip(a, c, 1); wing.push(...foil('skin', s, { from: 0.7, uv: wingUv(s), n: 5 })) }

  // 꼬리
  const tailSections = steps(pick(...T.n), t => T.at(mix(T.root, T.tip, t))), rounding = pick(T.round, []), tailUv = list => (side, i, f) => uv(onTail(side, list[i].s, f * list[i].chord))
  const tail = [...foil('skin', tailSections, { to: 0.66, uv: tailUv(tailSections), n: pick(12, 5), caps: [false, true] }), ...near && rounding.length ? foil('skin', [T.at(T.tip), ...rounding], { uv: tailUv([T.at(T.tip), ...rounding]), n: 12 }) : []]
  const elevatorSections = steps(pick(5, 1), t => T.at(mix(...T.elevator, t))), elevator = foil('skin', elevatorSections, { from: 0.68, uv: tailUv(elevatorSections), n: pick(6, 3) })
  const finSections = steps(pick(...F.n), t => F.at(mix(F.from, F.to, t))), finUv = list => (_side, i, f) => uv(onFin(list[i].le[0] - f * list[i].chord, list[i].le[2])), cap = F.cap(pick)
  const fin = [...foil('skin', finSections, { to: 0.68, uv: finUv(finSections), n: pick(12, 5), caps: [false, false] }), ...foil('skin', cap, { uv: finUv(cap), n: pick(12, 5) }), ...near ? (F.extra ?? []).flatMap(list => foil('skin', list, { uv: finUv(list), n: 10, caps: [false, false] })) : []]
  const rudderSections = steps(pick(7, 1), t => F.at(mix(...F.rudder, t))), rudder = foil('skin', rudderSections, { from: 0.7, uv: finUv(rudderSections), n: pick(6, 3) })

  const kit = { near, pick, ball, both, hull, uv, onHull, onWing, onFin, onPod, end }, extra = design.parts(kit)
  // 그늘은 움직이지 않는 자세에서 한 번 구한다. 좌우가 같으므로 오른쪽만 구해 뒤집는다.
  const flap = strip(...W.flap, pick(9, 2)), aileron = strip(...W.aileron, pick(8, 2))
  const moving = { FLAP: foil('skin', flap, { from: 0.76, uv: wingUv(flap), n: pick(6, 3) }), AILERON: foil('skin', aileron, { from: 0.76, uv: wingUv(aileron), n: pick(6, 3) }) }
  const upright = { fin: smooth(fin), rudder: smooth(rudder) }
  const right = { wing: smooth([...wing, ...extra.wing]), tail: smooth(tail), FLAP: smooth(moving.FLAP), AILERON: smooth(moving.AILERON), ...F.twin ? upright : {} }, center = { body: smooth([...body, ...extra.body]), ...F.twin ? {} : upright, elevator: smooth(both(elevator)), ...extra.center ? { center: smooth(extra.center) } : {} }
  const blocked = occluder([...both(Object.values(right).flat()), ...Object.values(center).flat()])
  for (const parts of [...Object.values(right), ...Object.values(center)]) shade(parts.filter(g => !['red', 'green', 'white', 'lens', 'glass'].includes(g.material)), blocked, { reach: 2.2, floor: 0.2, gap: 0.01 })

  // 두 번째 축을 경첩에 맞춰 회전축이 날개를 따라가게 한다.
  model.node('FUSELAGE', center.body)
  for (const [name, parts, s] of [['FLAP', right.FLAP, flap], ['AILERON', right.AILERON, aileron]]) for (const [side, tag] of [[-1, 'L'], [1, 'R']]) {
    const flip = p => [p[0], p[1] * side, p[2]], pivot = flip(chordPoint(s[0], 0.76)), across = unit(mul(sub(flip(chordPoint(s.at(-1), 0.76)), pivot), side)), down = unit(cross([1, 0, 0], across)), basis = [cross(across, down), across, down]
    model.node(`${name}_${tag}`, turned(side > 0 ? parts : mirrored(parts), pivot, basis), { pivot, basis })
  }
  model.node('ELEVATOR', center.elevator.map(g => ({ ...g, positions: g.positions.map(p => sub(p, T.hinge)) })), { pivot: T.hinge })
  for (const side of F.twin ? [-1, 1] : [1]) {
    const flip = p => [p[0], p[1] * side, p[2]], [post, top] = F.post.map(z => flip(chordPoint(F.at(z), 0.7))), down = unit(sub(post, top)), across = F.twin ? unit(cross(down, [1, 0, 0])) : [0, 1, 0], basis = [unit(cross(across, down)), across, down]
    model.node(F.twin && side > 0 ? 'RUDDER_R' : 'RUDDER', turned(side > 0 ? upright.rudder : mirrored(upright.rudder), post, basis), { pivot: post, basis })
  }
  const lamps = extra.lamps
  model.node('AIRFRAME', [...both(right.wing), ...both(right.tail), ...F.twin ? both(upright.fin) : upright.fin, ...center.center ?? [], ...smooth([...lamps.L, ...lamps.R])])
  // 번쩍이는 등은 장면이 켜고 끈다.
  model.node('STROBE', smooth(extra.strobe))
  model.node('BEACON', smooth(extra.beacon))
  if (design.props) for (const [side, tag] of [[-1, 'L'], [1, 'R']]) { const [x, y, z] = design.props.at; model.node(`PROP_${tag}`, smooth(propeller(pick, design.props)), { pivot: [x, side * y, z] }) }

  for (const g of near ? gears(spec.gearContacts, design.gear) : farGears(spec.gearContacts, design.gear.top)) {
    const parts = smooth(g.parts), own = near && occluder(parts)
    if (own) shade(parts, own, { reach: 0.4, floor: 0.3 })
    model.node(`GEAR_${g.id}`, parts, { pivot: g.pivot }); model.node(`CONTACT_${g.id}`, [], { pivot: g.contact })
  }
  model.write(`${design.id}-${near ? 'exterior' : 'far'}`)
}
