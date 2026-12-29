// 루멘 S. 뒤로 퍼지는 빛줄기를 두른 가늘고 긴 관측기. 모양과 도장은 모두 지어낸 것이며 실제 기종이나 기관을 따르지 않는다.
import { airframe, area, barrel, blade, bubble, hullOf, line, LINE, pack, closing, straight, TONE, turboprop, underwing, winglet } from './airframe.mjs'
import { between, buildCockpit, rolledHood, STEEL, tub } from './cockpit.mjs'
import { curve, DEG, grains, lathe, pipe, rim, steps } from './craft.mjs'
import { add, mix, rgb, unit } from './glb.mjs'

const WHITE = '#f4f7fa', SKY = '#6fa8f5', PALE = '#c2dafb', NAVY = '#26406b'

const shape = {
  roof: curve([[5.4, 0.35], [5.33, 0.22], [5.1, 0.09], [4.7, -0.04], [4.2, -0.15], [3.5, -0.26], [2.5, -0.42], [1.4, -0.52], [0, -0.54], [-1.6, -0.52], [-3.4, -0.52], [-5, -0.55], [-6.6, -0.6]]),
  belly: curve([[5.4, 0.46], [5.32, 0.58], [5.05, 0.68], [4.4, 0.77], [3.2, 0.82], [1, 0.82], [-0.8, 0.74], [-2.4, 0.42], [-4.2, -0.02], [-6.6, -0.42]]),
  half: curve([[5.4, 0.05], [5.32, 0.17], [5.05, 0.29], [4.4, 0.45], [3.5, 0.57], [2.5, 0.64], [1, 0.66], [-0.8, 0.57], [-2.6, 0.34], [-4.4, 0.19], [-6.6, 0.07]]),
  waist: curve([[5.4, 0.4], [4, 0.24], [2.5, 0.15], [-0.8, 0.1], [-3, -0.14], [-6.6, -0.51]]),
}
const hull = hullOf(shape), girth = x => (shape.half(x) + (shape.belly(x) - shape.roof(x)) / 2) / 2, RISE = Math.atan2(1.5, 13.5)
const wingAt = straight([0.9, 0.5, 0.3, 1.9, 0.15], [0.3, 14, -1.2, 0.75, 0.11]), tailAt = straight([-5.35, 0.03, -2.52, 1.05, 0.1], [-5.65, 2.6, -2.56, 0.65, 0.09]), finAt = straight([-4.1, 0, -0.3, 2, 0.1], [-5.3, 0, -2.55, 1.1, 0.09])

