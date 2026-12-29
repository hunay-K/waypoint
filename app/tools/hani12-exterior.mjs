// 하늬 12의 외관. 모양과 도장은 모두 지어낸 것이며 실제 기종이나 항공사를 따르지 않는다. 만드는 순서는 airframe.mjs에 있다.
import { area, airframe, blade, hullOf, line, LINE, TONE, turboprop, underwing, winglet } from './airframe.mjs'
import { add, mix, rgb } from './glb.mjs'
import { curve, DEG, lathe, letters, lettersWidth, pipe, sheet, steps } from './craft.mjs'

const WHITE = '#f3f5f3', ORANGE = '#ee8038', NAVY = '#1c3853'

// ── 동체. 코끝에서 완만하게 오르다가 앞유리에서 꺾여 지붕으로 이어진다.
const hull = hullOf({
  roof: curve([[6.4, 0.34], [6.32, 0.21], [6.15, 0.09], [5.8, -0.06], [5.4, -0.17], [5.08, -0.25], [4.98, -0.31], [4.6, -0.6], [4.25, -0.83], [3.9, -0.93], [3.3, -0.98], [-1.6, -0.98], [-3.2, -0.9], [-4.8, -0.74], [-6, -0.6], [-6.6, -0.5]]),
  belly: curve([[6.4, 0.44], [6.32, 0.55], [6.15, 0.65], [5.8, 0.77], [5.2, 0.88], [4.4, 0.94], [3.4, 0.95], [-1.8, 0.95], [-3, 0.8], [-4.4, 0.42], [-5.6, 0.02], [-6.6, -0.3]]),
  half: curve([[6.4, 0.05], [6.32, 0.17], [6.15, 0.28], [5.8, 0.44], [5.2, 0.64], [4.4, 0.84], [3.4, 0.94], [2.4, 0.96], [-1.6, 0.96], [-3.4, 0.74], [-5.2, 0.38], [-6.6, 0.09]]),
  waist: curve([[6.4, 0.4], [5.2, 0.24], [4, 0.06], [3, 0], [-1.6, 0], [-3.4, -0.08], [-6.6, -0.4]]),
})

// ── 날개. 앞전, 시위, 두께비는 물리 모델의 폭과 면적에 맞춘 사다리꼴이고 끝은 위로 휜다.
const RISE = Math.atan2(1.1, 7.8), wingAt = y => { const t = (y - 0.7) / 7.8; return { le: [1.25 - 0.9 * t, y, 0.5 - 1.1 * t], chord: 2.4 - 1.1 * t, thick: 0.15 - 0.04 * t, up: [0, -Math.sin(RISE), -Math.cos(RISE)], s: (y - 0.55) / Math.cos(RISE) } }
const BEND = 8.1
const FLAP = [1.02, 4.73], AILERON = [4.97, 8.08]
const tailAt = y => { const t = (y - 0.15) / 2.65; return { le: [-4.95 - 0.4 * t, y, -0.55 - 0.05 * t], chord: 1.45 - 0.5 * t, thick: 0.1, up: [0, 0, -1], s: y } }
const finAt = z => { const t = (-0.5 - z) / 2.25; return { le: [-3.9 - 1.45 * t, 0, z], chord: 2.5 - 1.25 * t, thick: 0.09 - 0.01 * t, up: [0, 1, 0] } }

const sheetPlan = {
  hull: { front: 6.5, length: 13.2, h: 1000 }, wing: [{ x: 8, y: 1012 }, { x: 8, y: 1362 }], tail: [{ x: 1230, y: 1012 }, { x: 1230, y: 1232 }],
  fin: { x: 8, y: 1712, front: -2.1, top: -2.86 }, pod: { x: 660, y: 1712, w: 560, h: 330, front: 2.4, length: 3.95 }, px: 134,
}

