// 아틀라스 B. 꼬리에 커다란 지구본을 두른 엔진 넷의 대형기. 모양과 도장은 모두 지어낸 것이며 실제 기종이나 군의 표식을 따르지 않는다. 무장과 이를 싣는 자리는 없다.
import { airframe, area, barrel, blade, closing, hullOf, line, pack, straight, TONE, turbofan, underwing, winglet } from './airframe.mjs'
import { between, buildCockpit, cabin, rolledHood, seat, STEEL } from './cockpit.mjs'
import { boxMapped, curve, DEG, foil, grains, lathe, letters, lettersWidth, pad, pipe, steps } from './craft.mjs'
import { add, mix, rgb, unit } from './glb.mjs'

const BONE = '#eef1ea', SAGE = '#8dba9d', DEEP = '#365446', MINT = '#cde2d2', GREY = '#d3dad4'

const shape = {
  roof: curve([[11.5, 0.33], [11.38, 0.1], [11, -0.16], [10.4, -0.4], [9.85, -0.58], [9.35, -0.98], [8.9, -1.24], [8.3, -1.4], [7.2, -1.47], [5, -1.49], [-3, -1.49], [-6, -1.51], [-9, -1.53], [-11, -1.5]]),
  belly: curve([[11.5, 0.47], [11.38, 0.7], [11, 0.94], [10.2, 1.18], [8.8, 1.34], [7, 1.4], [-3, 1.4], [-4.4, 1.28], [-6.5, 0.7], [-9, -0.42], [-11, -1.3]]),
  half: curve([[11.5, 0.05], [11.38, 0.32], [11, 0.63], [10.3, 0.93], [9.5, 1.17], [8.6, 1.34], [7.2, 1.43], [-3, 1.43], [-6, 1.12], [-8.6, 0.58], [-11, 0.09]]),
  waist: curve([[11.5, 0.4], [9, 0.12], [7, 0], [-3, 0], [-6.5, -0.45], [-11, -1.4]]),
}
const hull = hullOf(shape), girth = x => (shape.half(x) + (shape.belly(x) - shape.roof(x)) / 2) / 2, RISE = Math.atan2(1.65, 14.4)
const wingAt = straight([3, 1.1, 0.45, 5, 0.14], [-1.6, 15.5, -1.2, 1.9, 0.1]), tailAt = straight([-7.6, 0.3, -0.9, 3, 0.1], [-8.95, 5.4, -1.2, 1.5, 0.09]), finAt = straight([-6, 0, -1.1, 4.3, 0.1], [-9.1, 0, -5.4, 2.2, 0.09])
const ENGINES = [[2.95, 5.2, 0.84], [1.65, 9.2, 0.36]]
/** 옆에서 본 지구본. 동체와 수직꼬리에 한 장으로 걸친다. */
const GLOBE = { x: -9.6, z: -2.5, r: 4.9, tilt: 24 * DEG }

