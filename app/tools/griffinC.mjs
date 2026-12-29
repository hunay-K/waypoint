// 그리핀 C. 날개에서 뻗은 막대 둘이 꼬리를 받치고 엔진은 날개 위에 있는 지원기. 깃털 무늬와 눈에 잘 띄는 연두 띠를 둘렀다. 모양과 도장은 모두 지어낸 것이며 실제 기종이나 기관의 표식을 따르지 않는다. 무장과 이를 다는 자리는 없다.
import { airframe, area, barrel, blade, bubble, closing, hullOf, line, pack, straight, TONE, turbofan, underwing, winglet } from './airframe.mjs'
import { between, buildCockpit, rolledHood, STEEL, tub } from './cockpit.mjs'
import { curve, DEG, foil, grains, lathe, letters, lettersWidth, pad, pipe, rim, steps } from './craft.mjs'
import { add, mix, rgb } from './glb.mjs'

const PEARL = '#efebf5', VIOLET = '#9b70e2', PLUM = '#453462', LILAC = '#cbb5f0', LIME = '#d6ec4e', GREY = '#d8d3e2'

const shape = {
  roof: curve([[7.2, 0.32], [7.12, 0.12], [6.85, -0.06], [6.3, -0.2], [5.7, -0.3], [5, -0.42], [4, -0.6], [3, -0.75], [2, -0.88], [0.5, -0.94], [-1, -0.9], [-2.4, -0.78], [-3.6, -0.62], [-4.2, -0.5]]),
  belly: curve([[7.2, 0.48], [7.12, 0.67], [6.85, 0.82], [6.2, 0.96], [5, 1.06], [3, 1.1], [0, 1.1], [-1.2, 1.01], [-2.4, 0.68], [-3.6, 0.06], [-4.2, -0.3]]),
  half: curve([[7.2, 0.05], [7.12, 0.25], [6.85, 0.44], [6.2, 0.65], [5, 0.84], [3.4, 0.95], [0, 0.96], [-1.6, 0.82], [-3, 0.47], [-4.2, 0.09]]),
  waist: curve([[7.2, 0.4], [5, 0.25], [2, 0.1], [0, 0.1], [-2.4, -0.05], [-4.2, -0.4]]),
}
const hull = hullOf(shape, 2.4), girth = x => (shape.half(x) + (shape.belly(x) - shape.roof(x)) / 2) / 2, RISE = Math.atan2(0.8, 8.05), BOOM = 2.35
const wingAt = straight([1.9, 0.7, 0.3, 3.2, 0.16], [1.1, 8.75, -0.5, 1.9, 0.13]), tailAt = straight([-6.05, 0.01, -2.7, 1.3, 0.1], [-6.05, 2.9, -2.7, 1.3, 0.1]), finAt = straight([-4.95, BOOM, -0.25, 2.35, 0.09], [-5.95, BOOM, -2.85, 1.42, 0.08])
/** 막대의 중심 높이와 굵기 */
const boomZ = curve([[2.35, 0.2], [0.6, 0.18], [-1.5, 0.08], [-4, -0.12], [-7.3, -0.38]]), boomR = curve([[2.35, 0.02], [2.15, 0.15], [1.6, 0.27], [0.6, 0.34], [-0.8, 0.34], [-2.5, 0.27], [-5, 0.2], [-7, 0.13], [-7.3, 0.05]])
/** 엔진 덮개의 그림이 막대 그림의 뒤에 놓이는 자리 */
const COWL = -7.6