function paint(b) {
  const { a, both, box, seam, rivets, onHull, onWing, onTail, onFin, onPod } = b
  // 조종실 아래에서 꼬리로 퍼지는 빛줄기
  const beam = (d0, d1, fill, from = [4.7, 118]) => both(s => a.put(area([onHull(...from, s), ...steps(20, t => onHull(mix(from[0], -6.8, t), mix(from[1], d0, t ** 0.9), s)), ...steps(20, t => onHull(mix(-6.8, from[0], t), mix(d1, from[1], 1 - (1 - t) ** 0.9), s))]), { fill, rough: 0.27 }))
  both(s => a.put(area([...steps(40, t => onHull(mix(5.6, -6.8, t), curve([[5.6, 132], [4.6, 118], [-1, 122], [-6.8, 104]])(mix(5.6, -6.8, t)), s)), onHull(-6.8, 180, s), onHull(5.6, 180, s)]), { fill: NAVY, rough: 0.28 }))
  beam(104, 78, SKY); beam(62, 48, PALE); beam(36, 26, SKY); beam(16, 10, PALE)
  a.put(area([...steps(12, t => onHull(mix(5.2, 4.2, t), mix(12, 34, t ** 0.7), 1)), ...steps(12, t => onHull(mix(4.2, 5.2, t), mix(34, 12, t ** 1.4), -1))]), { fill: '#2a3036', rough: 0.92 })

  for (const x of [4.95, 4.2, 1.1, 0.4, -0.3, -1, -1.7, -2.6, -3.5, -4.4, -5.3]) b.ring(x, x < 4.9)
  for (const deg of [30, 92, 140]) b.stringer(deg, 4.6, -5.6)
  // 관측 장비의 덮개, 짐칸과 정비구
  both(s => { b.hatch(0.05, 96, 0.9, 0.5, s, 10); b.hatch(-1.35, 92, 0.52, 0.44, s, 10); for (const x of [-0.25, 0.35]) a.put(box(x, 70, 0.06, 0.03, 1, s), { fill: '#7c878d', rough: 0.3, metal: 0.8 }) })
  for (const x of [2.6, 1.9]) a.put(box(x, 180, 0.42, 0.34, 8, 1), { fill: '#101a22', stroke: '#5b6a78', width: 5, rough: 0.05, metal: 0.25 })
  both(s => a.put(area([onHull(2.16, 60, s), onHull(2.1, 60, s), onHull(2.1, 128, s), onHull(2.16, 128, s)]), { fill: '#b6402e' }))
  b.write('WAYPOINT', -2.1, 52, 0.17, NAVY, 5); b.write('LUMEN S', 0.62, 58, 0.15, NAVY, 4); b.write('WP-LS1', -4.65, 72, 0.15, WHITE, 4)

  b.plain(onWing, 14.6, 2.1, '#eaf0f5', '#dfe7ee')
  const ray = (side, list) => { for (const [y0, y1, fill] of list) a.put(area([onWing(side, wingAt(9.6).s, 0.2), onWing(side, 15, y0), onWing(side, 15, y1)]), { fill, rough: 0.28 }) }
  b.surface(onWing, wingAt, 0.5, 13.3, side => {
    ray(side, [[-0.35, 0.02, SKY], [0.2, 0.42, PALE], [0.56, 0.95, SKY], [1.1, 1.3, PALE]])
    const spot = side > 0 ? [[3.6, 0.34], [7.2, 0.34]] : [[1.6, 0.4], [4.4, 0.4], [6, 0.4], [8, 0.4]]
    for (const [y, f] of spot) b.spot(side, wingAt(y), f, 8, { fill: '#d2dbe1', stroke: '#8b969c', width: 1.8, rough: 0.3, metal: 0.6 })
    if (side > 0) a.put(area([[0.72, 0.14], [1.2, 0.14], [1.2, 0.7], [0.72, 0.7]].map(([y, f]) => onWing(side, wingAt(y).s, f * wingAt(y).chord))), { fill: '#66727c', stroke: '#30373b', width: 3, rough: 0.96 })
    const w = wingAt(11.4); a.put(area([[-0.55, 0.93], [0.55, 0.93], [0.55, 1.01], [-0.55, 1.01]].map(([d, f]) => onWing(side, w.s + d, f * w.chord))), { fill: PALE, stroke: LINE, width: 1.2 })
  }, { gap: 0.9 })
  b.plain(onTail, 2.9, 1.2, '#eaf0f5', '#dfe7ee', 0.34)
  b.surface(onTail, tailAt, 0.12, 2.55, side => { for (const [y0, y1, fill] of [[-0.1, 0.1, SKY], [0.24, 0.4, PALE], [0.55, 0.85, SKY]]) a.put(area([onTail(side, 1.1, 0.2), onTail(side, 3, y0), onTail(side, 3, y1)]), { fill, rough: 0.28 }) }, { gap: 0.6 })

  // 수직꼬리: 앞 아래에서 뒤로 퍼지는 빛
  const fan = (z0, z1, fill) => a.put(area([onFin(-3.6, -0.35), onFin(-7, z0), onFin(-7, z1)]), { fill, rough: 0.28 })
  a.put(area([onFin(-2, -3), onFin(-7, -3), onFin(-7, 0), onFin(-2, 0)]), { fill: WHITE, rough: 0.28 })
  fan(0.2, -0.75, NAVY); fan(-0.95, -1.75, SKY); fan(-1.95, -2.6, PALE); fan(-2.8, -3.9, SKY); fan(-4.3, -5.2, PALE)
  const edge = steps(20, t => finAt(mix(-0.9, -2.5, t)))
  a.put(area([...edge.map(s => onFin(s.le[0] + 0.05, s.le[2])), ...[...edge].reverse().map(s => onFin(s.le[0] - 0.05 * s.chord, s.le[2]))]), { fill: '#23292d', rough: 0.78 })
  for (const f of [0.28, 0.5]) { seam(line(edge.map(s => onFin(s.le[0] - f * s.chord, s.le[2]))), 1.1); rivets(line(edge.map(s => onFin(s.le[0] - (f + 0.014) * s.chord, s.le[2])))) }

  const band = (x0, x1, d0, d1) => area([onPod(x0, d0), onPod(x1, d0), onPod(x1, d1), onPod(x0, d1)])
  a.put(band(2.1, -1.5, -180, 180), { fill: WHITE, rough: 0.3 })
  a.defs.push('<filter id="soft"><feGaussianBlur stdDeviation="4"/></filter>')
  for (const s of [1, -1]) {
    a.put(band(2.1, -1.5, s * 122, s * 180), { fill: NAVY, rough: 0.28 }); a.put(area([onPod(1.7, s * 112), onPod(-1.5, s * 66), onPod(-1.5, s * 100)]), { fill: SKY, rough: 0.28 })
    for (let i = 0; i < 5; i++) a.put(line([onPod(0.7 - i * 0.06, s * 52), onPod(0.7 - i * 0.06, s * 74)]), { stroke: '#2b3238', width: 2.2 })
    const [x0, y0] = onPod(0.95, s * 98), [x1] = onPod(-1.2, 0)
    a.defs.push(`<linearGradient id="soot${s}" x1="0" x2="1"><stop offset="0" stop-color="#1a1512" stop-opacity=".5"/><stop offset="1" stop-color="#1a1512" stop-opacity="0"/></linearGradient>`)
    a.raw(`<ellipse cx="${(x0 + x1) / 2}" cy="${y0}" rx="${(x1 - x0) / 2}" ry="10" fill="url(#soot${s})" filter="url(#soft)"/>`)
  }
  a.put(band(2.1, 1.84, -180, 180), { fill: SKY, rough: 0.28 })
  for (const x of [1.82, 1.4, 0.85, 0.2, -0.5]) { seam(line([onPod(x, -180), onPod(x, 180)]), 1.2); rivets(line([onPod(x - 0.03, -180), onPod(x - 0.03, 180)])) }
}