function paint(b) {
  const { a, both, box, seam, rivets, onHull, onWing, onTail, onFin, onPod } = b
  /** 옆에서 본 높이 z를 동체의 각도로 바꾼다. 지붕보다 높으면 꼭대기, 배보다 낮으면 바닥이다. */
  const degAt = (x, z) => { let [lo, hi] = [0, 180]; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (hull(x, m)[2] < z) lo = m; else hi = m } return lo }
  const rear = x => Math.max(-11.2, Math.min(11.6, x)), dot = (lat, lon) => { const [y, s, c] = [Math.sin(lat), Math.cos(lat) * Math.sin(lon), Math.cos(lat) * Math.cos(lon)], { r, tilt } = GLOBE; return c < 0 ? null : [GLOBE.x - (s * Math.cos(tilt) - y * Math.sin(tilt)) * r, GLOBE.z - (y * Math.cos(tilt) + s * Math.sin(tilt)) * r] }
  /** 지구본 위의 길을 동체와 수직꼬리에 함께 긋는다. */
  const trace = (points, style) => {
    let run = []
    const flush = () => { if (run.length > 1) { const on = run.filter(([x, z]) => x > -11.1 && z > shape.roof(rear(x)) - 0.02 && z < shape.belly(rear(x)) + 0.02); if (on.length > 1) both(s => a.put(line(on.map(([x, z]) => onHull(x, degAt(x, z), s))), style)); a.put(line(run.map(([x, z]) => onFin(x, z))), style) } run = [] }
    for (const p of points) p ? run.push(p) : flush()
    flush()
  }
  // 배와 옆줄. 옆줄은 지구본의 위선이 앞으로 뻗은 것이다.
  both(s => { a.put(area([...steps(60, t => onHull(mix(11.7, -11.2, t), curve([[11.7, 118], [10.5, 112], [8, 122], [-3, 122], [-11.2, 100]])(mix(11.7, -11.2, t)), s)), onHull(-11.2, 180, s), onHull(11.7, 180, s)]), { fill: DEEP, rough: 0.3 })
    for (const [d, w, fill, x0] of [[114, 3.2, SAGE, 9.4], [106, 2, SAGE, 7.4], [99.5, 1.2, MINT, 5]]) a.put(area([onHull(x0, d, s), ...steps(30, t => onHull(mix(x0 - 0.8, -8, t), d - w * Math.min(1, t * 4), s)), ...steps(30, t => onHull(mix(-8, x0 - 0.8, t), d + w * Math.min(1, (1 - t) * 4), s))]), { fill, rough: 0.28 }) })
  // 지구본의 바탕. 동체에서는 앞 가장자리의 활을 따라 뒤를 모두 칠한다.
  const limb = grow => steps(80, t => { const k = mix(-88, 88, t) * DEG; return [GLOBE.x + Math.cos(k) * (GLOBE.r + grow), GLOBE.z + Math.sin(k) * (GLOBE.r + grow)] })
  for (const [grow, fill] of [[0.34, MINT], [0.16, DEEP], [0, SAGE]]) {
    const on = limb(grow).filter(([x, z]) => z > shape.roof(x) && z < shape.belly(x)), [first, last] = [on[0], on.at(-1)]
    both(s => a.put(area([onHull(first[0], 0, s), ...on.map(([x, z]) => onHull(x, degAt(x, z), s)), onHull(last[0], 180, s), onHull(-11.4, 180, s), onHull(-11.4, 0, s)]), { fill, rough: 0.28 }))
    a.put(area([...limb(grow).map(p => onFin(...p)), onFin(-14, GLOBE.z + GLOBE.r + grow), onFin(-14, GLOBE.z - GLOBE.r - grow)]), { fill, rough: 0.28 })
  }
  // 경선과 위선
  const grid = { stroke: '#f3f8f1', width: 3.4, rough: 0.28 }
  for (let lat = -75; lat <= 75; lat += 15) trace(steps(120, t => dot(lat * DEG, mix(-90, 90, t) * DEG)), lat ? grid : { ...grid, width: 6 })
  for (let lon = -90; lon <= 90; lon += 18) trace(steps(120, t => dot(mix(-90, 90, t) * DEG, lon * DEG)), grid)

  // 조종실의 유리. 가운데 좁은 창과 양옆의 넓은 창
  a.put(area([...steps(10, t => onHull(mix(10.7, 9.86, t), mix(20, 40, t), 1)), ...steps(10, t => onHull(mix(9.86, 10.7, t), mix(40, 20, t), -1))]), { fill: '#29332f', rough: 0.92 })
  both(s => { b.pane([[9.78, 14.5], [9.44, 50], [8.86, 42], [9.0, 12.5]], s); b.pane([[9.3, 55], [8.72, 62], [8.44, 48], [8.76, 46]], s); b.pane([[8.56, 62.5], [7.95, 64], [7.95, 49.5], [8.3, 49]], s, 0.9) })
  b.pane([[9.83, -7.5], [9.83, 7.5], [9.04, 6.5], [9.04, -6.5]], 1)

  for (const x of [10.9, 7.55, 6.6, 5.6, 4.6, 3.6, 2.6, 1.6, 0.6, -0.4, -1.4, -2.4, -3.4, -4.5, -5.7, -7, -8.3, -9.5]) b.ring(x, x < 10.8)
  for (const deg of [26, 60, 97, 140]) b.stringer(deg, 7.4, -9.4)
  both(s => {
    b.hatch(6.75, 82, 0.74, 1.42, s, 14); b.window(6.75, 66, 0.16, 0.24, s, 0, 0.7); a.put(box(6.5, 84, 0.12, 0.05, 2, s), { fill: '#7c878d', rough: 0.3, metal: 0.8 })
    // 뒤쪽의 넓은 짐문
    b.hatch(-3.05, 86, 1.9, 1.5, s, 16); a.put(box(-3.05, 49, 1.7, 0.05, 2, s), { fill: '#7c878d', rough: 0.4, metal: 0.7 })
    for (const x of [5.55, 4.75, -0.5, -1.3]) b.window(x, 87, 0.26, 0.36, s, x === 4.75 ? 0.4 : 0)
    b.hatch(9.4, 118, 0.6, 0.4, s); b.hatch(3.4, 128, 0.8, 0.5, s)
    a.put(area([onHull(2.52, 36, s), onHull(2.42, 36, s), onHull(2.42, 94, s), onHull(2.52, 94, s)]), { fill: '#b6402e' })
  })
  b.write('ATLAS B', 4.6, 51, 0.46, DEEP, 7.5); b.write('WAYPOINT', 0.3, 52, 0.38, DEEP, 6); b.write('WP-AB1', -6.6, 58, 0.34, '#f6faf4', 6)

  b.plain(onWing, 17, 5.4, '#e6ebe5', GREY)
  b.surface(onWing, wingAt, 1.1, 14.6, side => {
    // 날개 끝으로 갈수록 촘촘해지는 위선
    for (const [y, w, fill] of [[10.6, 0.1, MINT], [11.7, 0.16, MINT], [12.7, 0.24, SAGE], [13.6, 0.4, SAGE], [14.35, 3, SAGE]]) { const s0 = wingAt(y).s; a.put(area([onWing(side, s0, 0), onWing(side, s0 + w, 0), onWing(side, s0 + w, 5), onWing(side, s0, 5)]), { fill, rough: 0.28 }) }
    const spot = side > 0 ? [[3.4, 0.32], [7.2, 0.32], [11.2, 0.32]] : [[2.4, 0.4], [4, 0.4], [6.6, 0.4], [8, 0.4], [10.4, 0.4], [12, 0.4]]
    for (const [y, f] of spot) b.spot(side, wingAt(y), f, 6, { fill: '#d2dbe1', stroke: '#8b969c', width: 1.6, rough: 0.3, metal: 0.6 })
    if (side > 0) { for (const [y0, y1] of [[2.2, 4.4], [6, 8.4]]) a.put(area([[y0, 0.63], [y1, 0.63], [y1, 0.73], [y0, 0.73]].map(([y, f]) => onWing(side, wingAt(y).s, f * wingAt(y).chord))), { stroke: '#7f8a86', width: 2, rough: 0.6 }); a.put(area([[1.2, 0.16], [2, 0.16], [2, 0.6], [1.2, 0.6]].map(([y, f]) => onWing(side, wingAt(y).s, f * wingAt(y).chord))), { fill: '#6b7771', stroke: '#30373b', width: 2, rough: 0.96 }) }
  }, { gap: 1.1, boot: '#aab4b2' })
  b.plain(onTail, 5.8, 3.4, '#e6ebe5', GREY, 0.34)
  b.surface(onTail, tailAt, 0.4, 5.1, side => { for (const [s0, w, fill] of [[3.3, 0.1, MINT], [3.9, 0.2, SAGE], [4.4, 2, SAGE]]) a.put(area([onTail(side, s0, 0), onTail(side, s0 + w, 0), onTail(side, s0 + w, 3.4), onTail(side, s0, 3.4)]), { fill, rough: 0.28 }) }, { gap: 0.9, boot: '#aab4b2' })

  const edge = steps(20, t => finAt(mix(-1.4, -5.3, t)))
  a.put(area([...edge.map(s => onFin(s.le[0] + 0.05, s.le[2])), ...[...edge].reverse().map(s => onFin(s.le[0] - 0.045 * s.chord, s.le[2]))]), { fill: '#aab4b2', rough: 0.4, metal: 0.4 })
  for (const f of [0.28, 0.5]) { seam(line(edge.map(s => onFin(s.le[0] - f * s.chord, s.le[2]))), 1.1); rivets(line(edge.map(s => onFin(s.le[0] - (f + 0.012) * s.chord, s.le[2])))) }

  // 엔진 덮개
  const band = (x0, x1, d0, d1) => area([onPod(x0, d0), onPod(x1, d0), onPod(x1, d1), onPod(x0, d1)])
  a.put(band(0.3, -4, -180, 180), { fill: BONE, rough: 0.28 }); a.put(band(-2.55, -4, -180, 180), { fill: SAGE, rough: 0.3 }); a.put(band(-2.42, -2.5, -180, 180), { fill: DEEP })
  for (const s of [1, -1]) {
    a.put(band(0.3, -2.42, s * 126, s * 180), { fill: DEEP, rough: 0.28 })
    for (const [d, w, fill] of [[119, 2.4, SAGE], [111, 1.4, MINT]]) a.put(band(-0.2, -2.42, s * (d - w), s * (d + w)), { fill, rough: 0.28 })
    const h = 0.34, long = lettersWidth('ATLAS') * h; a.put(letters('ATLAS', (u, v) => s < 0 ? onPod(-0.5 - u * h, -(62 + v * 27)) : onPod(-0.5 - long + u * h, 62 + v * 27)).d, { stroke: DEEP, width: 4.5, rough: 0.3 })
    b.a.put(line([onPod(-0.35, s * 20), onPod(-2.3, s * 20)]), { stroke: '#7f8a86', width: 1.6 })
  }
  for (const x of [-0.3, -1.3, -2.4]) { seam(line([onPod(x, -180), onPod(x, 180)]), 1.2); rivets(line([onPod(x - 0.04, -180), onPod(x - 0.04, 180)])) }
}