function paint(b) {
  const { a, both, box, seam, rivets, onHull, onWing, onTail, onFin, onPod } = b
  /**
   * 깃털 하나. from에서 to까지의 가운데 줄과 너비를 겉면의 좌표로 받아 on으로 옮긴다. 뒤 끝이 둥글고 가운데 심이 있다.
   */
  const feather = (on, [p0, q0], [p1, q1], wide, fill, edge = PEARL) => {
    const at = (t, s) => { const w = wide * Math.min(1, 0.55 + t * 0.9) * Math.sqrt(1 - Math.max(0, (t - 0.72) / 0.28) ** 2) * s, d = Math.hypot(p1 - p0, q1 - q0); return on(mix(p0, p1, t) + (q1 - q0) / d * w, mix(q0, q1, t) - (p1 - p0) / d * w) }
    const d = area([...steps(16, t => at(t, 1)), ...steps(16, t => at(1 - t, -1))])
    a.put(d, { fill, stroke: edge, width: 2, rough: 0.28 })
    a.put(line([at(0.05, 0), at(0.93, 0)]), { stroke: edge, width: 1.3, opacity: 0.7, rough: 0.3 })
  }
  // 배, 부리처럼 뾰족한 기수
  both(s => a.put(area([...steps(60, t => onHull(mix(7.4, -4.4, t), curve([[7.4, 140], [5, 132], [2, 124], [-4.4, 104]])(mix(7.4, -4.4, t)), s)), onHull(-4.4, 180, s), onHull(7.4, 180, s)]), { fill: PLUM, rough: 0.3 }))
  a.put(area([onHull(7.4, -180), ...steps(72, t => { const d = mix(-180, 180, t), k = Math.abs(d); return onHull(k < 100 ? mix(6.72, 6.02, (k / 100) ** 1.6) : mix(6.02, 6.6, ((k - 100) / 80) ** 0.7), d) }), onHull(7.4, 180)]), { fill: PLUM, rough: 0.3 })
  // 등과 옆구리의 깃털. 뒤에서 앞으로 겹쳐 올리고 앞으로 갈수록 옅어진다.
  a.put(area([onHull(-0.4, -180), onHull(-0.4, 180), onHull(-4.5, 180), onHull(-4.5, -180)]), { fill: PLUM, rough: 0.3 })
  const tones = ['#e2d6f6', LILAC, '#b496ea', VIOLET, '#7f57c4', '#5f4292', PLUM]
  for (let i = 15; i >= 0; i--) { const x = 2.6 - i * 0.44, fill = tones[Math.min(6, Math.floor(i / 2.1))]; for (let j = -9; j <= 9; j++) { const d = (j + (i % 2) * 0.5) * 20; if (Math.abs(d) <= 176) feather((p, q) => onHull(p, q / (girth(p) * DEG)), [x, d * DEG * girth(x)], [x - 0.98, d * DEG * girth(x - 0.98)], 0.2, fill, i > 9 ? '#8a6cc0' : PEARL) } }
  // 눈에 잘 띄는 띠
  const band = (x0, x1, fill, lean = 0.35) => a.put(area([...steps(60, t => { const d = mix(-180, 180, t); return onHull(x0 - lean * Math.abs(d) / 90, d) }), ...steps(60, t => { const d = mix(180, -180, t); return onHull(x1 - lean * Math.abs(d) / 90, d) })]), { fill, rough: 0.27 })
  band(2.98, 2.5, PLUM); band(2.9, 2.58, LIME)
  a.put(area([...steps(12, t => onHull(mix(6.5, 5.6, t), mix(16, 36, t ** 0.7), 1)), ...steps(12, t => onHull(mix(5.6, 6.5, t), mix(36, 16, t ** 1.4), -1))]), { fill: '#2b2536', rough: 0.92 })

  for (const x of [6.6, 5.9, 5.1, 4.3, 3.5, 1.9, 1.1, 0.3, -0.5, -1.3, -2.1, -2.9]) b.ring(x, x < 6.5)
  for (const deg of [40, 92, 134]) b.stringer(deg, 5.8, -3.6)
  both(s => {
    // 옆으로 미는 문과 둥근 창
    b.hatch(1.5, 86, 1.15, 1.15, s, 14); b.window(1.5, 74, 0.44, 0.44, s, 0, 1.5); a.put(box(0.45, 58, 1, 0.045, 2, s), { fill: '#7c7788', rough: 0.4, metal: 0.7 }); a.put(box(1.98, 92, 0.05, 0.14, 2, s), { fill: '#7c7788', rough: 0.3, metal: 0.8 })
    b.hatch(5.5, 112, 0.6, 0.36, s, 10); b.hatch(4, 118, 0.7, 0.36, s, 10)
    // 뒤로 갈라지는 짐문
    seam(line(steps(20, t => onHull(mix(-1.5, -4.1, t), mix(150, 60, t ** 0.6), s))), 2.4)
  })
  b.write('GRIFFIN C', 4.35, 88, 0.21, PLUM, 5)

  // 날개: 앞전 뒤로 겹겹이 늘어선 깃
  b.plain(onWing, 9.8, 3.3, PEARL, GREY)
  b.surface(onWing, wingAt, 0.72, 8.2, side => {
    const at = (y, f) => onWing(side, wingAt(y).s, f * wingAt(y).chord), quill = (y, f0, f1, wide, fill, sweep = 0.12) => { const w = wingAt(y), c = w.chord; feather((p, q) => onWing(side, p, q), [w.s, f0 * c], [w.s + sweep, f1 * c], wide, fill) }
    for (let y = 8.05; y > 2.9; y -= 0.36) quill(y, 0.4, 0.965, 0.2, y > 6.6 ? PLUM : y > 5.2 ? '#7f57c4' : y > 4 ? VIOLET : '#b496ea')
    for (let y = 8.1; y > 2.8; y -= 0.3) quill(y, 0.27, 0.6, 0.165, y > 6.4 ? '#7f57c4' : y > 4.6 ? VIOLET : LILAC, 0.07)
    for (let y = 8.1; y > 2.8; y -= 0.25) quill(y, 0.12, 0.36, 0.135, y > 6 ? '#b496ea' : '#e2d6f6', 0.04)
    // 끝의 연두 띠
    for (const [y0, y1, fill] of [[8.02, 8.5, PLUM], [8.1, 8.42, LIME], [8.5, 11, VIOLET]]) a.put(area([[y0, 0], [y1, 0], [y1, 1.03], [y0, 1.03]].map(([y, f]) => at(y, f))), { fill, rough: 0.28 })
    for (const [y, f] of side > 0 ? [[3.1, 0.3], [5.6, 0.3]] : [[1.4, 0.42], [3.4, 0.42], [5, 0.42], [6.6, 0.42]]) b.spot(side, wingAt(y), f, 7, { fill: '#d2dbe1', stroke: '#8b969c', width: 1.6, rough: 0.3, metal: 0.6 })
    if (side > 0) a.put(area([[0.95, 0.16], [2, 0.16], [2, 0.7], [0.95, 0.7]].map(([y, f]) => at(y, f))), { fill: '#6d6880', stroke: '#30303b', width: 2.4, rough: 0.96 })
  }, { gap: 0.9, boot: '#2b2536' })
  b.plain(onTail, 3.2, 1.4, PEARL, GREY, 0.34)
  b.surface(onTail, tailAt, 0.05, 2.75, side => { for (const [s0, s1, fill] of [[2.32, 2.42, PLUM], [2.42, 2.66, LIME], [2.66, 3.4, VIOLET]]) a.put(area([onTail(side, s0, 0), onTail(side, s1, 0), onTail(side, s1, 1.4), onTail(side, s0, 1.4)]), { fill, rough: 0.28 }) }, { gap: 0.6, boot: '#2b2536' })

  // 수직꼬리: 뿌리 앞에서 위로 펼친 깃
  a.put(area([onFin(-4.6, -3.1), onFin(-7.7, -3.1), onFin(-7.7, 0.1), onFin(-4.6, 0.1)]), { fill: VIOLET, rough: 0.28 })
  for (const [i, fill] of [PLUM, '#5f4292', '#7f57c4', VIOLET, '#b496ea', LILAC, '#e2d6f6'].entries()) { const k = mix(16, 84, i / 6) * DEG; feather(onFin, [-4.9, 0.05], [-4.9 - Math.cos(k) * mix(2.75, 3.1, i / 6), 0.05 - Math.sin(k) * mix(2.5, 3.0, i / 6)], 0.3, fill) }
  const edge = steps(20, t => finAt(mix(-0.3, -2.8, t)))
  a.put(area([...edge.map(s => onFin(s.le[0] + 0.05, s.le[2])), ...[...edge].reverse().map(s => onFin(s.le[0] - 0.05 * s.chord, s.le[2]))]), { fill: '#2b2536', rough: 0.78 })
  for (const f of [0.28, 0.5]) { seam(line(edge.map(s => onFin(s.le[0] - f * s.chord, s.le[2]))), 1.1); rivets(line(edge.map(s => onFin(s.le[0] - (f + 0.014) * s.chord, s.le[2])))) }

  // 막대와 엔진 덮개. 한 그림의 앞뒤에 나누어 놓는다.
  const strip = (x0, x1, d0, d1) => area([onPod(x0, d0), onPod(x1, d0), onPod(x1, d1), onPod(x0, d1)])
  a.put(strip(2.5, COWL + 0.14, -180, 180), { fill: PEARL, rough: 0.3 }); a.put(strip(2.5, 1.3, -180, 180), { fill: PLUM, rough: 0.3 })
  for (const s of [1, -1]) a.put(strip(1.3, COWL + 0.14, s * 122, s * 180), { fill: PLUM, rough: 0.3 })
  for (let i = 5; i >= 0; i--) for (let j = -4; j <= 4; j++) { const x = -5.05 - i * 0.34, d = (j + (i % 2) * 0.5) * 42; feather((p, q) => onPod(p, q), [x, d], [x - 0.6, d], 24, tones[Math.min(6, 1 + i)]) }
  a.put(strip(-1.62, -2.18, -180, 180), { fill: PLUM, rough: 0.28 }); a.put(strip(-1.7, -2.1, -180, 180), { fill: LIME, rough: 0.27 })
  for (const x of [0.6, -0.5, -1.5, -2.6, -3.7, -4.8, -5.9]) { seam(line([onPod(x, -180), onPod(x, 180)]), 1.2); rivets(line([onPod(x - 0.03, -180), onPod(x - 0.03, 180)])) }
  const word = (text, x, deg, h, turn, width, stroke) => { for (const s of [1, -1]) { const long = lettersWidth(text) * h; a.put(letters(text, (u, v) => s < 0 ? onPod(x - u * h, -(deg + v * turn)) : onPod(x - long + u * h, deg + v * turn)).d, { stroke, width, rough: 0.3 }) } }
  word('WAYPOINT', -2.45, 62, 0.21, 44, 5, PLUM); word('WP-GC1', -4.22, 64, 0.15, 40, 3.6, PLUM)
  const cowl = (x0, x1, d0, d1) => strip(COWL + x0, COWL + x1, d0, d1)
  a.put(cowl(0.12, -3.2, -180, 180), { fill: PEARL, rough: 0.28 }); a.put(cowl(-1.95, -3.2, -180, 180), { fill: VIOLET, rough: 0.3 }); a.put(cowl(-1.68, -1.98, -180, 180), { fill: PLUM }); a.put(cowl(-1.74, -1.9, -180, 180), { fill: LIME, rough: 0.27 })
  for (const s of [1, -1]) a.put(cowl(0.12, -1.68, s * 128, s * 180), { fill: PLUM, rough: 0.28 })
  for (const x of [-0.3, -1.05]) { seam(line([onPod(COWL + x, -180), onPod(COWL + x, 180)]), 1.2); rivets(line([onPod(COWL + x - 0.03, -180), onPod(COWL + x - 0.03, 180)])) }
}

