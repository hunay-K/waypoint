// 벡터 F. 앞을 가리키는 화살 무늬를 겹겹이 두른 빠른 제트기. 모양과 도장은 모두 지어낸 것이며 실제 기종이나 군의 표식을 따르지 않는다. 무장과 이를 다는 자리는 없다.
import { airframe, area, barrel, blade, bubble, closing, hullOf, line, pack, straight, TONE, underwing } from './airframe.mjs'
import { between, buildCockpit, rolledHood, STEEL, tub } from './cockpit.mjs'
import { boxMapped, curve, DEG, foil, grains, lathe, letters, lettersWidth, pad, pipe, placed, rim, sheet, steps } from './craft.mjs'
import { add, mix, rgb, unit } from './glb.mjs'

const SILVER = '#dfe4e7', AMBER = '#f2ae2e', STRAW = '#f8d98c', COAL = '#37414a', GREY = '#c9d1d6'

const shape = {
  roof: curve([[7.4, 0.375], [7.2, 0.29], [6.6, 0.14], [5.8, -0.02], [5.1, -0.15], [4.4, -0.28], [3.4, -0.46], [2.5, -0.62], [1.9, -0.72], [0.8, -0.78], [-1, -0.76], [-3, -0.7], [-5, -0.64], [-6.6, -0.6]]),
  belly: curve([[7.4, 0.425], [7.2, 0.49], [6.5, 0.61], [5.5, 0.71], [4, 0.78], [2, 0.8], [-2, 0.8], [-4, 0.68], [-5.6, 0.4], [-6.6, 0.24]]),
  half: curve([[7.4, 0.025], [7.2, 0.1], [6.5, 0.27], [5.5, 0.43], [4.4, 0.55], [3, 0.65], [1, 0.74], [-2, 0.78], [-4, 0.72], [-5.6, 0.54], [-6.6, 0.425]]),
  waist: curve([[7.4, 0.4], [5.5, 0.3], [3, 0.12], [0, 0], [-3, -0.05], [-6.6, -0.18]]),
}
const hull = hullOf(shape, 2.35), girth = x => (shape.half(x) + (shape.belly(x) - shape.roof(x)) / 2) / 2
const wingAt = straight([1.9, 0.7, 0, 4.2, 0.06], [-1.6, 4.75, -0.2, 1.5, 0.05]), tailAt = straight([-4.3, 0.5, -0.1, 2, 0.06], [-5.2, 2.6, -0.12, 1, 0.05]), finAt = straight([-2.9, 0.72, -0.5, 2.5, 0.07], [-4.7, 1.3, -2.7, 1.1, 0.06])
// 옆구리를 따라 붙은 흡입구 덮개의 중심과 크기
const side = { y: curve([[3, 0.93], [1.5, 0.89], [-1, 0.8], [-3.5, 0.62], [-5.4, 0.48]]), z: curve([[3, 0.08], [0, 0.02], [-5.4, -0.12]]), w: curve([[3, 0.265], [2.5, 0.31], [1, 0.38], [-1.5, 0.4], [-3.5, 0.3], [-5.4, 0.04]]), up: curve([[3, 0.36], [2.4, 0.41], [0.8, 0.46], [-1.5, 0.45], [-3.5, 0.33], [-5.4, 0.05]]) }
const sideAt = (x, deg) => { const [s, c] = [Math.sin(deg * DEG), Math.cos(deg * DEG)]; return [x, side.y(x) + side.w(x) * Math.sign(s) * Math.abs(s) ** 0.625, side.z(x) - side.up(x) * Math.sign(c) * Math.abs(c) ** 0.625] }
/** 화살 띠 [앞, 뒤, 색]. 날개 앞전과 나란한 평면으로 잘라 동체, 흡입구 덮개와 날개에서 한 줄로 이어진다. */
const ARROWS = [[2.5, 1.95, AMBER], [1.83, 1.7, COAL], [1.4, 1.22, STRAW], [0.55, -0.35, AMBER], [-0.6, -0.8, COAL], [-1.55, -1.75, STRAW], [-2.4, -9, AMBER]], SWEEP = 3.5 / 4.05
/** x0에서 시작한 평면이 겉면의 deg 자리에서 만나는 x */
const swept = (surface, x0, deg) => { let x = x0; for (let i = 0; i < 4; i++) { const [, y, z] = surface(x, deg); x = x0 - SWEEP * Math.abs(y) - 0.55 * (z + 0.75) } return x }