function parts(kit) {
  const { ball, both, end } = kit, bone = rgb(BONE), sage = rgb(SAGE), deep = rgb(DEEP), left = p => [p[0], -p[1], p[2]], xs = (x0, x1, n) => steps(n, t => mix(x0, x1, (1 - Math.cos(t * Math.PI)) / 2))
  const engines = ENGINES.flatMap(([x, y, z]) => {
    const w = wingAt(y), roof = z - 0.62
    return [
      ...turbofan(kit, { x, y, z, table: [[0, 0.6], [0.12, 0.655], [0.6, 0.71], [1.5, 0.71], [2.5, 0.6], [3.05, 0.47]], fan: 24, nozzle: 0.42 }),
      // 엔진을 매단 기둥
      ...foil('part', [[x - 0.62, 3.1, roof + 0.06, 0.09], [x - 0.75, 3, roof - 0.06, 0.09], [w.le[0] + 0.3, 2.9, w.le[2] + 0.2, 0.1], [w.le[0] - 0.4, 2.2, w.le[2] - 0.02, 0.1]].map(([le, chord, h, thick]) => ({ le: [le, y, h], chord, thick, up: [0, 1, 0] })), { n: 10, color: bone }),
    ]
  })
  const knee = end[Math.round(end.length * 0.3)].le, tip = end.at(-3), lamp = add(knee, [0.02, 0, 0])
  return {
    body: [
      // 날개와 동체를 잇는 배 덮개
      ...barrel('part', xs(4.3, -3.6, 20), { z: 0.72, w: curve([[4.3, 0.05], [3.6, 0.95], [2.6, 1.5], [0, 1.68], [-1.6, 1.5], [-2.8, 0.9], [-3.6, 0.05]]), up: () => 0.4, down: curve([[4.3, 0.1], [3.4, 0.6], [2, 0.76], [-1.6, 0.76], [-3.6, 0.1]]), square: 3, seg: 28, color: deep }),
      ...blade(6.2, -1.48, 0.4, -1, TONE.pale), ...blade(4.2, -1.49, 0.32, -1, TONE.pale), ...blade(-3.8, -1.5, 0.36, -1, TONE.pale), ...blade(5.2, 1.38, 0.12, 1, TONE.pale),
      // 등 위의 통신 덮개
      ...barrel('part', xs(2.3, 0.1, 14), { z: -1.44, w: curve([[2.3, 0.03], [1.8, 0.34], [1, 0.42], [0.1, 0.03]]), up: curve([[2.3, 0.02], [1.7, 0.28], [1.1, 0.32], [0.1, 0.02]]), down: () => 0.1, color: bone }),
      ...both([...pipe('metal', [hull(10.1, 82), add(hull(10.1, 82), [0.02, 0.1, 0]), add(hull(10.1, 82), [0.34, 0.12, 0])], t => 0.02 - 0.007 * t, { seg: 8, color: STEEL }), ...lathe('metal', add(hull(9.85, 98), [0, -0.01, 0]), [0, 1, 0], [[0, 0.06], [0.02, 0.055], [0.022, 0.002]], { seg: 18, color: STEEL })]),
      ...both(pipe('part', [hull(9.8, 30), hull(9.55, 26), hull(9.12, 15)].map(p => add(p, [0.03, 0, -0.03])), 0.013, { seg: 6, color: TONE.dark })),
      ...lathe('metal', [-10.9, 0, -1.41], [-1, 0, 0], [[0, 0.1], [0.12, 0.085], [0.13, 0.065], [0.04, 0.07]], { seg: 18, color: TONE.burnt, caps: false }),
    ],
    wing: [...underwing(wingAt, { tracks: [2.5, 4.3, 6.4, 8], wicks: [10.4, 11.6, 12.8, 14], light: 3.2, k: 1.7, color: bone }), ...engines],
    lamps: { L: ball('red', left(lamp), 0.055, 2), R: ball('green', lamp, 0.055, 2) },
    strobe: [...both(ball('white', add(tip.le, [-tip.chord - 0.03, 0, 0]), 0.065)), ...ball('white', [-11.08, 0, -1.6], 0.06)],
    beacon: [...ball('red', [-1.9, 0, -1.52], 0.09), ...ball('red', [0.6, 0, 1.5], 0.085)],
  }
}