function parts(kit) {
  const { ball, both, end, uv, onPod } = kit, violet = rgb(VIOLET), plum = rgb(PLUM), pearl = rgb(PEARL), left = p => [p[0], -p[1], p[2]], xs = (x0, x1, n) => steps(n, t => mix(x0, x1, (1 - Math.cos(t * Math.PI)) / 2))
  const w = wingAt(1.45), engine = turbofan({ ...kit, onPod: (d, deg) => onPod(COWL + d, deg) }, { x: 2.2, y: 1.45, z: -1.1, table: [[0, 0.42], [0.1, 0.468], [0.45, 0.52], [1.2, 0.52], [2.1, 0.42], [2.7, 0.33]], fan: 20, nozzle: 0.36 })
  const pylon = foil('part', [[1.55, 2.3, -0.66, 0.1], [1.5, 2.3, -0.5, 0.1], [w.le[0] - 0.12, 2.5, -0.12, 0.11], [w.le[0] - 0.05, 2.7, 0.12, 0.13]].map(([x, chord, z, thick]) => ({ le: [x, 1.45, z], chord, thick, up: [0, 1, 0] })), { n: 10, color: plum })
  const boom = barrel('skin', xs(2.35, -7.3, 28), { y: BOOM, z: boomZ, w: boomR, up: boomR, square: 2.3, seg: 26, uv: (x, d) => uv(onPod(x, d)) })
  const knee = end[Math.round(end.length * 0.3)].le, tip = end.at(-3), lamp = add(knee, [0.02, 0, 0]), top = finAt(-2.85)
  return {
    body: [
      // 굵은 테를 두른 둥근 덮개
      ...bubble({ x: [6, 1.95], half: 0.66, high: 0.92, z: -0.36, bows: [[0.23, 0.045], [0.49, 0.04], [0.74, 0.04]], color: violet, rail: 0.05 }),
      ...blade(1.2, -0.94, 0.3, -1, pearl), ...blade(-0.7, -0.92, 0.24, -1, pearl), ...blade(3.4, 1.08, 0.12, 1, plum),
      // 기수 아래의 탐조등
      ...lathe('part', [6.02, 0, 0.94], [1, 0, 0.22], [[-0.1, 0.05], [0, 0.12], [0.08, 0.135], [0.1, 0.13]], { seg: 24, color: TONE.dark, caps: false }), ...lathe('lens', [6.11, 0, 0.96], [1, 0, 0.22], [[0, 0.128], [0.02, 0.1], [0.03, 0.004]], { seg: 20 }),
      ...both(pipe('metal', [hull(6.35, 76), add(hull(6.35, 76), [0.02, 0.09, 0]), add(hull(6.35, 76), [0.28, 0.1, 0])], t => 0.014 - 0.005 * t, { seg: 8, color: STEEL })),
      // 옆문의 발판
      ...both(pad('part', [1.5, 0.98, 0.72], [0.5, 0.09, 0.018], 0.014, { n: 2, color: TONE.dark })),
      ...pad('lens', [-3.98, 0, -0.42], [0.05, 0.05, 0.04], 0.03),
    ],
    wing: [...underwing(wingAt, { tracks: [3.3, 5.1, 6.6], wicks: [5.4, 6.4, 7.4, 8.1], light: 3.7, k: 0.95, color: pearl }), ...engine, ...pylon, ...boom],
    lamps: { L: ball('red', left(lamp), 0.036, 2), R: ball('green', lamp, 0.036, 2) },
    strobe: [...both(ball('white', add(tip.le, [-tip.chord - 0.02, 0, 0]), 0.045)), ...both(ball('white', [-7.32, BOOM, -0.38], 0.045))],
    beacon: [...both(ball('red', add(top.le, [-0.6, 0, -0.14]), 0.055)), ...ball('red', [0.4, 0, 1.12], 0.06)],
  }
}