function paint(b) {
  const { a, both, box, seam, rivets, onHull, onWing, onTail, onFin, onPod } = b
  const chevron = (on, surface, x0, x1, fill) => a.put(area([...steps(90, t => { const d = mix(-180, 180, t); return on(swept(surface, x0, d), d) }), ...steps(90, t => { const d = mix(180, -180, t); return on(swept(surface, x1, d), d) })]), { fill, rough: 0.27 })
  for (const [x0, x1, fill] of ARROWS) chevron(onHull, hull, x0, x1, fill)
  // 노란 기수와 이어지는 가는 화살 둘
  a.put(area([onHull(7.6, -180), ...steps(60, t => { const d = mix(-180, 180, t); return onHull(6.35 - 0.75 * (Math.abs(d) / 90), d) }), onHull(7.6, 180)]), { fill: AMBER, rough: 0.27 })
  for (const [x0, w, fill] of [[6.18, 0.1, COAL], [5.95, 0.05, STRAW]]) a.put(area([...steps(60, t => { const d = mix(-180, 180, t); return onHull(x0 - 0.75 * (Math.abs(d) / 90), d) }), ...steps(60, t => { const d = mix(180, -180, t); return onHull(x0 - w - 0.75 * (Math.abs(d) / 90), d) })]), { fill, rough: 0.27 })
  // 눈부심을 막는 검은 면
  a.put(area([...steps(12, t => onHull(mix(6.9, 5.05, t), mix(16, 44, t ** 0.7), 1)), ...steps(12, t => onHull(mix(5.05, 6.9, t), mix(44, 16, t ** 1.4), -1))]), { fill: '#262d32', rough: 0.92 })
  // 배기구 앞의 그을린 금속
  a.put(area([onHull(-5.9, -180), onHull(-5.9, 180), onHull(-6.8, 180), onHull(-6.8, -180)]), { fill: '#7b7c79', rough: 0.4, metal: 0.85 })
  for (const x of [-5.92, -6.24]) seam(line(steps(40, t => onHull(x, mix(-180, 180, t)))), 2)

  for (const x of [6.9, 5.7, 4.9, 2.2, 1.4, 0.6, -0.3, -1.2, -2.1, -3, -3.9, -4.8, -5.5]) b.ring(x, x < 6.8)
  for (const deg of [28, 88, 138]) b.stringer(deg, 5.4, -5.8)
  both(s => { b.hatch(4.75, 118, 0.62, 0.36, s, 10); b.hatch(3.4, 128, 0.7, 0.32, s, 10); b.hatch(-3.4, 118, 0.6, 0.34, s, 10) })
  // 등 위의 감속판
  a.put(area([onHull(-1.15, -24), onHull(-1.15, 24), onHull(-2.35, 24), onHull(-2.5, 0), onHull(-2.35, -24)]), { stroke: '#55606a', width: 3, rough: 0.7 }); for (const d of [-14, 0, 14]) rivets(line([onHull(-1.2, d), onHull(-2.3, d)]))
  for (const x of [3.6, 2.9]) a.put(box(x, 180, 0.4, 0.2, 8, 1), { fill: '#8d979d', stroke: '#59646c', width: 2, rough: 0.5, metal: 0.4 })
  b.write('VECTOR F', 4.25, 84, 0.16, COAL, 4)
  both(s => { const [cx, cy] = onHull(5.12, 74, s); a.put(`M${cx - 15},${cy + 11}L${cx},${cy - 13}L${cx + 15},${cy + 11}Z`, { stroke: '#b6402e', width: 3 }) })

  // 날개: 앞전과 나란한 띠가 양쪽에서 만나 화살이 된다.
  b.plain(onWing, 4.4, 4.4, SILVER, GREY)
  const along = (on, at, y0, y1, side, d0, d1, fill) => a.put(area([...[y0, y1].map(y => on(side, at(y).s, d0)), ...[y1, y0].map(y => on(side, at(y).s, d1))]), { fill, rough: 0.28 })
  b.surface(onWing, wingAt, 0.72, 4.6, side => {
    for (const [x0, x1, fill] of ARROWS) along(onWing, wingAt, 0.6, 5, side, 2.915 - x0, 2.915 - x1, fill)
    for (const [y, f] of side > 0 ? [[1.9, 0.3], [3, 0.3]] : [[1.5, 0.42], [2.4, 0.42], [3.4, 0.42]]) b.spot(side, wingAt(y), f, 8, { fill: '#d2dbe1', stroke: '#8b969c', width: 1.8, rough: 0.3, metal: 0.6 })
    // 앞전 플랩의 이음선
    seam(line([0.95, 4.55].map(y => onWing(side, wingAt(y).s, 0.14 * wingAt(y).chord))), 2)
  }, { gap: 0.8, boot: '#a9b4ba' })
  b.plain(onTail, 2.4, 2.2, SILVER, GREY, 0.34)
  b.surface(onTail, tailAt, 0.52, 2.5, side => { for (const [d0, d1, fill] of [[0.3, 0.62, AMBER], [0.74, 0.82, COAL], [1.1, 2.2, AMBER]]) along(onTail, tailAt, 0.4, 2.8, side, d0, d1, fill) }, { gap: 0.6, boot: '#a9b4ba' })

  // 수직꼬리: 위로 갈수록 앞서는 띠
  a.put(area([onFin(-2.7, -2.9), onFin(-6, -2.9), onFin(-6, -0.3), onFin(-2.7, -0.3)]), { fill: AMBER, rough: 0.28 })
  const lean = (d0, d1, fill) => a.put(area([onFin(finAt(-0.4).le[0] - d0, -0.4), onFin(finAt(-2.8).le[0] - d0, -2.8), onFin(finAt(-2.8).le[0] - d1, -2.8), onFin(finAt(-0.4).le[0] - d1, -0.4)]), { fill, rough: 0.28 })
  lean(-0.1, 0.5, COAL); lean(0.62, 0.78, SILVER); lean(1.0, 1.08, COAL)
  a.put(area([onFin(-4, -2.42), onFin(-6, -2.42), onFin(-6, -2.9), onFin(-4, -2.9)]), { fill: SILVER, rough: 0.3 })
  const edge = steps(20, t => finAt(mix(-0.5, -2.66, t)))
  for (const f of [0.22, 0.46]) { seam(line(edge.map(s => onFin(s.le[0] - f * s.chord, s.le[2]))), 1.1); rivets(line(edge.map(s => onFin(s.le[0] - (f + 0.014) * s.chord, s.le[2])))) }
  for (const z of [-1, -1.55, -2.1]) seam(line([onFin(finAt(z).le[0] - 0.05, z), onFin(finAt(z).le[0] - 0.68 * finAt(z).chord, z)]), 1.1)

  // 흡입구 덮개
  a.put(area([onPod(3.4, -180), onPod(-6, -180), onPod(-6, 180), onPod(3.4, 180)]), { fill: SILVER, rough: 0.3 })
  for (const [x0, x1, fill] of ARROWS) chevron(onPod, sideAt, x0, x1, fill)
  for (const x of [2.5, 1.6, 0.7, -0.2, -1.1, -2, -2.9, -3.8]) { seam(line([onPod(x, -180), onPod(x, 180)]), 1.2); rivets(line([onPod(x - 0.03, -180), onPod(x - 0.03, 180)])) }
  for (const s of [1, -1]) {
    seam(line([onPod(2.8, s * 118), onPod(-4.6, s * 118)])); rivets(line([onPod(2.8, s * 121), onPod(-4.6, s * 121)]))
    const word = (text, x, deg, h, turn, width) => { const long = lettersWidth(text) * h; a.put(letters(text, (u, v) => s < 0 ? onPod(x - u * h, -(deg + v * turn)) : onPod(x - long + u * h, deg + v * turn)).d, { stroke: COAL, width, rough: 0.3 }) }
    word('WAYPOINT', 2.5, 97, 0.17, 25, 4.5); word('WP-VF1', -2.55, 44, 0.17, 24, 4.5)
  }
}

