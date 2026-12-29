// 마루 40. 산마루가 이어지는 청록 띠를 두른 굵은 화물기. 모양과 도장은 모두 지어낸 것이며 실제 기종이나 항공사를 따르지 않는다.
import { airframe, area, barrel, blade, closing, hullOf, line, LINE, pack, straight, TONE, turboprop, underwing } from './airframe.mjs'
import { between, buildCockpit, cabin, rolledHood, STEEL } from './cockpit.mjs'
import { boxMapped, curve, DEG, grains, lathe, letters, lettersWidth, pad, pipe, steps } from './craft.mjs'
import { add, mix, rgb, unit } from './glb.mjs'

const WHITE = '#eef2f0', TEAL = '#2f9f95', MIST = '#93d3cb', DEEP = '#1f3c43', GREY = '#d7dfdd'

// ── 외관. 배가 뒤에서 치켜 올라가 큰 짐을 싣고, 날개는 지붕에 얹혀 있다.
const shape = {
  roof: curve([[9.6, 0.34], [9.5, 0.1], [9.2, -0.18], [8.8, -0.4], [8.6, -0.48], [8.15, -0.92], [7.75, -1.18], [7.2, -1.32], [6, -1.37], [-2.5, -1.37], [-5, -1.36], [-8, -1.3], [-10, -1.2]]),
  belly: curve([[9.6, 0.5], [9.5, 0.74], [9.2, 0.94], [8.6, 1.1], [7.6, 1.19], [6, 1.21], [-2.5, 1.21], [-3.6, 1.12], [-5.6, 0.52], [-8, -0.4], [-10, -1.04]]),
  half: curve([[9.6, 0.06], [9.5, 0.3], [9.2, 0.55], [8.6, 0.86], [7.8, 1.1], [7, 1.24], [5.5, 1.3], [-3, 1.3], [-5.5, 1.08], [-8, 0.55], [-10, 0.09]]),
  waist: curve([[9.6, 0.42], [8, 0.2], [6, 0], [-3, 0], [-6, -0.42], [-10, -1.12]]),
}
const hull = hullOf(shape, 2.5), girth = x => (shape.half(x) + (shape.belly(x) - shape.roof(x)) / 2) / 2
const wingAt = straight([1.6, 0.6, -1.4, 3.2, 0.16], [0.9, 13, -2.2, 1.6, 0.12]), tailAt = straight([-8.6, 0.05, -4.66, 1.95, 0.1], [-9.3, 4.4, -4.78, 1.2, 0.09]), finAt = straight([-6.4, 0, -0.9, 3.5, 0.1], [-8.5, 0, -4.7, 2.1, 0.09])