export const exterior = (toGl, note, spec) => airframe(toGl, note, {
  id: 'griffinC', base: PEARL, girth, hull, paint, parts, glass: true, dirt: 0.14,
  sheet: pack({ hull: [7.35, 11.7, 6.2], wing: [9.1, 3.3], tail: [3.05, 1.4], fin: [-4.7, -3.05, 2.9, 3], pod: [2.5, 13.15, 2.5] }),
  stations: pick => [...steps(16, t => 7.2 - 1.1 * t ** 1.7), ...steps(14, t => mix(6, 2.4, t)), ...steps(26, t => mix(2.1, -4.2, t))],
  wing: { at: wingAt, root: 0.7, inner: 1, outer: 8.3, n: [12, 4], flap: [2.78, 5.02], aileron: [5.2, 7.98], end: () => winglet(wingAt, { bend: 8.3, arc: 0.45, high: 0.35, end: 66 * DEG, chord: 0.75, back: 0.45, rise: RISE, n: 14 }) },
  tail: { at: tailAt, root: 0.01, tip: 2.78, n: [7, 2], round: closing(tailAt, 2.78, 0.12), elevator: [0.03, 2.2], hinge: [-6.96, 0, -2.7] },
  fin: { twin: true, at: finAt, from: -0.2, to: -2.82, n: [9, 3], cap: () => closing(finAt, -2.82, -0.1), rudder: [-0.52, -2.56], post: [-0.5, -2.56] },
  gear: { top: { nose: 0.62, main: 0.32 }, k: 1.233, nose: 'twin', main: 'fork', door: PLUM },
}, spec)