function parts(kit) {
  const { ball, both, end, uv, onPod } = kit, coal = rgb(COAL), silver = rgb(SILVER), amber = rgb(AMBER), left = p => [p[0], -p[1], p[2]]
  // 옆구리의 흡입구. 위 입술이 앞으로 나온 네모난 구멍이다.
  const { y, z, w, up } = side
  const rake = parts => placed(parts, ([px, py, pz]) => [px - 0.62 * (pz - 0.08) * Math.min(1, Math.max(0, (px - 1.4) / 1.4)), py, pz])
  const mouth = (x, k) => Array.from({ length: 32 }, (_, i) => { const a = i / 16 * Math.PI, [s, c] = [Math.sin(a), Math.cos(a)]; return [x, y(3) + w(3) * k * Math.sign(s) * Math.abs(s) ** 0.62, z(3) - up(3) * k * Math.sign(c) * Math.abs(c) ** 0.62] })
  const intake = rake([
    ...barrel('skin', [3, 2.985, 2.95, ...steps(26, t => mix(2.88, -5.4, t))], { y, z, w, up, square: 3.2, seg: 36, caps: 'end', uv: (x, d) => uv(onPod(x, d)) }),
    ...rim('metal', mouth(3.002, 1), [1, 0, 0], [[0.012, -0.03], [0.008, 0.004], [-0.004, 0.012], [-0.016, 0.006], [-0.022, -0.03]], { color: TONE.steel }),
    ...sheet('part', [[3.004, 0.95], [2.8, 0.94], [2.5, 0.92], [2.1, 0.88], [1.6, 0.83]].map(([x, k]) => mouth(x, k)), { closed: true, facing: [1, 0, 0], color: i => rgb(['#8d979d', '#626c73', '#3a4349', '#1b2125', '#0c0f11'][i]) }), ...sheet('part', [mouth(1.6, 0.83), mouth(1.6, 0.01)], { closed: true, facing: [1, 0, 0], color: rgb('#0a0c0e') }),
  ])
  // 흡입구 위를 덮으며 날개로 이어지는 얇은 앞깃. 조종석 옆벽 안쪽에 드는 부분은 동체와 함께 숨긴다.
  const strake = (...at) => foil('part', at.map(([sy, x, chord, i]) => ({ le: [x, sy, -0.33 - 0.008 * i], chord, thick: 0.014 + 0.006 * i, up: [0, 0, -1] })), { n: 10, color: silver }), seam = [0.72, 3.689, 2.296, 1.435]
  const strakeIn = strake([0.42, 4.5, 3.2, 0], [0.62, 3.95, 2.6, 1], seam), strakeOut = strake(seam, [0.85, 3.35, 1.9, 2], [1, 2.9, 1.3, 3], [1.09, 2.5, 0.75, 4])
  const petals = Array.from({ length: 18 }, (_, i) => { const t = i * 20 * DEG, out = [0, Math.sin(t), -Math.cos(t)]; return pipe('metal', [[-6.54, 0, 0], [-6.7, 0, 0], [-6.838, 0, 0]].map(([x], k) => add([x, 0, -0.18], out.map(v => v * [0.441, 0.415, 0.368][k]))), 0.0065, { seg: 5, color: rgb('#4a453f') }) }).flat()
  const tip = end.at(-3), lamp = add(tip.le, [-0.08, 0, 0]), finTop = finAt(-2.66)
  return {
    body: [
      ...bubble({ x: [5.4, 1.75], half: 0.49, high: 0.94, z: -0.14, bows: [[0.27, 0.026], [0.74, 0.02]], color: coal, rail: 0.03 }), ...both(strakeIn),
      // 조각으로 나뉜 배기구
      ...lathe('metal', [-6.5, 0, -0.18], [-1, 0, 0], [[0, 0.432], [0.03, 0.444], [0.16, 0.425], [0.34, 0.368], [0.345, 0.352], [0.2, 0.385], [0.1, 0.395]], { seg: 54, color: rgb('#8b8378'), caps: false }), ...petals,
      ...lathe('part', [-6.606, 0, -0.18], [-1, 0, 0], [[0, 0.41], [0.002, 0.004]], { seg: 32, color: rgb('#120f0d') }), ...lathe('metal', [-6.6, 0, -0.18], [-1, 0, 0], [[0, 0.16], [0.09, 0.12], [0.17, 0.02], [0.172, 0.002]], { seg: 24, color: rgb('#574e46') }),
      ...lathe('metal', [-6.64, 0, -0.18], [-1, 0, 0], [[0, 0.27], [0.012, 0.285], [0.024, 0.27], [0.012, 0.255], [0, 0.27]], { seg: 36, color: rgb('#6a6058'), caps: false }),
      ...both([...pipe('metal', [hull(6.35, 78), add(hull(6.35, 78), [0.02, 0.07, -0.01]), add(hull(6.35, 78), [0.24, 0.08, -0.01])], t => 0.011 - 0.004 * t, { seg: 8, color: STEEL })]),
      ...blade(0.4, -0.77, 0.24, -1, silver), ...blade(-0.9, 0.78, 0.09, 1, coal), ...blade(2.6, 0.78, 0.09, 1, coal),
    ],
    // 옆으로 나온 흡입구와 앞깃은 조종석에서도 보이므로 숨기는 동체에 넣지 않는다. 마지막은 동체와 흡입구 사이의 칸막이다.
    wing: [...underwing(wingAt, { tracks: [1.7, 2.6], wicks: [3.2, 3.8, 4.4], light: 1.7, k: 0.62, color: silver }), ...intake, ...strakeOut, ...pad('part', [2.95, 0.665, 0.1], [0.34, 0.012, 0.4], 0.01, { n: 2, color: silver })],
    lamps: { L: ball('red', left(lamp), 0.032, 2.4), R: ball('green', lamp, 0.032, 2.4) },
    strobe: both(ball('white', add(finTop.le, [-finTop.chord - 0.02, 0, 0]), 0.045, 1.4)),
    beacon: [...ball('red', [-0.4, 0, -0.79], 0.055), ...ball('red', [0.7, 0, 0.83], 0.055)],
  }
}