export const exterior = (toGl, note, spec) => airframe(toGl, note, {
  id: 'atlasB', base: BONE, girth, hull, paint, parts,
  sheet: pack({ hull: [11.7, 22.9, 8.9], wing: [16.1, 5.1], tail: [5.35, 3.1], fin: [-3.2, -5.6, 8.4, 4.8], pod: [0.08, 3.3, 4.2] }),
  stations: pick => [...steps(16, t => 11.5 - 1.6 * t ** 1.7), ...steps(14, t => mix(9.84, 7.4, t)), ...steps(26, t => mix(6.8, -11, t))],
  wing: { at: wingAt, root: 1.1, inner: 1.6, outer: 14.6, n: [12, 4], flap: [1.8, 8.9], aileron: [9.3, 14.4], end: () => winglet(wingAt, { bend: 14.6, arc: 0.9, high: 0.9, end: 72 * DEG, chord: 0.62, back: -2.5, rise: RISE, n: 14 }) },
  tail: { at: tailAt, root: 0.3, tip: 5.15, n: [8, 2], round: closing(tailAt, 5.15, 0.25), elevator: [0.62, 5.05], hinge: [-9.84, 0, -1] },
  fin: { at: finAt, from: -1.2, to: -5.3, n: [12, 3], cap: () => closing(finAt, -5.3, -0.12), rudder: [-1.75, -5.15], post: [-1.7, -5.2], extra: [[-1.42, -1.7, -2.05, -2.45].map((z, i) => ({ le: [mix(-3.5, finAt(-2.45).le[0], (i / 3) ** 0.8), 0, z], chord: mix(4.2, 1.1, i / 3), thick: mix(0.06, 0.1, i / 3), up: [0, 1, 0] }))] },
  gear: { top: { nose: 1, main: 0.42 }, k: 1.71, nose: 'twin', main: 'bogie', door: DEEP },
}, spec)