function paint(b) {
  const { a, both, box, seam, rivets, onHull, onWing, onTail, onFin, onPod } = b, xs = steps(80, t => mix(6.5, -6.7, t))

  // 배는 감색, 그 위로 주황 띠가 꼬리로 갈수록 치솟는다.
  const edge = curve([[6.5, 122], [5.6, 110], [4.4, 104], [-1.2, 104], [-2.6, 93], [-3.8, 66], [-4.8, 34], [-5.6, 10], [-6.7, 2]]), band = curve([[6.5, 6], [4, 8.5], [-1, 9.5], [-3, 20], [-4.6, 26], [-6.7, 10]])
  both(s => {
    a.put(area([...xs.map(x => onHull(x, edge(x), s)), ...[...xs].reverse().map(x => onHull(x, 180, s))]), { fill: NAVY, rough: 0.26 })
    a.put(area([...xs.map(x => onHull(x, Math.max(0, edge(x) - band(x)), s)), ...[...xs].reverse().map(x => onHull(x, edge(x), s))]), { fill: ORANGE, rough: 0.28 })
    a.put(line(xs.filter(x => x > -4.9).map(x => onHull(x, Math.max(0, edge(x) - band(x) - 2.6), s))), { stroke: ORANGE, width: 3 })
  })
  // 눈부심을 막는 무광 코
  a.put(area([...steps(12, t => onHull(mix(6.24, 5.06, t), mix(12, 27, t ** 0.7), 1)), ...steps(12, t => onHull(mix(5.06, 6.24, t), mix(27, 12, t ** 1.4), -1))]), { fill: '#2b3136', rough: 0.92 })

  // 이음선과 못
  for (const x of [5.94, 5.1, 3.36, 2.72, 1.98, 1.22, 0.47, -0.28, -1.03, -1.78, -2.55, -3.6, -4.5, -5.3]) b.ring(x, x < 5.9)
  for (const deg of [20, 88, 138]) b.stringer(deg, 5.1, -5.3)

  // 조종실 유리: 앞 두 장, 옆 두 장씩. 테두리를 굵게 두르고 유리를 얹는다.
  both(s => {
    b.pane([[4.98, 5], [4.34, 5], [4.2, 37], [4.74, 44]], s)
    b.pane([[4.62, 50], [4.12, 42], [3.72, 43], [3.72, 66], [4.32, 70]], s)
    b.pane([[3.52, 46], [3.12, 47], [3.12, 67], [3.52, 66]], s)
  })

  // 객실 창. 몇 개는 햇빛 가리개를 내렸다.
  const cabin = [2.35, 1.6, 0.85, 0.1, -0.65, -1.4, -2.15]
  both(s => cabin.forEach((x, i) => {
    b.window(x, 63, 0.29, 0.38, s)
    const drawn = [0, 0.35, 0, 0.6, 0, 0, 0.45][(i + (s > 0 ? 0 : 3)) % 7]
    if (drawn) a.put(box(x, 63 - (1 - drawn) * 11.3, 0.27, 0.36 * drawn, 8, s), { fill: '#b9bbb4', opacity: 0.8 })
  }))

  // 문과 비상구
  b.hatch(-3.06, 72, 0.74, 1.14, -1); b.hatch(-3.06, 72, 0.74, 1.14, 1)
  both(s => { a.put(box(-3.06, 58, 0.27, 0.32, 13, s), { fill: '#1b2226', rough: 0.7 }); a.put(box(-3.06, 58, 0.23, 0.28, 11, s), { fill: '#14202a', rough: 0.06, metal: 0.2 }); a.put(box(-2.84, 76, 0.11, 0.045, 3, s), { fill: '#8d979d', stroke: '#3c454b', width: 1.4, rough: 0.3, metal: 0.8 }) })
  both(s => { b.hatch(0.1, 66, 0.56, 0.72, s); b.hatch(5.56, 80, 0.5, 0.36, s, 6); for (const x of [5.4, 5.72]) a.put(box(x, 72, 0.05, 0.03, 1, s), { fill: '#7c878d', rough: 0.3, metal: 0.8 }) })

  // 글자. 왼쪽은 앞에서 뒤로, 오른쪽은 뒤에서 앞으로 읽힌다.
  b.write('WAYPOINT', 0.55, 27, 0.27, NAVY, 7)
  b.write('WP-H12', -4.12, 92, 0.2, WHITE, 5)
  b.write('EXIT', 0.1, 88, 0.055, '#b6402e', 1.5)

  // 날개와 수평꼬리: 앞전의 고무 제빙 장치, 이음선, 디딤판, 주유구
  b.plain(onWing, 9, 2.5, '#e8ecec', '#dfe4e5')
  b.surface(onWing, wingAt, 0.55, BEND, side => {
    if (side > 0) {
      const walk = [[0.62, 0.12], [1.42, 0.12], [1.42, 0.72], [0.62, 0.72]].map(([y, f]) => onWing(side, wingAt(y).s, f * wingAt(y).chord))
      a.put(area(walk), { fill: '#626c72', stroke: '#30373b', width: 3, rough: 0.96 })
      b.spot(side, wingAt(5.1), 0.4, 9, { fill: '#cdd4d6', stroke: '#5d686f', width: 2, rough: 0.3, metal: 0.8 })
    } else for (let y = 1.3; y < 7.6; y += 0.75) b.spot(side, wingAt(y), 0.4, 11, { fill: '#d5dbdd', stroke: '#8b969c', width: 1.6 })
    // 조종면의 앞쪽에 난 틈과 작은 조절판
    const w = wingAt(6.4); a.put(area([onWing(side, w.s - 0.45, 0.93 * w.chord), onWing(side, w.s + 0.45, 0.93 * w.chord), onWing(side, w.s + 0.45, 1.01 * w.chord), onWing(side, w.s - 0.45, 1.01 * w.chord)]), { fill: ORANGE, stroke: LINE, width: 1.4 })
    // 휘어 오른 날개 끝은 주황에 흰 빗금
    const s0 = wingAt(BEND).s + 0.2; a.put(area([onWing(side, s0, -0.05), onWing(side, 9, -0.05), onWing(side, 9, 1.7), onWing(side, s0 + 0.26, 1.7)]), { fill: ORANGE, rough: 0.28 })
    a.put(area([onWing(side, s0 + 0.2, -0.05), onWing(side, s0 + 0.27, -0.05), onWing(side, s0 + 0.53, 1.7), onWing(side, s0 + 0.46, 1.7)]), { fill: WHITE })
  })
  b.plain(onTail, 3, 1.55, '#e8ecec', '#e8ecec', 0.34)
  b.surface(onTail, tailAt, 0.12, 2.8, side => a.put(area([onTail(side, 2.42, -0.05), onTail(side, 3, -0.05), onTail(side, 3, 1.55), onTail(side, 2.24, 1.55)]), { fill: ORANGE, rough: 0.28 }))

  // 수직꼬리: 주황 바탕에 하늬바람을 뜻하는 세 줄기
  a.put(area([onFin(-2, -2.9), onFin(-6.9, -2.9), onFin(-6.9, -0.3), onFin(-2, -0.3)]), { fill: ORANGE, rough: 0.28 })
  a.put(area([onFin(-2, -0.3), onFin(-2, -0.72), onFin(-3.9, -0.78), onFin(-5.2, -0.86), onFin(-6.9, -1.08), onFin(-6.9, -0.3)]), { fill: NAVY, rough: 0.28 })
  for (const [z, w, reach] of [[-1.24, 15, 0], [-1.58, 11, 0.16], [-1.88, 7, 0.32]]) a.put(line(steps(24, t => { const x = mix(-4.35 - reach, -6.75, t); return onFin(x, z - 0.36 * t ** 2 + 0.09 * Math.sin(t * 5.6)) })), { stroke: WHITE, width: w })
  const finEdge = steps(20, t => finAt(mix(-0.6, -2.72, t)))
  a.put(area([...finEdge.map(s => onFin(s.le[0] + 0.06, s.le[2])), ...[...finEdge].reverse().map(s => onFin(s.le[0] - 0.05 * s.chord, s.le[2]))]), { fill: '#23292d', rough: 0.78 })
  for (const f of [0.28, 0.5]) { const d = line(finEdge.map(s => onFin(s.le[0] - f * s.chord, s.le[2]))); seam(d, 1.1); rivets(line(finEdge.map(s => onFin(s.le[0] - (f + 0.014) * s.chord, s.le[2])))) }
  for (const z of [-1.1, -1.65, -2.2]) { const s = finAt(z); seam(line([onFin(s.le[0] - 0.06 * s.chord, z), onFin(s.le[0] - 0.68 * s.chord, z)]), 1.1) }

  // 엔진 덮개: 앞은 주황, 배기구 뒤는 그을림
  const long = (d0, d1) => [onPod(2.42, d0), onPod(-1.55, d0), onPod(-1.55, d1), onPod(2.42, d1)]
  a.put(area(long(-180, 180)), { fill: WHITE, rough: 0.3 })
  for (const s of [1, -1]) { a.put(area(long(s * 116, s * 180)), { fill: NAVY, rough: 0.28 }); a.put(area(long(s * 107, s * 116)), { fill: ORANGE, rough: 0.28 }) }
  a.put(area([onPod(2.42, -180), onPod(2.12, -180), onPod(2.12, 180), onPod(2.42, 180)]), { fill: ORANGE, rough: 0.28 })
  for (const x of [2.1, 1.72, 0.92, 0.2, -0.6]) { seam(line([onPod(x, -180), onPod(x, 180)]), 1.2); rivets(line([onPod(x - 0.03, -180), onPod(x - 0.03, 180)])) }
  for (const s of [1, -1]) {
    seam(line([onPod(2.1, s * 40), onPod(0.2, s * 40)]), 1.2)
    for (let i = 0; i < 6; i++) a.put(line([onPod(0.82 - i * 0.07, s * 58), onPod(0.82 - i * 0.07, s * 78)]), { stroke: '#2b3238', width: 2.6 })
    for (const x of [1.95, 1.5, 1.1]) a.put(line([onPod(x + 0.04, s * 42), onPod(x - 0.04, s * 42)]), { stroke: '#5d686f', width: 3.4 })
    const [x0, y0] = onPod(1.15, s * 96), [x1] = onPod(-1.5, 0)
    a.defs.push(`<linearGradient id="soot${s}" x1="0" x2="1"><stop offset="0" stop-color="#1a1512" stop-opacity=".62"/><stop offset=".35" stop-color="#1a1512" stop-opacity=".3"/><stop offset="1" stop-color="#1a1512" stop-opacity="0"/></linearGradient>`)
    a.raw(`<ellipse cx="${(x0 + x1) / 2}" cy="${y0}" rx="${(x1 - x0) / 2}" ry="17" fill="url(#soot${s})" filter="url(#soft)"/>`)
    const text = letters('HANI 12', (u, v) => s < 0 ? onPod(1.7 - u * 0.12, -(66 + v * 16)) : onPod(1.7 - lettersWidth('HANI 12') * 0.12 + u * 0.12, 66 + v * 16)); a.put(text.d, { stroke: NAVY, width: 2.2 })
  }

  a.defs.push('<filter id="soft"><feGaussianBlur stdDeviation="5"/></filter>')
}