export const exterior = (toGl, note, spec) => airframe(toGl, note, {
  id: 'vectorF', base: SILVER, girth, hull, paint, parts, glass: true, dirt: 0.16,
  sheet: pack({ hull: [7.55, 14.3, 5], wing: [4.35, 4.4], tail: [2.3, 2.15], fin: [-2.7, -2.85, 3.3, 2.5], pod: [3.2, 8.8, 2.6] }),
  stations: pick => [...steps(14, t => 7.4 - 0.9 * t ** 1.7), ...steps(18, t => mix(6.4, 1.8, t)), ...steps(34, t => mix(1.6, -6.6, t))],
  wing: { at: wingAt, root: 0.7, inner: 0.95, outer: 4.6, n: [14, 4], flap: [1.34, 2.78], aileron: [2.92, 4.46], end: () => closing(wingAt, 4.6, 0.15) },
  tail: { at: tailAt, root: 0.5, tip: 2.5, n: [7, 2], round: closing(tailAt, 2.5, 0.1), elevator: [0.72, 2.46], hinge: [-5.78, 0, -0.1] },
  fin: { twin: true, at: finAt, from: -0.42, to: -2.62, n: [9, 3], cap: () => closing(finAt, -2.62, -0.08), rudder: [-0.72, -2.5], post: [-0.7, -2.5] },
  gear: { top: { nose: 0.52, main: 0.1 }, k: 1.154, nose: 'fork', main: 'fork', door: SILVER, flip: -1 },
}, spec)