function paint(b) {
  const { a, both, box, seam, rivets, onHull, onWing, onTail, onFin, onPod } = b
  // 능선 두 겹과 어두운 배
  const ridge = [[9.8, 128], [8.2, 121], [6.6, 113], [5.7, 97], [5.1, 104], [3.7, 82], [2.9, 91], [1.2, 64], [0.5, 74], [-1.3, 47], [-2, 57], [-4, 24], [-4.7, 35], [-6.4, 5], [-7.2, 13], [-10.2, 1]]
  const slope = (points, style) => both(s => a.put(area([...points.map(([x, deg]) => onHull(x, Math.max(0, deg), s)), onHull(-10.2, 180, s), onHull(9.8, 180, s)]), style))
  slope(ridge.map(([x, deg]) => [x + 0.9, deg - 13]), { fill: MIST, rough: 0.3 })
  slope(ridge, { fill: TEAL, rough: 0.28 })
  slope([[9.8, 146], [4, 142], [-2.4, 140], [-5, 128], [-7.6, 96], [-10.2, 60]], { fill: DEEP, rough: 0.3 })
  // 눈부심을 막는 무광 코
  a.put(area([...steps(12, t => onHull(mix(9.44, 8.66, t), mix(16, 30, t ** 0.7), 1)), ...steps(12, t => onHull(mix(8.66, 9.44, t), mix(30, 16, t ** 1.4), -1))]), { fill: '#262d30', rough: 0.92 })

  for (const x of [9.0, 8.7, 6.9, 6, 5.1, 4.2, 3.3, 2.4, 1.5, 0.6, -0.3, -1.2, -2.1, -4.7, -5.6, -6.5, -7.4, -8.3, -9.2]) b.ring(x, x < 8.9)
  for (const deg of [22, 58, 96, 132]) b.stringer(deg, 8.7, -9.2)

  // 조종실 유리와 눈썹 창
  both(s => {
    b.pane([[8.6, 4], [7.93, 4], [7.78, 33], [8.36, 44]], s)
    b.pane([[8.2, 49], [7.72, 39], [7.32, 40], [7.32, 64], [8.0, 69]], s)
    b.pane([[7.12, 42], [6.66, 43], [6.66, 64], [7.12, 64]], s)
    b.pane([[7.6, 9], [7.24, 9], [7.24, 23], [7.52, 26]], s, 0.6)
    for (const x of [5.55, 4.65, 2.85, 1.95, -0.75]) { const d = r => box(x, 66, r * 2, r * 2, r * 2048 / 20, s); a.put(d(0.22), { fill: '#a9b3b8', rough: 0.35, metal: 0.75 }); a.put(d(0.17), { fill: '#1b2226', rough: 0.7 }); a.put(d(0.15), { fill: '#14202a', rough: 0.06, metal: 0.2 }) }
  })
  // 왼쪽 뒤의 큰 화물문, 오른쪽의 비상구, 앞쪽의 승무원 문, 배 뒤의 경사판
  b.hatch(-3.35, 76, 2.3, 1.95, -1, 14); b.hatch(-3.35, 76, 0.86, 1.6, 1, 14); b.hatch(6.05, 88, 0.78, 1.5, -1, 14); b.hatch(6.05, 72, 0.6, 0.72, 1, 12)
  for (let i = 0; i < 6; i++) a.put(box(-4.3 + i * 0.38, 33, 0.16, 0.06, 2, -1), { fill: '#7c878d', stroke: '#3c454b', width: 1.2, rough: 0.35, metal: 0.8 })
  for (const x of [-4.1, -2.6]) a.put(box(x, 112, 0.2, 0.08, 3, -1), { fill: '#e8c247', stroke: '#3c454b', width: 1.4 })
  both(s => seam(line([onHull(-3.7, 150, s), onHull(-7.6, 128, s)]), 2.2)); seam(line([onHull(-3.7, 150, 1), onHull(-3.7, 180, 1)]), 2.2); seam(line([onHull(-3.7, 150, -1), onHull(-3.7, 180, -1)]), 2.2)
  // 프로펠러가 도는 자리를 알리는 붉은 줄
  both(s => a.put(area([onHull(3.74, 34, s), onHull(3.66, 34, s), onHull(3.66, 118, s), onHull(3.74, 118, s)]), { fill: '#b6402e' }))

  b.write('WAYPOINT', 5.35, 33, 0.36, DEEP, 7); b.write('CARGO', 0.4, 58, 0.52, DEEP, 9)
  b.write('WP-M40', -6.6, 62, 0.3, WHITE, 5)

  // 날개와 꼬리
  b.plain(onWing, 13.2, 3.5, '#e4eae8', '#dbe3e1')
  b.surface(onWing, wingAt, 0.6, 12.95, side => {
    if (side > 0) {
      const walk = [[1.4, 0.1], [2.5, 0.1], [2.5, 0.7], [1.4, 0.7]].map(([y, f]) => onWing(side, wingAt(y).s, f * wingAt(y).chord))
      a.put(area(walk), { fill: '#626c72', stroke: '#30373b', width: 3, rough: 0.96 })
      for (const y of [6.4, 9.2]) b.spot(side, wingAt(y), 0.36, 8, { fill: '#cdd4d6', stroke: '#5d686f', width: 2, rough: 0.3, metal: 0.8 })
    } else for (let y = 1.9; y < 12; y += 0.95) b.spot(side, wingAt(y), 0.4, 9, { fill: '#d5dbdd', stroke: '#8b969c', width: 1.6 })
    // 날개 끝도 능선 모양으로 칠한다.
    const top = (y, f) => onWing(side, wingAt(y).s, f * wingAt(y).chord)
    a.put(area([top(13.4, -0.1), top(11.9, -0.1), top(11.5, 0.26), top(11.8, 0.44), top(11.2, 0.72), top(11.5, 1.1), top(13.4, 1.1)]), { fill: MIST }); a.put(area([top(13.4, -0.1), top(12.4, -0.1), top(12, 0.26), top(12.3, 0.44), top(11.7, 0.72), top(12, 1.1), top(13.4, 1.1)]), { fill: TEAL, rough: 0.28 })
    const w = wingAt(10.6); a.put(area([[-0.6, 0.93], [0.6, 0.93], [0.6, 1.01], [-0.6, 1.01]].map(([d, f]) => onWing(side, w.s + d, f * w.chord))), { fill: GREY, stroke: LINE, width: 1.4 })
  }, { gap: 0.95 })
  b.plain(onTail, 4.8, 2.2, '#e4eae8', '#dbe3e1', 0.34)
  b.surface(onTail, tailAt, 0.2, 4.6, side => a.put(area([onTail(side, 3.75, -0.1), onTail(side, 5, -0.1), onTail(side, 5, 2.2), onTail(side, 3.45, 2.2)]), { fill: TEAL, rough: 0.28 }), { gap: 0.8 })

  // 수직꼬리: 겹겹이 멀어지는 산
  const range = (points, fill) => a.put(area([...points.map(([x, z]) => onFin(x, z)), onFin(-11, -0.4), onFin(-3, -0.4)]), { fill, rough: 0.28 })
  a.put(area([onFin(-3, -5.2), onFin(-11, -5.2), onFin(-11, -0.4), onFin(-3, -0.4)]), { fill: WHITE, rough: 0.28 })
  range([[-6.6, -3.2], [-7.7, -3.9], [-8.3, -3.4], [-9.2, -4.35], [-9.8, -3.8], [-11, -4.5]], MIST)
  range([[-5.4, -2.1], [-7, -2.75], [-7.7, -2.3], [-8.9, -3.35], [-9.5, -2.8], [-11, -3.6]], TEAL)
  range([[-3, -1.25], [-5.6, -1.5], [-7.2, -1.75], [-8, -1.5], [-9.3, -2.15], [-11, -1.8]], DEEP)
  const edge = steps(20, t => finAt(mix(-1.7, -4.6, t)))
  a.put(area([...edge.map(s => onFin(s.le[0] + 0.08, s.le[2])), ...[...edge].reverse().map(s => onFin(s.le[0] - 0.045 * s.chord, s.le[2]))]), { fill: '#23292d', rough: 0.78 })
  for (const f of [0.25, 0.5]) { seam(line(edge.map(s => onFin(s.le[0] - f * s.chord, s.le[2]))), 1.1); rivets(line(edge.map(s => onFin(s.le[0] - (f + 0.012) * s.chord, s.le[2])))) }
  for (const z of [-1.9, -2.6, -3.3, -4]) { const s = finAt(z); seam(line([onFin(s.le[0] - 0.06 * s.chord, z), onFin(s.le[0] - 0.68 * s.chord, z)]), 1.1) }

  // 엔진 덮개
  const band = (x0, x1, d0, d1) => area([onPod(x0, d0), onPod(x1, d0), onPod(x1, d1), onPod(x0, d1)])
  a.put(band(3.7, -2.7, -180, 180), { fill: WHITE, rough: 0.3 })
  for (const s of [1, -1]) { a.put(band(3.7, -2.7, s * 112, s * 180), { fill: DEEP, rough: 0.28 }); a.put(area([onPod(3.7, s * 101), onPod(1.4, s * 88), onPod(0.8, s * 96), onPod(-0.6, s * 72), onPod(-1.1, s * 84), onPod(-2.7, s * 60), onPod(-2.7, s * 112), onPod(3.7, s * 112)]), { fill: TEAL, rough: 0.28 }) }
  a.put(band(3.7, 3.22, -180, 180), { fill: TEAL, rough: 0.28 })
  for (const x of [3.2, 2.5, 1.5, 0.6, -0.4, -1.3]) { seam(line([onPod(x, -180), onPod(x, 180)]), 1.2); rivets(line([onPod(x - 0.035, -180), onPod(x - 0.035, 180)])) }
  a.defs.push('<filter id="soft"><feGaussianBlur stdDeviation="6"/></filter>')
  for (const s of [1, -1]) {
    seam(line([onPod(3.2, s * 40), onPod(0.6, s * 40)]), 1.2)
    for (let i = 0; i < 7; i++) a.put(line([onPod(1.3 - i * 0.09, s * 54), onPod(1.3 - i * 0.09, s * 76)]), { stroke: '#2b3238', width: 2.8 })
    const [x0, y0] = onPod(1.5, s * 96), [x1] = onPod(-2.4, 0)
    a.defs.push(`<linearGradient id="soot${s}" x1="0" x2="1"><stop offset="0" stop-color="#1a1512" stop-opacity=".62"/><stop offset=".35" stop-color="#1a1512" stop-opacity=".3"/><stop offset="1" stop-color="#1a1512" stop-opacity="0"/></linearGradient>`)
    a.raw(`<ellipse cx="${(x0 + x1) / 2}" cy="${y0}" rx="${(x1 - x0) / 2}" ry="15" fill="url(#soot${s})" filter="url(#soft)"/>`)
    const h = 0.17, wide = lettersWidth('MARU 40') * h; a.put(letters('MARU 40', (u, v) => s < 0 ? onPod(2.95 - u * h, -(52 + v * 17)) : onPod(2.95 - wide + u * h, 52 + v * 17)).d, { stroke: DEEP, width: 2.6 })
  }
}