function parts(kit) {
  const { ball, both, end } = kit, xs = (x0, x1, n) => steps(n, t => mix(x0, x1, (1 - Math.cos(t * Math.PI)) / 2)), white = rgb(WHITE)
  const pod = turboprop(kit, {
    y: 2.6, z: 0.05, stubR: 0.056, xs: [2, 1.98, 1.94, ...steps(20, t => mix(1.86, -1.4, t))],
    up: curve([[2, 0.19], [1.92, 0.23], [1.6, 0.28], [1, 0.31], [0.2, 0.3], [-0.6, 0.2], [-1.4, 0.03]]), down: curve([[2, 0.31], [1.85, 0.35], [1.4, 0.39], [0.6, 0.37], [-0.4, 0.24], [-1.4, 0.03]]),
    mouth: [2.01, 0.245, 0.13, 0.042], stubs: [[1.42, 0.22, 0.04], [1.3, 0.31, 0.05], [1.17, 0.352, 0.06], [0.98, 0.37, 0.07]],
  })
  const knee = end[Math.round(end.length * 0.3)].le, tip = end.at(-3), left = p => [p[0], -p[1], p[2]], lamp = add(knee, [0.02, 0, 0])
  // 기수 아래의 관측용 유리 공과 이를 받치는 목
  const eye = [4.42, 0, 0.79], globe = (r, squash = 1) => steps(16, t => [Math.cos(t * Math.PI) * -r * squash, Math.sin(t * Math.PI) * r])
  return {
    body: [
      ...bubble({ x: [4.55, 0.95], half: 0.455, high: 0.8, z: -0.2, bows: [[0.23, 0.022], [0.56, 0.02], [0.78, 0.018]], color: white, rail: 0.028 }),
      ...lathe('glass', eye, [0, 0, -1], globe(0.175), { seg: 28 }), ...lathe('part', [4.42, 0, 0.72], [0, 0, 1], [[-0.05, 0.2], [0.02, 0.205], [0.045, 0.19], [0.05, 0.172]], { seg: 28, color: TONE.dark, caps: false }),
      ...lathe('metal', add(eye, [0.12, 0, 0.066]), unit([1, 0, 0.5]), [[0.028, 0.068], [0.05, 0.066], [0.052, 0.054], [0.04, 0.05]], { seg: 24, color: STEEL, caps: false }),
      ...blade(-0.6, -0.53, 0.22, -1, white), ...blade(-1.9, -0.52, 0.18, -1, white), ...blade(0.7, 0.81, 0.09, 1, rgb(NAVY)),
      // 등 위의 낮은 안테나 덮개
      ...barrel('part', xs(0.5, -0.5, 14), { z: -0.52, w: curve([[0.5, 0.02], [0, 0.2], [-0.5, 0.02]]), up: curve([[0.5, 0.01], [0, 0.09], [-0.5, 0.01]]), color: white, seg: 18 }),
      ...pipe('metal', [[5.36, 0, 0.4], [5.5, 0, 0.4]], t => 0.014 - 0.006 * t, { seg: 8, color: STEEL }),
    ],
    wing: [...underwing(wingAt, { tracks: [1.5, 4, 5.8], wicks: [8, 9.6, 11.2, 12.8], light: 4.4, k: 0.8, color: rgb('#e6edf2') }), ...pod],
    center: barrel('part', xs(-5.1, -6.65, 16), { z: -2.55, w: curve([[-5.1, 0.01], [-5.4, 0.07], [-6, 0.09], [-6.65, 0.01]]), up: curve([[-5.1, 0.01], [-5.5, 0.09], [-6.65, 0.01]]), square: 2, seg: 16, color: rgb(SKY) }),
    lamps: { L: ball('red', left(lamp), 0.03, 2), R: ball('green', lamp, 0.03, 2) },
    strobe: [...both(ball('white', add(tip.le, [-tip.chord - 0.02, 0, 0]), 0.04)), ...ball('white', [-6.66, 0, -2.55], 0.04)],
    beacon: [...ball('red', [-6, 0, -2.66], 0.05), ...ball('red', [-0.5, 0, 0.75], 0.05)],
  }
}