// ── 조종석. 빛이 비치지 않는 검은 판과 호박색 글자, 몸을 감싸는 좁은 자리
const tone = { hide: rgb('#3a4045'), ink: rgb('#15181a'), plate: rgb('#2f363a'), pale: rgb('#5a6368'), frame: rgb('#3c464c'), kick: rgb('#2a3034'), cloth: rgb('#c08a2c'), carpet: rgb('#24282b'), accent: '#ffc75c' }
const YELLOW = rgb('#e8a52c')
/** 단단한 껍데기에 방석을 넣은 등받이 높은 좌석 */
function seats({ hide, ink, cloth }, y) {
  const lean = [[Math.cos(16 * DEG), 0, -Math.sin(16 * DEG)], [0, 1, 0], [Math.sin(16 * DEG), 0, Math.cos(16 * DEG)]], shell = rgb('#59636a')
  return [
    ...boxMapped([...pad('powder', [3.02, y, -0.26], [0.03, 0.27, 0.62], 0.028, { color: shell, axes: lean }), ...[-1, 1].flatMap(s => [...pad('powder', [3.1, y + s * 0.262, -0.16], [0.1, 0.018, 0.42], 0.016, { color: shell, axes: lean }), ...pad('powder', [3.4, y + s * 0.262, 0.2], [0.3, 0.018, 0.13], 0.016, { color: shell })]), ...pad('powder', [2.93, y, -0.8], [0.1, 0.17, 0.13], 0.03, { color: shell, axes: lean })], 0.07),
    ...boxMapped([...pad('leather', [3.4, y, 0.23], [0.28, 0.235, 0.085], 0.06, { color: hide, bulge: 0.012 }), ...pad('leather', [3.04, y, -0.68], [0.035, 0.13, 0.09], 0.03, { color: ink, axes: lean, bulge: 0.008 })], 0.06),
    // 가로로 누빈 방석
    ...boxMapped([...[-0.5, -0.36, -0.22, -0.08, 0.06].flatMap((h, i) => pad('weave', [3.075 + 0.04 * i, y, h], [0.035, 0.2, 0.063], 0.03, { color: i === 4 ? hide : cloth, axes: lean })), ...[3.28, 3.43, 3.58].flatMap(x => pad('weave', [x, y, 0.138], [0.066, 0.17, 0.02], 0.018, { color: hide }))], 0.07),
    ...[-1, 1].flatMap(s => pipe('part', [[2.97, y + s * 0.09, -0.6], [3.03, y + s * 0.09, -0.628], [3.09, y + s * 0.092, -0.595], [3.14, y + s * 0.095, -0.46], [3.215, y + s * 0.095, -0.2], [3.29, y + s * 0.07, 0.03], [3.36, y + s * 0.03, 0.11]], 0.024, { seg: 6, color: ink, squash: 0.12 })), ...lathe('metal', [3.37, y, 0.105], [0, 0, -1], [[0, 0.036], [0.01, 0.034], [0.013, 0.022], [0.013, 0.002]], { seg: 24, color: STEEL }),
    ...[-1, 1].flatMap(s => pad('metal', [2.94, y + s * 0.2, -0.1], [0.02, 0.018, 0.55], 0.008, { n: 2, color: STEEL, axes: lean })),
    ...pad('part', [3.36, y, 0.36], [0.24, 0.2, 0.07], 0.03, { n: 2, color: ink }),
  ]
}
const room = tub({
  bows: [[1.02, 0.32, 0.4, 0.021], [-0.62, 0.02, 0.46, 0.019], [-1.85, -0.06, 0.3, 0.015]], beams: [[0, 0.014]], ledge: 0.17, sill: [0.16, 0.034, 0.03], seats, console: 0.4,
  // 덮개를 여닫는 손잡이와 난간의 노란 띠
  extras: [-1, 1].flatMap(s => [...pipe('part', steps(18, t => { const c = Math.cos(t * Math.PI), h = Math.sin(t * Math.PI) ** 0.45; return [0.21 + 0.15 * Math.sign(c) * Math.abs(c) ** 0.6, s * (0.628 - 0.034 * h), 0.128 - 0.06 * h] }), 0.0115, { seg: 10, color: YELLOW }), ...pad('part', [-0.42, s * 0.652, 0.206], [1.55, 0.004, 0.006], 0.003, { n: 2, color: YELLOW })]),
})
/** 손바닥을 받치는 턱이 있는 굵은 손잡이 */
const stick = ({ INK, AMBER: glow }) => {
  const spine = [[-0.014, 0, -0.034], [-0.018, 0, -0.06], [-0.026, 0, -0.088], [-0.031, 0, -0.117], [-0.028, 0, -0.143], [-0.022, 0, -0.157]], k = curve([[0, 0.0145], [0.2, 0.0165], [0.45, 0.0148], [0.7, 0.0158], [0.88, 0.0185], [1, 0.0145]])
  return [
    ...pipe('metal', [[0, 0, 0.04], [-0.006, 0, -0.02], [-0.014, 0, -0.04]], 0.0095, { seg: 14, color: STEEL }), ...lathe('part', [0, 0, 0.05], [0, 0, -1], steps(20, t => [t * 0.04, mix(0.044, 0.012, t ** 0.8) * (1 + 0.08 * Math.cos(t * Math.PI * 9))]), { seg: 24, color: INK }),
    ...pipe('part', spine, k, { seg: 22, color: INK }), ...pad('part', [-0.02, 0.004, -0.0395], [0.021, 0.022, 0.0042], 0.004, { color: INK }), ...lathe('metal', [-0.0145, 0, -0.033], [0, 0, 1], [[0, 0.0168], [0.004, 0.0172], [0.0065, 0.014]], { seg: 24, color: STEEL }),
    ...[0.3, 0.42, 0.54].flatMap(t => { const p = [mix(-0.018, -0.031, t), 0, mix(-0.053, -0.128, t)]; return rim('part', Array.from({ length: 20 }, (_, i) => { const a = i / 10 * Math.PI, r = k(t) + 0.0003; return [p[0] + Math.cos(a) * r, Math.sin(a) * r, p[2]] }), [0, 0, -1], [[-0.0008, -0.0012], [0.0008, -0.001], [0.0008, 0.001], [-0.0008, 0.0012]], { color: rgb('#2f3539') }) }),
    ...lathe('gloss', [-0.0222, 0, -0.1565], unit([0.35, 0, -1]), [[0, 0.0138], [0.0024, 0.013], [0.004, 0.009], [0.0044, 0.001]], { seg: 26, color: glow }),
  ]
}
export const cockpit = (toGl, note, layout) => buildCockpit(toGl, note, layout, {
  id: 'vectorF', name: 'VECTOR F', plaque: 0.934, wallM: 0.66, levers: [0], teeth: 18, padRough: 0.86, tone,
  art: { base: '#2b3236', seam: '#0c0f11', glint: '#56626a', groove: '#0f1315', mark: '#f4efdd', tick: '#cfc9b4', hot: '#ffc75c', plaque: '#efb03c', plaqueInk: '#1d2327' },
  grain: { leather: grains.rubber, weave: grains.canvas, powder: grains.powder }, hood: rolledHood({ stitch: '#c8902c', thick: 0.02, tall: 0.013, color: rgb('#23282b') }), dividers: between([['POWER', 'FLAP'], ['FLAP', 'TRIM'], ['GEAR', 'BRAKE'], ['BRAKE', 'LIGHT']]),
  room: kit => room({ ...kit, halfWidthM: 0.66 }), stick,
  // 엔진이 하나라 손바닥으로 미는 넓은 레버 하나다.
  controls: ({ stem, INK, AMBER: glow }) => ({ POWER: [...stem(0, 0.006), ...pad('part', [-0.025, 0, 0], [0.013, 0.03, 0.0135], 0.0115, { color: INK, n: 6 }), ...[-0.018, -0.009, 0, 0.009, 0.018].flatMap(s => pad('part', [-0.0381, s, 0.004], [0.0008, 0.0016, 0.0068], 0.0006, { n: 2, color: rgb('#353c41') })), ...pad('gloss', [-0.0382, 0, -0.0068], [0.0007, 0.022, 0.0013], 0.0005, { n: 2, color: glow })] }),
})