function parts(kit) {
  const { pick, ball, both, end } = kit, deep = rgb(DEEP), pale = rgb(WHITE), teal = rgb(TEAL)
  // 지붕 위의 날개 덮개, 옆구리의 바퀴집, 꼬리 꼭대기의 뾰족한 덮개
  const hump = curve([[2.9, 0.02], [2.4, 0.5], [1.6, 0.92], [0, 1.02], [-1.4, 0.9], [-2.6, 0.5], [-3.4, 0.02]]), rise = curve([[2.9, 0.02], [2.2, 0.24], [1.4, 0.36], [0, 0.38], [-1.4, 0.3], [-3.4, 0.02]])
  const xs = (x0, x1, n) => steps(n, t => mix(x0, x1, (1 - Math.cos(t * Math.PI)) / 2))
  const pan = curve([[1.7, 0.03], [1.3, 0.62], [0.6, 0.98], [-0.6, 1.08], [-2, 1.0], [-3.2, 0.6], [-4.1, 0.03]]), tall = curve([[1.7, 0.02], [1.2, 0.36], [0.4, 0.56], [-0.8, 0.6], [-2, 0.52], [-4.1, 0.02]])
  const pod = turboprop(kit, {
    y: 3.9, z: -1.25, stubR: 0.115, xs: [3.5, 3.46, 3.4, ...steps(22, t => mix(3.28, -2.5, t))],
    up: curve([[3.5, 0.36], [3.4, 0.43], [3, 0.5], [2, 0.56], [0.6, 0.58], [-0.8, 0.46], [-1.8, 0.25], [-2.5, 0.04]]), down: curve([[3.5, 0.6], [3.3, 0.67], [2.5, 0.73], [1, 0.72], [-0.6, 0.54], [-1.7, 0.26], [-2.5, 0.04]]),
    mouth: [3.52, 0.47, 0.27, 0.085], stubs: [[2.45, 0.42, 0.06], [2.22, 0.58, 0.08], [1.98, 0.655, 0.09], [1.6, 0.69, 0.1]],
  })
  const tip = end.at(-2), left = p => [p[0], -p[1], p[2]], lamp = add(tip.le, [-0.05, 0.02, 0])
  return {
    body: [
      ...barrel('part', xs(2.9, -3.4, 26), { z: -1.36, w: hump, up: rise, down: () => 0.1, color: pale }),
      ...blade(5.4, -1.36, 0.36, -1, TONE.pale), ...blade(3.9, -1.37, 0.28, -1, TONE.pale), ...blade(3.4, 1.2, 0.1, 1, deep), ...blade(-4.6, -1.36, 0.3, -1, TONE.pale),
      ...lathe('part', [6.5, 0, -1.36], [0, 0, -1], [[0, 0.13], [0.03, 0.12], [0.05, 0.07], [0.056, 0.002]], { seg: 18, color: TONE.pale }),
      ...both([...pipe('metal', [[8.72, 0.76, 0.3], [8.72, 0.88, 0.34], [8.8, 0.92, 0.34], [9.12, 0.92, 0.34]], t => 0.018 - 0.006 * t, { seg: 8, color: STEEL })]),
      ...both([...pipe('part', [hull(8.66, 26), hull(8.5, 23), hull(8.16, 11)].map(p => add(p, [0.025, 0, -0.02])), 0.011, { seg: 6, color: TONE.dark }), ...pipe('part', [hull(8.36, 20), hull(7.98, 6)].map(p => add(p, [0.02, 0, -0.024])), 0.013, { seg: 6, color: TONE.dark, squash: 0.6 })]),
      // 화물문 위의 등과 견인 고리
      ...pad('lens', [-3.35, -1.2, -0.98], [0.1, 0.03, 0.04], 0.025), ...lathe('metal', [9.3, 0, 0.98], [1, 0, 0.5], [[0, 0.05], [0.08, 0.05]], { seg: 14, color: STEEL }),
    ],
    // 옆으로 나온 바퀴집은 조종석에서도 보이므로 숨기는 동체에 넣지 않는다.
    wing: [...barrel('part', xs(1.7, -4.1, 30), { y: 1.98, z: 0.72, w: pan, up: tall, down: tall, square: 2.8, color: (_i, j) => Math.abs(j - 14) > 7.5 ? deep : teal }), ...underwing(wingAt, { tracks: [2.2, 5.4, 6.8], wicks: [8.2, 9.4, 10.6, 11.8], light: 5.6, k: 1.35 }), ...pod],
    center: barrel('part', xs(-7.9, -11, 20), { z: -4.72, w: curve([[-7.9, 0.01], [-8.4, 0.13], [-9.4, 0.17], [-10.3, 0.12], [-11, 0.01]]), up: curve([[-7.9, 0.01], [-8.4, 0.14], [-9.4, 0.18], [-11, 0.01]]), square: 2, seg: 20, color: teal }),
    lamps: { L: ball('red', left(lamp), 0.045, 2), R: ball('green', lamp, 0.045, 2) },
    strobe: [...both(ball('white', add(tip.le, [-tip.chord - 0.03, 0, 0]), 0.055)), ...ball('white', [-11.02, 0, -4.72], 0.055)],
    beacon: [...ball('red', [-9.2, 0, -4.94], 0.07), ...ball('red', [-1.6, 0, 1.25], 0.07)],
  }
}