export const exterior = (toGl, note, spec) => airframe(toGl, note, {
  id: 'lumenS', base: WHITE, girth, hull, paint, parts, glass: true, dirt: 0.14,
  sheet: pack({ hull: [5.6, 12.4, 4.6], wing: [14.45, 2.05], tail: [2.85, 1.25], fin: [-2.6, -2.95, 4, 2.9], pod: [2.15, 3.65, 2.2] }),
  stations: pick => [...steps(18, t => 5.4 - 1.2 * t ** 1.7), ...steps(14, t => mix(4.1, 1.2, t)), ...steps(34, t => mix(1, -6.6, t))],
  wing: { at: wingAt, root: 0.5, inner: 1.1, outer: 13.25, n: [16, 4], flap: [0.85, 6.5], aileron: [6.8, 13.2], end: () => winglet(wingAt, { bend: 13.25, arc: 0.55, high: 0.65, end: 74 * DEG, chord: 0.3, back: -0.28, rise: RISE, n: 16 }) },
  tail: { at: tailAt, root: 0.03, tip: 2.48, n: [7, 2], round: closing(tailAt, 2.48, 0.13), elevator: [0.13, 2.42], hinge: [-6.08, 0, -2.54] },
  fin: { at: finAt, from: -0.4, to: -2.53, n: [9, 3], cap: () => closing(finAt, -2.53, -0.03), rudder: [-0.62, -2.4], post: [-0.6, -2.5], extra: [[-0.46, -0.6, -0.76, -0.95].map((z, i) => ({ le: [mix(-2.7, finAt(-0.95).le[0], (i / 3) ** 0.78), 0, z], chord: mix(2, 0.5, i / 3), thick: mix(0.06, 0.1, i / 3), up: [0, 1, 0] }))] },
  props: { at: [2.12, 2.6, 0.05], r: 0.95, blades: 3, tip: rgb('#ffffff'), spinner: rgb('#dfeafc'), wide: 0.95 },
  gear: { top: { nose: 0.55, main: 0.33 }, k: 0.94, nose: 'fork', main: 'fork', door: NAVY },
}, spec)