/** 날개와 꼬리 말고 붙는 것. 오른쪽만 만드는 wing은 뒤집어 양쪽에 쓴다. */
function parts(kit) {
  const { near, pick, ball, both, end: curl } = kit
  // 날개가 붙는 자리의 불룩한 덮개
  const swell = curve([[2.25, 0.02], [1.9, 0.5], [1.2, 0.95], [0.2, 1.14], [-0.9, 1.1], [-1.7, 0.74], [-2.4, 0.02]])
  const fairing = sheet('part', steps(pick(22, 8), t => { const x = mix(2.25, -2.4, t), w = swell(x); return Array.from({ length: pick(28, 10) }, (_, j) => { const a = j / pick(28, 10) * 2 * Math.PI, [s, c] = [Math.sin(a), Math.cos(a)]; return [x, w * Math.sign(s) * Math.abs(s) ** 0.85, 0.55 - Math.sign(c) * Math.abs(c) ** 0.85 * (c > 0 ? 0.24 : 0.43) * Math.min(1, w * 1.5)] }) }), { closed: true, color: rgb(NAVY) })
  const fittings = near ? [
    ...blade(2.1, -0.97, 0.26, -1, TONE.pale), ...blade(-0.9, -0.97, 0.2, -1, TONE.pale), ...blade(1.4, 0.93, 0.11, 1, rgb(NAVY)),
    ...lathe('part', [0.6, 0, -0.965], [0, 0, -1], [[0, 0.09], [0.018, 0.085], [0.03, 0.05], [0.034, 0.002]], { seg: 16, color: TONE.pale }),
    ...both([...pipe('metal', [[5.62, 0.5, 0.3], [5.62, 0.6, 0.33], [5.68, 0.63, 0.33], [5.92, 0.63, 0.33]], t => 0.014 - 0.005 * t, { seg: 8, color: TONE.steel })]),
    // 앞유리 닦개
    ...both([...pipe('part', [hull(5.02, 26), hull(4.9, 24), hull(4.62, 12)].map(p => add(p, [0.022, 0, -0.018])), 0.009, { seg: 6, color: TONE.dark }), ...pipe('part', [hull(4.78, 20), hull(4.46, 7)].map(p => add(p, [0.018, 0, -0.02])), 0.011, { seg: 6, color: TONE.dark, squash: 0.6 })]),
    ...ball('white', [-6.64, 0, -0.4], 0.035, 1.4),
  ] : []

  const tipLe = curl[Math.round(curl.length * 0.32)].le
  const lamps = near ? { L: ball('red', [tipLe[0] + 0.02, -tipLe[1], tipLe[2]], 0.035, 2), R: ball('green', [tipLe[0] + 0.02, tipLe[1], tipLe[2]], 0.035, 2) } : { L: ball('red', [tipLe[0], -tipLe[1], tipLe[2]], 0.05), R: ball('green', [tipLe[0], tipLe[1], tipLe[2]], 0.05) }

  // 엔진 덮개와 흡입구, 배기관
  const up = curve([[2.36, 0.25], [2.28, 0.3], [2, 0.36], [1.3, 0.41], [0.5, 0.42], [-0.3, 0.36], [-1, 0.22], [-1.5, 0.04]]), down = curve([[2.36, 0.42], [2.2, 0.47], [1.6, 0.51], [0.7, 0.5], [-0.3, 0.38], [-1, 0.2], [-1.5, 0.04]])
  const pod = turboprop(kit, { y: 2.35, z: 0.18, up, down, xs: [2.36, 2.33, 2.28, ...steps(pick(20, 6), t => mix(2.2, -1.5, t))], mouth: [2.37, 0.325, 0.19, 0.058], stubs: [[1.72, 0.3, 0.05], [1.56, 0.42, 0.06], [1.38, 0.475, 0.07], [1.12, 0.5, 0.08]] })
  const tipEnd = curl.at(-3)
  return {
    body: [...fairing, ...fittings], wing: [...near ? underwing(wingAt, { tracks: [1.75, 3.4, 4.5], wicks: [5.6, 6.6, 7.6], light: 3.35 }) : [], ...pod], lamps,
    strobe: [...both(ball('white', [tipEnd.le[0] - tipEnd.chord - 0.02, tipEnd.le[1], tipEnd.le[2]], 0.045)), ...ball('white', [-6.69, 0, -0.4], 0.045)],
    beacon: [...ball('red', [finAt(-2.8).le[0] - 0.75, 0, -2.84], 0.055), ...ball('red', [-0.6, 0, 0.99], 0.055)],
  }
}