export const exterior = (toGl, note, spec) => airframe(toGl, note, {
  id: 'maru40', base: WHITE, girth, hull, paint, parts,
  sheet: pack({ hull: [9.8, 20, 8], wing: [12.95, 3.45], tail: [4.85, 2.2], fin: [-3, -5.1, 7.9, 4.5], pod: [3.7, 6.4, 3.4] }),
  stations: pick => [...steps(18, t => 9.6 - 1 * t ** 1.7), ...steps(16, t => mix(8.56, 7.1, t)), ...steps(40, t => mix(6.9, -10, t))],
  wing: { at: wingAt, root: 0.6, inner: 1.3, outer: 12.7, n: [16, 4], flap: [1.45, 7.2], aileron: [7.5, 12.4], end: () => closing(wingAt, 12.7, 0.3) },
  tail: { at: tailAt, root: 0.05, tip: 4.2, n: [8, 2], round: closing(tailAt, 4.2, 0.2), elevator: [0.22, 4.12], hinge: [-9.95, 0, -4.7] },
  fin: { at: finAt, from: -1, to: -4.68, n: [10, 3], cap: () => closing(finAt, -4.68, -0.04), rudder: [-1.42, -4.5], post: [-1.4, -4.6], extra: [[-1.28, -1.5, -1.75, -2.05].map((z, i) => ({ le: [mix(-4.1, finAt(-2.05).le[0], (i / 3) ** 0.8), 0, z], chord: mix(3.4, 0.9, i / 3), thick: mix(0.07, 0.1, i / 3), up: [0, 1, 0] }))] },
  props: { at: [3.68, 3.9, -1.25], r: 1.85, blades: 6, tip: rgb('#e9ecec'), spinner: rgb(TEAL), wide: 0.92 },
  gear: { top: 0.85, k: 1.42, nose: 'twin', main: 'twin', door: DEEP },
}, spec)