// ── 조종석. 밝은 회색 판과 흰 가죽, 사방이 트인 덮개
const tone = { hide: rgb('#dcd9cf'), ink: rgb('#20282d'), plate: rgb('#b4bec4'), pale: rgb('#c0c8cc'), frame: rgb('#e4e9ec'), kick: rgb('#8d989f'), cloth: rgb('#7ba0d4'), carpet: rgb('#58646d'), accent: '#5f9cf2' }
const room = tub({ bows: [[1.02, 0.26, 0.4, 0.013], [-0.42, 0.02, 0.5, 0.013], [-1.7, -0.08, 0.36, 0.013]], ledge: 0.19, sill: [0.17, 0.042, 0.028] })
/** 코르크 손잡이와 가죽 띠를 두른 가는 조종간 */
const stick = ({ INK, AMBER }) => [
  ...pipe('metal', [[0, 0, 0.04], [-0.004, 0, -0.04], [-0.012, 0, -0.08]], 0.0065, { seg: 12, color: STEEL }), ...lathe('part', [0, 0, 0.05], [0, 0, -1], steps(20, t => [t * 0.06, mix(0.042, 0.009, t ** 0.8) * (1 + 0.08 * Math.cos(t * Math.PI * 10))]), { seg: 24, color: rgb('#c9c5b9') }),
  ...pipe('part', steps(20, t => [mix(-0.01, -0.028, t), 0, mix(-0.07, -0.158, t)]), t => 0.0105 + 0.0045 * Math.sin(t * Math.PI * 0.9) + 0.003 * t, { seg: 20, color: rgb('#c08f5c') }),
  ...[0.12, 0.86].flatMap(t => rim('metal', steps(23, k => { const a = k * 2 * Math.PI, r = 0.0125 + 0.003 * t; return [mix(-0.01, -0.028, t) + Math.cos(a) * r, Math.sin(a) * r, mix(-0.07, -0.158, t)] }).slice(0, -1), [0, 0, -1], [[-0.002, -0.0022], [0.0018, -0.002], [0.0018, 0.002], [-0.002, 0.0022]], { color: STEEL })),
  ...lathe('gloss', [-0.028, 0, -0.157], unit([-0.2, 0, -1]), [[0, 0.0128], [0.004, 0.012], [0.0065, 0.008], [0.007, 0.001]], { seg: 24, color: AMBER }), ...lathe('part', [-0.0305, 0, -0.168], unit([-0.2, 0, -1]), [[-0.004, 0.005], [0.0002, 0.004]], { seg: 12, color: INK }),
]
export const cockpit = (toGl, note, layout) => buildCockpit(toGl, note, layout, {
  id: 'lumenS', name: 'LUMEN S', plaque: 0.496, wallM: 0.72, teeth: 34, padRough: 0.5, tone,
  art: { base: '#b4bec4', seam: '#5f6b72', glint: '#eef3f5', groove: '#66727a', mark: '#1f2a31', tick: '#3a464e', hot: '#2464c8', sun: '#a86a12', down: '#187a45', plaque: '#26406b', plaqueInk: '#e8f0fb' },
  grain: { leather: grains.suede, weave: grains.suede, powder: grains.powder }, hood: rolledHood({ stitch: '#7ba0d4', thick: 0.013, tall: 0.011 }), dividers: between([['FLAP', 'TRIM'], ['TRIM', 'BRAKE'], ['BRAKE', 'GEAR'], ['GEAR', 'LIGHT']]),
  room: kit => room({ ...kit, halfWidthM: 0.72 }), stick,
})