export const HANI12 = {
  id: 'hani12', sheet: sheetPlan, base: WHITE, girth: () => 0.96, paint, hull, parts,
  stations: pick => [...steps(pick(16, 5), t => 6.4 - 1.32 * t ** 1.6), ...steps(pick(16, 4), t => mix(5.05, 4.1, t)), ...steps(pick(38, 8), t => mix(3.95, -6.6, t))],
  wing: { at: wingAt, root: 0.55, inner: 1, outer: BEND, n: [15, 4], flap: FLAP, aileron: AILERON, end: pick => winglet(wingAt, { bend: BEND, arc: 0.42, high: 0.44, end: 76 * DEG, chord: 0.46, back: -0.42, rise: RISE, n: pick(16, 5) }) },
  tail: { at: tailAt, root: 0.05, tip: 2.74, n: [7, 2], elevator: [0.2, 2.72], hinge: [-5.95, 0, -0.575], round: [[2.79, 0.985], [2.83, 0.93], [2.855, 0.8]].map(([y, k]) => { const s = tailAt(y); return { ...s, le: add(s.le, [-(1 - k) * 0.3, 0, 0]), chord: s.chord * k, thick: s.thick * k ** 2 } }) },
  fin: {
    at: finAt, from: -0.42, to: -2.68, n: [9, 3], rudder: [-0.52, -2.66], post: [-0.5, -2.75],
    cap: pick => pick([-2.68, -2.75, -2.79, -2.81], [-2.68, -2.75]).map((z, i) => { const s = finAt(z), k = [1, 0.97, 0.88, 0.7][i]; return { ...s, le: add(s.le, [-(1 - k) * 0.35, 0, 0]), chord: s.chord * k, thick: s.thick * k ** 2 } }),
    // 등에서 수직꼬리로 이어지는 지느러미
    extra: [[-0.84, -0.96, -1.08, -1.2].map((z, i) => ({ le: [mix(-2.2, finAt(-1.2).le[0], (i / 3) ** 0.75), 0, z + (i ? 0 : 0.04)], chord: mix(2.4, 0.6, i / 3), thick: mix(0.075, 0.1, i / 3), up: [0, 1, 0] }))],
  },
  props: { at: [2.5, 2.35, 0.18] }, gear: { top: 0.55, door: NAVY },
}
export const hani12Exterior = (toGl, note, spec, detail) => airframe(toGl, note, HANI12, spec, detail)