// ── 조종석. 쑥색 판과 베이지 벽의 넓은 방, 뿔처럼 솟은 조종간
const tone = { hide: rgb('#a07a52'), ink: rgb('#1d2522'), plate: rgb('#667a63'), pale: rgb('#d6ccb6'), frame: rgb('#c2bba6'), kick: rgb('#7d8172'), cloth: rgb('#d9cfb8'), carpet: rgb('#55604f'), accent: '#9fd0b0' }
const side = s => [[[4.5, s * 1.12, -0.474], [4.79, s * 0.164, -0.474], [4.2, s * 0.158, -1.31], [3.98, s * 1, -1.27]], unit([-0.8, -s * 0.12, 0.58]), 0.06]
const room = cabin({
  windows: [side(-1), side(1), [[[4.8, -0.1, -0.474], [4.8, 0.1, -0.474], [4.21, 0.095, -1.31], [4.21, -0.095, -1.31]], unit([-0.82, 0, 0.57]), 0.04]], post: 0, skylight: [3.5, 3.05, 0.42, 0.86],
  sides: [[[[4.36, 1.165, -0.47], [3.6, 1.17, -0.47], [3.6, 1.07, -1.26], [3.92, 1.05, -1.26]], unit([0, -1, 0.13]), 0.06], [[[3.44, 1.17, -0.47], [2.95, 1.175, -0.47], [2.95, 1.075, -1.26], [3.44, 1.07, -1.26]], unit([0, -1, 0.13]), 0.06]],
  pillars: [[[4.47, 1.17, -0.44], [4.2, 1.12, -0.9], [3.93, 1.06, -1.36]], [[3.52, 1.2, -0.42], [3.52, 1.15, -0.9], [3.52, 1.09, -1.34]]],
  // 양쪽 팔걸이가 달린 넓은 의자
  seats: (t, y) => [...seat(t, y, 0), ...boxMapped(pad('leather', [3.33, y + Math.sign(y) * 0.31, -0.02], [0.2, 0.035, 0.03], 0.028, { color: t.hide }), 0.075)],
  // 자리 옆의 서류 가방
  loose: [...boxMapped([...pad('leather', [2.78, 0.02, 0.27], [0.12, 0.2, 0.15], 0.03, { n: 2, color: rgb('#6b4a32') }), ...pad('leather', [2.78, 0.02, 0.15], [0.126, 0.206, 0.05], 0.03, { n: 2, color: rgb('#7a553a') })], 0.075), ...[-1, 1].flatMap(s => pad('metal', [2.908, 0.02 + s * 0.09, 0.2], [0.004, 0.016, 0.022], 0.003, { n: 2, color: STEEL })), ...pipe('part', [[2.78, -0.05, 0.1], [2.78, -0.04, 0.066], [2.78, 0.08, 0.066], [2.78, 0.09, 0.1]], 0.009, { seg: 8, color: rgb('#4d3524') })],
  // 뒷벽에 접어 둔 보조 의자
  extras: [...boxMapped([...pad('leather', [2.15, 0.76, -0.42], [0.035, 0.19, 0.24], 0.03, { n: 2, color: tone.hide }), ...pad('leather', [2.19, 0.76, -0.12], [0.03, 0.19, 0.17], 0.028, { n: 2, color: tone.hide })], 0.075), ...[-1, 1].flatMap(s => pipe('metal', [[2.13, 0.76 + s * 0.17, -0.7], [2.13, 0.76 + s * 0.17, 0.12]], 0.011, { seg: 8, color: STEEL }))],
})
/** 뿌리에서 갈라져 바깥으로 휘어 오르는 두 뿔 */
const stick = ({ INK, AMBER }) => {
  const horn = s => pipe('part', steps(20, t => { const a = t * 200 * DEG - 60 * DEG; return [-0.03 - 0.022 * Math.sin(t * Math.PI * 0.9), s * (0.018 + 0.038 * (Math.sin(a) + Math.sin(60 * DEG)) + 0.012 * t), -0.094 - 0.07 * t ** 0.9 - 0.004 * Math.cos(a)] }), t => 0.0128 - 0.0052 * t ** 1.6, { seg: 14, color: rgb('#d9ccb0') })
  return [
    ...pipe('metal', [[0, 0, 0.04], [-0.006, 0, -0.03], [-0.02, 0, -0.09]], 0.012, { seg: 14, color: rgb('#8f9a92') }), ...lathe('part', [0, 0, 0.05], [0, 0, -1], steps(20, t => [t * 0.06, mix(0.048, 0.015, t ** 0.8) * (1 + 0.08 * Math.cos(t * Math.PI * 10))]), { seg: 26, color: INK }),
    ...[-1, 1].flatMap(horn),
    ...lathe('part', [-0.022, 0, -0.092], [-1, 0, 0.12], [[-0.012, 0.024], [0.014, 0.0235], [0.02, 0.019], [0.021, 0.001]], { seg: 28, color: INK }), ...lathe('gloss', [-0.0428, 0, -0.0895], [-1, 0, 0.12], [[0, 0.0145], [0.0008, 0.001]], { seg: 24, color: AMBER }),
  ]
}
export const cockpit = (toGl, note, layout) => buildCockpit(toGl, note, layout, {
  id: 'atlasB', name: 'ATLAS B', plaque: 0.496, wallM: 1.18 * 1.5 / 1.17, levers: [-0.0225, -0.0075, 0.0075, 0.0225], dark: [[1.13, 1.42], [1.45, 1.74], [1.77, 2.06]], teeth: 22, tone,
  art: { base: '#667a63', seam: '#28332a', glint: '#a0b39b', groove: '#2d382e', mark: '#f5f3e6', tick: '#dfe5d6', hot: '#d6f7c9', plaque: '#e2d9c2', plaqueInk: '#2b3a32' },
  grain: { leather: grains.leather, weave: grains.weave, powder: grains.powder }, hood: rolledHood({ stitch: '#e6d3ac' }), dividers: between([['TRIM', 'FLAP'], ['FLAP', 'POWER'], ['POWER', 'BRAKE'], ['BRAKE', 'LIGHT'], ['LIGHT', 'GEAR']]),
  room: kit => room({ ...kit, halfWidthM: 1.5 }), stick,
  // 엔진 넷에 하나씩. 바깥 둘은 끝이 밝아 손으로 가려 잡는다.
  controls: ({ levers, stem, INK, AMBER }) => ({ POWER: levers.flatMap((y, i) => [...stem(y, 0.003), ...pad('part', [-0.022, y, 0], [0.011, 0.0064, 0.0115], 0.0058, { color: INK }), ...pad('gloss', [-0.0331, y, i % 3 ? 0 : -0.004], [0.0006, 0.0042, i % 3 ? 0.0014 : 0.0034], 0.0005, { n: 2, color: AMBER })]) }),
})