// ── 조종석. 두들긴 철판과 고무, 캔버스로 된 튼튼한 작업장이다.
const tone = { hide: rgb('#8a7a58'), ink: rgb('#1a1f21'), plate: rgb('#4a6163'), pale: rgb('#a3aca2'), frame: rgb('#71827f'), kick: rgb('#3d4c4d'), cloth: rgb('#5f7a74'), carpet: rgb('#3a4143'), accent: '#3fb8ad' }
/** 쇠 파이프에 캔버스를 맨 좌석 */
function seats({ hide, ink, cloth }, y) {
  const back = [[Math.cos(14 * DEG), 0, -Math.sin(14 * DEG)], [0, 1, 0], [Math.sin(14 * DEG), 0, Math.cos(14 * DEG)]], tube = (points, r = 0.017) => pipe('metal', points, r, { seg: 10, color: rgb('#9fb0ae') })
  return [
    ...[-1, 1].flatMap(s => [...tube([[3.68, y + s * 0.25, 0.2], [3.2, y + s * 0.25, 0.22], [3.12, y + s * 0.25, 0.1], [2.9, y + s * 0.25, -0.75], [2.88, y + s * 0.2, -0.82], [2.88, y, -0.83]]), ...tube([[3.6, y + s * 0.25, 0.2], [3.55, y + s * 0.25, 0.43]]), ...tube([[3.2, y + s * 0.25, 0.22], [3.1, y + s * 0.25, 0.43]])]), ...tube([[3.68, y - 0.25, 0.2], [3.68, y + 0.25, 0.2]]),
    ...boxMapped([...pad('leather', [3.42, y, 0.17], [0.27, 0.235, 0.05], 0.045, { color: hide, bulge: 0.02 }), ...pad('leather', [3.07, y, -0.26], [0.045, 0.235, 0.38], 0.04, { color: hide, axes: back, bulge: 0.02 }), ...pad('leather', [2.95, y, -0.76], [0.045, 0.14, 0.09], 0.04, { color: hide, axes: back, bulge: 0.01 })], 0.05),
    ...boxMapped([...pad('weave', [3.12, y, -0.02], [0.02, 0.17, 0.1], 0.018, { color: cloth, axes: back, bulge: 0.015 })], 0.08),
    ...[-1, 1].flatMap(s => pipe('part', [[2.95, y + s * 0.08, -0.62], [3.05, y + s * 0.09, -0.56], [3.13, y + s * 0.09, -0.3], [3.22, y + s * 0.07, 0.02], [3.32, y + s * 0.03, 0.11]], 0.024, { seg: 6, color: ink, squash: 0.12 })), ...pad('metal', [3.34, y, 0.115], [0.03, 0.035, 0.009], 0.008, { n: 2, color: STEEL }),
    ...pad('part', [3.36, y, 0.42], [0.36, 0.3, 0.018], 0.01, { n: 2, color: ink }),
  ]
}
const pane = s => [[[4.52, s * 1.12, -0.474], [4.78, s * 0.045, -0.474], [4.2, s * 0.045, -1.31], [4.0, s * 1.0, -1.27]], unit([-0.8, -s * 0.12, 0.58]), 0.06]
const roofAt = y => -1.36 - 0.17 * Math.sqrt(Math.max(0, 1 - (y / 1.13) ** 2))
const room = cabin({
  windows: [pane(-1), pane(1)], post: 0, skylight: [3.66, 3.14, 0.34, 0.84], seats,
  sides: [[[[4.36, 1.165, -0.47], [3.64, 1.17, -0.47], [3.64, 1.07, -1.26], [3.92, 1.05, -1.26]], unit([0, -1, 0.13]), 0.06], [[[3.48, 1.17, -0.47], [3.05, 1.175, -0.47], [3.05, 1.075, -1.26], [3.48, 1.07, -1.26]], unit([0, -1, 0.13]), 0.06]],
  pillars: [[[4.47, 1.17, -0.44], [4.2, 1.12, -0.9], [3.93, 1.06, -1.36]], [[3.56, 1.2, -0.42], [3.56, 1.15, -0.9], [3.56, 1.09, -1.34]]],
  // 드러난 뼈대와 청록 손잡이
  extras: [...[2.92, 2.5].flatMap(x => [...pipe('part', steps(16, t => { const y = mix(-1.08, 1.08, t); return [x, y, roofAt(y) + 0.02] }), 0.034, { seg: 8, color: tone.frame }), ...[-1, 1].flatMap(s => pipe('part', [[x, s * 1.09, -1.34], [x, s * 1.15, -0.5], [x, s * 1.17, 0.2]], 0.034, { seg: 8, color: tone.frame }))]),
    ...[-1, 1].flatMap(s => pipe('part', [[4.02, s * 0.2, -1.4], [3.98, s * 0.2, -1.33], [3.98, s * 0.26, -1.31], [3.98, s * 0.72, -1.3], [3.98, s * 0.78, -1.32], [4.0, s * 0.78, -1.38]], 0.014, { seg: 10, color: rgb(tone.accent) }))],
})
/** 위가 트인 반 바퀴 손잡이 */
const stick = ({ INK, AMBER }) => {
  const rim = [[-0.036, -0.066, -0.162], [-0.036, -0.07, -0.138], [-0.034, -0.066, -0.112], [-0.03, -0.045, -0.093], [-0.027, -0.02, -0.088], [-0.026, 0, -0.088]], wheel = [...rim, ...rim.slice(0, -1).reverse().map(([x, y, z]) => [x, -y, z])]
  return [
    ...pipe('metal', [[0, 0, 0.04], [-0.006, 0, -0.03], [-0.018, 0, -0.088]], 0.012, { seg: 14, color: rgb('#7f908e') }), ...lathe('part', [0, 0, 0.05], [0, 0, -1], steps(20, t => [t * 0.06, mix(0.048, 0.015, t ** 0.8) * (1 + 0.08 * Math.cos(t * Math.PI * 10))]), { seg: 26, color: INK }),
    ...pipe('part', wheel, t => 0.0085 + 0.0045 * Math.abs(t * 2 - 1) ** 1.5, { seg: 14, color: INK }), ...lathe('part', [-0.018, 0, -0.089], [-1, 0, 0.1], [[0, 0.019], [0.012, 0.018], [0.0155, 0.013], [0.016, 0.001]], { seg: 24, color: INK }), ...lathe('gloss', [-0.0338, 0, -0.0875], [-1, 0, 0.1], [[0, 0.0105], [0.0008, 0.001]], { seg: 20, color: AMBER }),
  ]
}
export const cockpit = (toGl, note, layout) => buildCockpit(toGl, note, layout, {
  id: 'maru40', name: 'MARU 40', plaque: 0.944, wallM: 1.18 * 1.4 / 1.17, dark: [[1.13, 1.38], [1.41, 1.68], [1.71, 1.96]], teeth: 14, padRough: 0.9, tone,
  art: { base: '#4a6163', seam: '#1d2628', glint: '#7f9695', groove: '#212b2d', mark: '#eef0e6', tick: '#d2dad4', hot: '#7fe0d6', plaque: '#d9c36a' },
  grain: { leather: grains.canvas, weave: grains.quilt, powder: grains.hammer }, hood: rolledHood({ material: 'part', thick: 0.02, color: tone.ink }), dividers: between([['TRIM', 'FLAP'], ['FLAP', 'GEAR'], ['GEAR', 'BRAKE'], ['BRAKE', 'LIGHT']]),
  room: kit => room({ ...kit, halfWidthM: 1.4 }), stick,
  // 장갑을 끼고도 잡기 좋은 굵은 공 모양 손잡이
  controls: ({ levers, stem, INK, AMBER }) => ({ POWER: levers.flatMap(y => [...stem(y), ...lathe('part', [-0.012, y, 0], [-1, 0, 0], [[0, 0.006], [0.003, 0.0125], [0.01, 0.0152], [0.018, 0.0138], [0.0225, 0.0095], [0.0235, 0.001]], { seg: 28, color: INK }), ...lathe('gloss', [-0.0345, y, 0], [-1, 0, 0], [[0, 0.0075], [0.0014, 0.0068], [0.0019, 0.001]], { seg: 20, color: AMBER })]) }),
})