// ── 조종석. 회보라 판과 누빈 벽, 굵은 테의 둥근 덮개
const tone = { hide: rgb('#5a4874'), ink: rgb('#1e1b26'), plate: rgb('#6b6582'), pale: rgb('#b7b0c8'), frame: rgb('#8c82ab'), kick: rgb('#565069'), cloth: rgb('#9a86c4'), carpet: rgb('#3f3a4c'), accent: '#c08dff' }
const HI = rgb('#cfe64c')
const room = tub({
  bows: [[1.1, 0.34, 0.44, 0.032], [-0.32, 0.02, 0.54, 0.03], [-1.72, -0.06, 0.38, 0.026]], beams: [[-40, 0.02], [40, 0.02]], ledge: 0.24, sill: [0.18, 0.052, 0.036], console: 0.43,
  extras: [
    // 벽에 꽂아 둔 손전등과 덮개를 여닫는 손잡이
    ...lathe('part', [0.4, 0.776, 0.31], [-1, 0, 0], [[0, 0.024], [0.006, 0.027], [0.04, 0.026], [0.055, 0.018], [0.17, 0.017], [0.178, 0.013]], { seg: 24, color: HI }), ...lathe('gloss', [0.4005, 0.776, 0.31], [1, 0, 0], [[0, 0.0235], [0.002, 0.001]], { seg: 20, color: rgb('#eef0e2') }), ...[0.32, 0.25].flatMap(x => pad('metal', [x, 0.79, 0.31], [0.006, 0.03, 0.026], 0.004, { n: 2, color: STEEL })),
    ...[-1, 1].flatMap(s => pipe('part', steps(18, t => { const c = Math.cos(t * Math.PI), h = Math.sin(t * Math.PI) ** 0.45; return [-0.02 + 0.13 * Math.sign(c) * Math.abs(c) ** 0.6, s * (0.8 - 0.04 * h), 0.15 - 0.065 * h] }), 0.013, { seg: 10, color: HI })),
  ],
})
/** 한 손이나 두 손으로 쥐는 둥근 고리 */
const stick = ({ INK, AMBER }) => {
  const [cx, cz, r] = [-0.02, -0.108, 0.036], ring = (from, to, n) => steps(n, t => { const a = mix(from, to, t) * DEG; return [cx - 0.004 * Math.cos(a), Math.sin(a) * r * 1.12, cz - Math.cos(a) * r] })
  return [
    ...pipe('metal', [[0, 0, 0.04], [-0.006, 0, -0.02], [-0.016, 0, -0.072]], 0.0105, { seg: 14, color: STEEL }), ...lathe('part', [0, 0, 0.05], [0, 0, -1], steps(20, t => [t * 0.05, mix(0.047, 0.013, t ** 0.8) * (1 + 0.08 * Math.cos(t * Math.PI * 9))]), { seg: 24, color: INK }),
    ...pipe('part', ring(-180, 180, 30), 0.0088, { seg: 14, color: INK, caps: false }), ...[-90, 90].flatMap(a => pipe('gloss', ring(a - 26, a + 26, 10), 0.0098, { seg: 14, color: AMBER })),
    ...rim('metal', steps(19, t => { const a = t * 2 * Math.PI; return [-0.0165 + Math.cos(a) * 0.0135, Math.sin(a) * 0.0135, -0.068] }).slice(0, -1), [0, 0, -1], [[-0.002, -0.004], [0.003, -0.003], [0.003, 0.003], [-0.002, 0.004]], { color: STEEL }),
  ]
}
export const cockpit = (toGl, note, layout) => buildCockpit(toGl, note, layout, {
  id: 'griffinC', name: 'GRIFFIN C', plaque: 0.952, wallM: 0.85, teeth: 12, padRough: 0.72, tone,
  art: { base: '#6b6582', seam: '#272331', glint: '#a49dbd', groove: '#2f2a3b', mark: '#f6f2fb', tick: '#dcd5e8', hot: '#e3cdff', plaque: '#d6ec4e', plaqueInk: '#2b2536' },
  grain: { leather: grains.suede, weave: grains.quilt, powder: grains.powder }, hood: rolledHood({ stitch: '#cdb6f2', thick: 0.021 }), dividers: between([['GEAR', 'FLAP'], ['FLAP', 'POWER'], ['TRIM', 'BRAKE'], ['BRAKE', 'LIGHT']]),
  room: kit => room({ ...kit, halfWidthM: 0.85 }), stick,
  // 손가락을 거는 턱이 있는 넓은 깃 모양 레버
  controls: ({ levers, stem, INK, AMBER }) => ({ POWER: levers.flatMap(y => [...stem(y), ...pad('part', [-0.021, y, 0.001], [0.0105, 0.0142, 0.0125], 0.0085, { color: INK }), ...pad('part', [-0.03, y, -0.0085], [0.0075, 0.0142, 0.0036], 0.0034, { color: INK }), ...pad('gloss', [-0.0318, y, 0.004], [0.0006, 0.0018, 0.0062], 0.0005, { n: 2, color: AMBER })]) }),
})
