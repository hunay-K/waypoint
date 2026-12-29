// 조종석을 만드는 공통 틀. 계기판과 조작면의 자리는 모두 src/cockpit/layout.ts에서 온다. 기종 파일은 색, 재질, 창과 실내, 레버와 조종간의 모양만 정한다.
// 계기판 쪽은 시선 좌표(앞, 오른쪽, 아래), 실내는 기체 축(전방, 우측, 하방)으로 만든다. 눌러도 아무 일이 없는 가짜 계기와 버튼은 넣지 않는다.
import { add, createModel, dot, mix, mul, rgb, sub, unit } from './glb.mjs'
import { boxMapped, clamp, DEG, divided, easel, finish, grains, jpeg, lathe, letters, lettersWidth, mirrored, occluder, pad, pipe, placed, png, rim, rounded, shade, sheet, steps, svg, turned } from './craft.mjs'
import sharp from 'sharp'

export const STEEL = rgb('#b9c2c8'), IVORY = rgb('#e9e4d6'), RED = rgb('#c23a2c')
/** 앞판과 조작판을 함께 담는 그림. U는 그림이 덮는 화면의 좌우, FRONT와 DESK는 위아래의 범위다. */
const SHEET = { w: 2048, h: 720 }, U = [-0.06, 1.1], FRONT = [0.47, 0.9], DESK = [0.845, 1.1], deskY = 446
/** 결 한 장이 덮는 길이(m) */
const scaleOf = { leather: 0.075, weave: 0.09, powder: 0.07 }

/**
 * 기종의 정의로 조종석 GLB를 쓴다.
 * tone: hide 덧댄 곳, ink 고무와 테, plate 판, pale 벽, kick 아래 벽, cloth 방석, carpet 바닥, accent 강조, lip 차양 윗면
 * art: 판 그림의 바탕, 이음선, 눈금과 강조의 색. plaque는 이름판이 놓이는 화면 자리다.
 * grain: leather, weave, powder 자리에 쓰는 결. wallM: 계기판이 닿는 옆벽. hood: 차양의 모양. levers: 출력 레버의 옆자리
 * room(도구): 실내, stick(도구): 조종간, controls(도구): 기본 모양을 바꾸는 조작면
 */
export async function buildCockpit(toGl, note, { cockpitOf, basisOf, HOME_VIEW, lens, PANEL_DEPTH, CONSOLE_DEPTH }, design) {
  const { EYE, SCREENS, LABELS, CONTROLS, column, stick: stickPlace } = cockpitOf(design.id), home = basisOf(HOME_VIEW), { tanX, tanY } = lens(16 / 9, 1), basis = [home.forward, home.right, home.down], { tone, art } = design
  const seen = (u, v, depth) => [depth, (u - 0.5) * 2 * tanX * depth, (v - 0.5) * 2 * tanY * depth]
  const toBody = p => basis.reduce((sum, axis, i) => add(sum, mul(axis, p[i])), EYE)
  /** 기체 좌표를 기본 시선의 화면 비율로 되돌린다. */
  const at = p => { const d = sub(p, EYE), [f, r, q] = basis.map(axis => dot(d, axis)); return [0.5 + r / f / tanX / 2, 0.5 + q / f / tanY / 2] }
  const levers = design.levers ?? [-0.0165, 0.0165]

  // ── 계기판 그림. 위는 앞판, 아래는 조작판이다.
  const perM = d => SHEET.w / ((U[1] - U[0]) * 2 * tanX * d), onFront = (u, v) => [(u - U[0]) / (U[1] - U[0]) * SHEET.w, (v - FRONT[0]) * 2 * tanY * PANEL_DEPTH * perM(PANEL_DEPTH)], onDesk = (u, v) => [(u - U[0]) / (U[1] - U[0]) * SHEET.w, deskY + (v - DESK[0]) * 2 * tanY * CONSOLE_DEPTH * perM(CONSOLE_DEPTH)]
  /** 위 줄에서 화면, 조작면과 이름표가 없는 곳 */
  const gaps = () => {
    const taken = [[SCREENS.MODE.rect.u0 - 0.012, SCREENS.MODE.rect.u1 + 0.012], ...['ASSIST', 'HDG', 'ALT'].map(id => { const [u] = at(CONTROLS[id].centerM), half = CONTROLS[id].halfM[0] / (2 * tanX * PANEL_DEPTH); return [u - half, at(LABELS[id].corners[1])[0]] })].sort((a, b) => a[0] - b[0])
    return [[0, taken[0][0]], ...taken.map((t, i) => [t[1], taken[i + 1]?.[0] ?? 1])].filter(([a, b]) => b - a > 0.014)
  }
  const paint = async () => {
    const a = easel(SHEET.w, SHEET.h, art.base, 0.62)
    const plate = (x, y, w, h, r = 9) => { const d = `M${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h - r}Q${x + w},${y + h} ${x + w - r},${y + h}H${x + r}Q${x},${y + h} ${x},${y + h - r}V${y + r}Q${x},${y} ${x + r},${y}Z`; a.put(d, { stroke: art.seam, width: 3 }); a.raw(`<path d="${d}" transform="translate(0 2)" fill="none" stroke="${art.glint}" stroke-width="1" opacity=".55"/>`) }
    const circle = (x, y, r) => `M${x - r},${y}A${r},${r} 0 1 1 ${x + r},${y}A${r},${r} 0 1 1 ${x - r},${y}Z`
    a.defs.push('<radialGradient id="screw" cx=".38" cy=".32"><stop offset="0" stop-color="#dfe5e7"/><stop offset=".6" stop-color="#8e999e"/><stop offset="1" stop-color="#4a5458"/></radialGradient>')
    let turn = 20
    const screw = (x, y, r = 5.4) => {
      turn = (turn * 73 + 31) % 180
      const [c, s] = [Math.cos(turn * DEG) * r * 0.72, Math.sin(turn * DEG) * r * 0.72]
      a.put(circle(x, y, r + 1.8), { fill: '#262d31' }); a.put(circle(x, y, r), { fill: 'url(#screw)' })
      a.put(`M${x - c},${y - s}L${x + c},${y + s}M${x + s},${y - c}L${x - s},${y + c}`, { stroke: '#2b3337', width: 1.7 })
    }
    const mark = (points, width = 2.2, color = art.mark) => a.put(points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(''), { stroke: color, width })
    const word = (text, x, y, h, color = art.mark) => a.put(letters(text, (p, q) => [x + p * h, y + (q - 0.5) * h]).d, { stroke: color, width: h * 0.15 })
    design.wash?.({ a, onFront, onDesk, SHEET })

    // 앞판: 화면마다 한 장, 위 줄에 한 장. 나사는 화면 사이의 빈 곳에 둔다.
    const m = perM(PANEL_DEPTH)
    for (const { rect: r } of [SCREENS.PRIMARY, SCREENS.MAP, SCREENS.ENGINE]) {
      const [x0, y0] = onFront(r.u0 - 0.0105, r.v0 - 0.013), [x1, y1] = onFront(r.u1 + 0.0105, 0.9)
      plate(x0, y0, x1 - x0, y1 - y0 + 20)
      for (const x of [x0 + 8.5, x1 - 8.5]) for (const v of [0.6, 0.71, 0.822]) screw(x, onFront(0, v)[1], 4.6)
    }
    { const [x0, y0] = onFront(-0.05, 0.455), [x1, y1] = onFront(1.09, 0.5605); plate(x0, y0, x1 - x0, y1 - y0) }
    for (const u of design.screws ?? gaps().flatMap(([p, q]) => q - p > 0.06 ? [p + 0.012, q - 0.012] : [(p + q) / 2])) for (const v of [0.489, 0.549]) screw(...onFront(u, v), 4.8)
    // 한 바퀴가 방위 360도인 방향 노브와 1,000 m인 고도 노브의 눈금
    for (const [id, n] of [['HDG', 12], ['ALT', 10]]) { const [cx, cy] = onFront(...at(CONTROLS[id].centerM)); for (let i = 0; i < n; i++) { const t = i / n * 2 * Math.PI, [s, c] = [Math.sin(t), -Math.cos(t)]; mark([[cx + s * 0.0226 * m, cy + c * 0.0226 * m], [cx + s * 0.0254 * m, cy + c * 0.0254 * m]], i ? 1.8 : 3.4, i ? art.tick : art.hot) } }
    // 이름판
    { const [x, y] = onFront(design.plaque, 0.519), h = 15, w = lettersWidth(design.name) * h; a.put(`M${x - w / 2 - 16},${y - 17}h${w + 32}v34h${-w - 32}Z`, { fill: art.plaque ?? '#c3cace', stroke: '#2a3135', width: 2 }); word(design.name, x - w / 2, y, h, art.plaqueInk ?? '#2a3135'); for (const s of [-1, 1]) a.put(circle(x + s * (w / 2 + 9.5), y, 2.4), { fill: '#59646a' }) }

    // 조작판: 홈과 눈금. 눈금의 자리는 레버가 멈추는 자리와 같다.
    const k = perM(CONSOLE_DEPTH), centre = id => onDesk(column(id), 0.927), [left, top] = onDesk(-0.05, 0.8535), [right] = onDesk(1.09, 0.8535)
    plate(left, top, right - left, 300)
    for (const u of design.dividers(column)) { const [x, y] = onDesk(u, 0.862); mark([[x, y], [x, SHEET.h]], 2.6, art.groove); mark([[x + 2, y], [x + 2, SHEET.h]], 1, art.glint2 ?? art.glint); for (const v of [0.873, 1.012]) for (const s of [-1, 1]) screw(x + s * 15, onDesk(0, v)[1]) }
    const slot = (x, y, up, down) => { a.put(`M${x},${y - up * k}V${y + down * k}`, { stroke: '#2a3135', width: 13 }); a.put(`M${x},${y - up * k}V${y + down * k}`, { stroke: '#0b0f11', width: 8 }) }
    const scale = (x, y, n, texts) => { for (let i = 0; i <= n; i++) { const dy = (i / n - 0.5) * 0.04 * k, big = i % (n / (texts.length - 1)) === 0; mark([[x, y + dy], [x + (big ? 13 : 8), y + dy]], big ? 2.6 : 1.8); if (big) word(texts[i / (n / (texts.length - 1))], x + 19, y + dy, 11.5) } }
    { const [x, y] = centre('POWER'); for (const s of levers) slot(x + s * k, y, 0.024, 0.027); scale(x + 0.041 * k, y, 10, ['100', '50', '0']) }
    { const [x, y] = centre('FLAP'); slot(x, y, 0.024, 0.027); scale(x + 0.031 * k, y, 4, ['0', '50', '100']) }
    { const [x, y] = centre('GEAR'); slot(x, y, 0.024, 0.027); for (const [s, c] of [[-1, art.mark], [1, art.down ?? '#8fd3a5']]) { const [cx, cy] = [x + 0.031 * k, y + s * 0.02 * k]; a.put(`M${cx - 7},${cy - s * 5}L${cx + 7},${cy - s * 5}L${cx},${cy + s * 7}Z`, { fill: c }) } }
    { const [x, y] = centre('BRAKE'); slot(x, y, 0.008, 0.026); a.put(`M${x - 72},${y - 38}h144v98h-144Z`, { stroke: '#d0523f', width: 3.2 }) }
    { const [x, y] = centre('TRIM'); for (let i = -6; i <= 6; i++) { const t = i * 20 * DEG, [s, c] = [Math.sin(t), -Math.cos(t)], long = i % 3 ? 0.0282 : 0.0296; if (Math.abs(i) > 0) mark([[x + s * 0.0262 * k, y + c * 0.0262 * k], [x + s * long * k, y + c * long * k]], i % 3 ? 1.8 : 2.8) } }
    { const [x, y] = centre('LIGHT'), sx = x + 0.026 * k; a.put(circle(sx, y - 17, 5), { fill: art.sun ?? '#f3d08a' }); for (let i = 0; i < 8; i++) { const [c, s] = [Math.cos(i * 45 * DEG), Math.sin(i * 45 * DEG)]; mark([[sx + c * 8, y - 17 + s * 8], [sx + c * 11.5, y - 17 + s * 11.5]], 1.8, art.sun ?? '#f3d08a') } a.put(circle(sx, y + 17, 5), { stroke: art.tick, width: 2 }) }
    const grain = await sharp((await design.grain.powder()).jpeg).linear(0.4, 146).toBuffer()
    return jpeg(await sharp(a.color()).composite([{ input: grain, tile: true, blend: 'multiply' }]).png({ compressionLevel: 1 }).toBuffer(), 88)
  }

  // 앞판에도 평평한 법선 그림을 주어 다른 재질과 셰이더를 함께 쓴다. 종류가 늘면 비행 화면이 늦게 열린다.
  const [face, level, leather, weave, powder] = await Promise.all([paint(), png(svg(8, 8, '<rect width="8" height="8" fill="#8080ff"/>')), design.grain.leather(), design.grain.weave(), design.grain.powder()])
  const model = createModel({
    face: { color: '#ffffff', rough: 0.6, jpeg: face, bump: level }, powder: { color: '#ffffff', rough: 0.62, ...powder }, leather: { color: '#ffffff', rough: design.padRough ?? 0.58, ...leather }, weave: { color: '#ffffff', rough: 0.95, ...weave },
    part: { color: '#ffffff', rough: 0.55 }, gloss: { color: '#ffffff', rough: 0.24 }, metal: { color: '#ffffff', rough: 0.3, metal: 0.95 },
  }, toGl, note, { compact: true })

  // ── 계기판(시선 좌표)
  const flat = (material, [u0, u1], [v0, v1], depth, [n, m], map, color) => sheet(material, steps(m, t => steps(n, s => seen(mix(u0, u1, s), mix(v0, v1, t), depth))), { facing: [-1, 0, 0], uv: map && ((i, j) => { const [x, y] = map(mix(u0, u1, j / n), mix(v0, v1, i / m)); return [x / SHEET.w, y / SHEET.h] }), color })
  /** 단면 [앞, 화면 높이]를 좌우로 길게 뽑는다. ends는 좌우 끝의 화면 비율이다. */
  const long = (material, profile, [u0, u1], n, options) => sheet(material, steps(n, t => profile.map(([d, v]) => seen(mix(u0, u1, t), v, d))), options)
  const front = PANEL_DEPTH + 0.004, desk = CONSOLE_DEPTH + 0.004
  /** 양쪽 옆벽에 닿는 화면 비율 */
  const wide = depth => [-design.wallM, design.wallM].map(y => 0.5 + (y - EYE[1]) / (2 * tanX * depth))
  const within = depth => { const [a, b] = wide(depth); return [Math.max(U[0], a), Math.min(U[1], b)] }
  const bezel = ({ rect: { u0, u1, v0, v1 } }) => {
    const path = rounded([[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(([u, v]) => seen(u, v, PANEL_DEPTH)), 0.0045, 5)
    return rim('part', path, [-1, 0, 0], [[-0.0002, -0.004], [-0.0002, 0.0012], [0.0022, 0.0062], [0.0036, 0.007], [0.0048, 0.0066], [0.0058, 0.005], [0.0058, -0.004]], { color: tone.ink })
  }
  const kit = { EYE, basis, seen, toBody, at, wide, long, flat, boxMapped, both: parts => [...parts, ...mirrored(parts)], tone, SCREENS, CONTROLS, stickPlace }
  const dash = [
    ...flat('face', within(front), FRONT, front, [104, 22], onFront), ...flat('face', within(desk), DESK, desk, [104, 14], onDesk),
    ...Object.values(SCREENS).flatMap(bezel),
    ...boxMapped([
      ...[[FRONT, front, 12], [DESK, desk, 8]].flatMap(([v, d, m]) => [...wide(d)[0] < U[0] ? flat('powder', [wide(d)[0], U[0]], v, d, [4, m], null, tone.plate) : [], ...wide(d)[1] > U[1] ? flat('powder', [U[1], wide(d)[1]], v, d, [26, m], null, tone.plate) : []]),
      ...flat('powder', wide(desk), [DESK[1], 1.62], desk, [50, 12], null, tone.plate),
      // 조작판의 둥근 윗모서리. 뒤로 말려 들어가 계기 화면을 가리지 않는다.
      ...long('powder', [[desk, 0.8535], [desk - 0.0015, 0.8517], [desk + 0.003, 0.8508], [desk + 0.03, 0.8512]], wide(desk), 60, { facing: [-1, 0, -0.4], color: tone.plate }),
    ], 0.07),
    ...design.hood(kit),
  ]
  // 부기장 자리의 꺼진 화면
  for (const [u0, u1] of design.dark ?? []) dash.push(...bezel({ rect: { u0, u1, v0: 0.6, v1: 0.82 } }), ...flat('gloss', [u0, u1], [0.6, 0.82], PANEL_DEPTH + 0.001, [2, 2], null, rgb('#0c1115')))
  // 임무 표시는 차양 위에 선 통에 들어 있다.
  if (SCREENS.MISSION) {
    const { u0, u1, v0, v1 } = SCREENS.MISSION.rect, box = [[0.0075, 0.803], [0.0095, 0.806], [0.0095, 0.86], [0.004, 0.875]]
    dash.push(...sheet('part', box.map(([o, d]) => rounded([[u0 - o * 0.8, v0 - o * 1.4], [u1 + o * 0.8, v0 - o * 1.4], [u1 + o * 0.8, v1 + o * 2.2], [u0 - o * 0.8, v1 + o * 2.2]].map(([u, v]) => seen(u, v, d)), 0.006, 4)), { closed: true, caps: true, color: tone.ink }))
  }

  const shell = design.room(kit)

  // ── 조작면. 원점이 조작 자리이고 눈 쪽이 음의 앞이다.
  const { ink: INK } = tone, AMBER = rgb(tone.accent)
  const knurled = (material, table, teeth, cut, color) => sheet(material, table.map(([d, r, on = 1]) => Array.from({ length: teeth * 4 }, (_, j) => { const a = j / teeth / 2 * Math.PI, k = r * (j % 4 > 1 ? 1 - cut * on : 1); return [-d, Math.sin(a) * k, -Math.cos(a) * k] })), { closed: true, caps: true, color })
  const turnedOut = (material, table, color, seg = 32) => lathe(material, [0, 0, 0], [-1, 0, 0], table, { seg, color })
  const pointer = (d, from, to, w, color) => pad('part', [-d, 0, -(from + to) / 2], [0.0008, w, (to - from) / 2], 0.0007, { n: 2, color })
  const dial = () => [...turnedOut('metal', [[-0.003, 0.0215], [0.003, 0.0215], [0.0042, 0.0203]], STEEL), ...knurled('part', [[0.004, 0.0188], [0.0165, 0.018], [0.0178, 0.0168, 0.4], [0.0182, 0.0155, 0]], design.teeth ?? 26, 0.055, INK), ...turnedOut('gloss', [[0.0178, 0.0145], [0.0188, 0.014], [0.0186, 0.002]], rgb('#2a3237')), ...pointer(0.0188, 0.004, 0.0165, 0.0011, AMBER)]
  const stem = (y, w = 0.0042) => pad('metal', [-0.004, y, 0], [0.016, w, 0.0055], 0.003, { n: 2, color: STEEL })
  const hand = { knurled, turnedOut, pointer, dial, stem, AMBER, INK, levers }
  const parts = {
    HDG: dial(), ALT: dial(),
    TRIM: [...turnedOut('metal', [[-0.003, 0.0255], [0.004, 0.0255], [0.0055, 0.0238]], STEEL), ...knurled('part', [[0.005, 0.0242], [0.017, 0.0238], [0.0195, 0.0215, 0.5], [0.0202, 0.0195, 0]], 16, 0.1, INK), ...turnedOut('gloss', [[0.0195, 0.0185], [0.0206, 0.017], [0.0175, 0.012], [0.017, 0.002]], rgb('#2a3237')), ...pointer(0.0208, 0.012, 0.0205, 0.0014, IVORY)],
    ASSIST: [...rim('part', rounded([[-0.003, -0.028, -0.0175], [-0.003, 0.028, -0.0175], [-0.003, 0.028, 0.0175], [-0.003, -0.028, 0.0175]], 0.005, 4), [-1, 0, 0], [[-0.002, -0.006], [-0.002, 0.002], [0.0012, 0.003], [0.002, 0.001], [0.002, -0.006]], { color: INK }), ...pad('gloss', [-0.004, 0, 0], [0.008, 0.0245, 0.014], 0.004, { color: IVORY, bulge: 0.0006 }), ...pad('gloss', [-0.0126, 0, 0.0082], [0.0007, 0.0155, 0.0015], 0.0006, { n: 2, color: AMBER })],
    // 엔진마다 하나씩, 함께 움직이는 출력 레버
    POWER: [-1, 1].flatMap(s => [...stem(s * 0.0165), ...pad('part', [-0.022, s * 0.0175, 0], [0.011, 0.0162, 0.0105], 0.0088, { color: INK, n: 6 }), ...pad('gloss', [-0.0331, s * 0.0175, 0], [0.0006, 0.0098, 0.0016], 0.0005, { n: 2, color: AMBER })]),
    // 접힌 날개판 모양
    FLAP: [...stem(0), ...sheet('gloss', steps(6, t => { const y = mix(-0.024, 0.024, t), k = Math.abs(t * 2 - 1) > 0.99 ? 0.75 : 1; return Array.from({ length: 24 }, (_, j) => { const a = j / 24 * 2 * Math.PI, c = Math.cos(a); return [-0.021 - Math.sin(a) * 0.0068 * k * (0.62 + 0.38 * -c), y, c * 0.0125 * k + 0.001] }) }), { closed: true, caps: true, color: IVORY }), ...[-1, 0, 1].flatMap(i => pad('part', [-0.0272, i * 0.012, -0.0015], [0.0006, 0.0007, 0.0075], 0.0005, { n: 2, color: rgb('#9b978b') }))],
    // 바퀴 모양
    GEAR: [...stem(0), ...turnedOut('part', [[0.012, 0.0105], [0.0125, 0.0145], [0.0155, 0.0168], [0.0225, 0.0168], [0.0255, 0.0145], [0.026, 0.0105]], INK, 36), ...turnedOut('gloss', [[0.0245, 0.0108], [0.0268, 0.0098], [0.0255, 0.006], [0.0268, 0.0045], [0.0272, 0.001]], IVORY, 30), ...Array.from({ length: 5 }, (_, i) => { const a = i * 72 * DEG; return lathe('part', [-0.0258, Math.sin(a) * 0.0076, -Math.cos(a) * 0.0076], [-1, 0, 0], [[0, 0.0012], [0.0006, 0.0011], [0.0007, 0.0002]], { seg: 6, color: INK }) }).flat()],
    BRAKE: [...stem(0, 0.005), ...sheet('gloss', steps(36, t => { const y = mix(-0.031, 0.031, t), k = 0.0088 * (1 - 0.09 * (Math.cos(t * Math.PI * 16) > 0.2 ? 1 : 0)) * Math.sqrt(clamp(1 - (Math.abs(t * 2 - 1) - 0.9) / 0.1 * 0.75, 0.25, 1)); return Array.from({ length: 20 }, (_, j) => { const a = j / 10 * Math.PI; return [-0.021 + Math.cos(a) * k, y, Math.sin(a) * k] }) }), { closed: true, caps: true, color: RED })],
    LIGHT: [...lathe('metal', [0, 0, 0], [-1, 0, 0], [[-0.003, 0.0125], [0.0035, 0.0125], [0.0045, 0.0112]], { seg: 6, color: STEEL }), ...turnedOut('metal', [[0.004, 0.0078], [0.0085, 0.0074], [0.0092, 0.0045]], STEEL, 20), ...pipe('metal', [[-0.006, 0, 0], [-0.016, 0, -0.0065], [-0.026, 0, -0.013], [-0.0275, 0, -0.014]], t => t > 0.95 ? 0.003 : 0.0034 + 0.0022 * t, { seg: 14, color: rgb('#e6ebee') })],
    ...design.controls?.({ ...kit, ...hand }),
  }
  // 조종간은 고르는 대상이 아니다. 손에 쥐는 모양과 주름 덮개만 있다.
  const stick = design.stick({ ...kit, ...hand })

  // ── 그늘. 자리가 바뀌지 않는 노브만 판에 그림자를 남긴다.
  const board = finish(placed(dash, toBody)), room = finish(divided(shell, 0.3)), lift = id => p => add(CONTROLS[id].pivotM, basis.reduce((sum, axis, i) => add(sum, mul(axis, p[i])), [0, 0, 0]))
  const still = ['HDG', 'ALT', 'TRIM', 'ASSIST', 'LIGHT'].flatMap(id => finish(placed(parts[id], lift(id)))), blocked = occluder([...board, ...room, ...still])
  shade(board, blocked, { reach: 0.09, floor: 0.32, gap: 0.0012 }); shade(room, blocked, { reach: 0.7, floor: 0.3, gap: 0.004 })
  model.node('PANEL', turned(board, EYE, basis), { pivot: EYE, basis })
  model.node('SHELL', room)
  const own = geometry => { const g = finish(geometry, 32); return shade(g, occluder(g), { reach: 0.03, floor: 0.4, gap: 0.0004 }) }
  for (const [id, geometry] of Object.entries(parts)) model.node(id, own(geometry), { pivot: CONTROLS[id].pivotM, basis })
  model.node('STICK', own(stick), { pivot: toBody(seen(stickPlace === 'side' ? 0.06 : 0.5, 1.17, 0.6)), basis })
  model.write(`${design.id}-cockpit`)
}

/** 레버들 사이의 가운데. pairs는 나눌 두 조작면이다. */
export const between = pairs => column => pairs.map(([p, q]) => (column(p) + column(q)) / 2)

// ── 차양

/** 둥글게 만 차양과 반사를 막는 검은 윗면. stitch는 박음질의 색이다. */
export const rolledHood = ({ material = 'leather', grain = scaleOf.leather, thick = 0.017, tall = 0.0135, stitch = null, color, lip }) => ({ long, wide, boxMapped, seen, tone, SCREENS }) => [
  // 임무 표시가 서 있으면 그 아래로 낮춘다. 무늬가 없는 part에는 그림 좌표를 주지 않는다.
  ...(material === 'part' ? parts => parts : parts => boxMapped(parts, grain))(long(material, steps(16, t => { const a = t * 2 * Math.PI, c = [0.752, SCREENS.MISSION ? 0.4672 : 0.4648]; return [c[0] - Math.cos(a) * thick, c[1] - Math.sin(a) * tall] }).slice(0, -1), wide(0.752), 60, { closed: true, color: color ?? tone.hide })),
  // 차양의 윗면은 반사를 막는 검은 천이다.
  ...boxMapped(long('weave', SCREENS.MISSION ? [[0.75, 0.4575], [0.8, 0.4545], [0.95, 0.448], [1.17, 0.4415]] : [[0.75, 0.4515], [0.8, 0.4478], [0.95, 0.4425], [1.17, 0.4372]], wide(0.752), 50, { facing: [0, 0, -1], color: lip ?? tone.ink }), 0.1),
  // 박음질 두 줄
  ...stitch ? [[0.7368, 0.4602], [0.7361, 0.4691]].flatMap(([d, v]) => Array.from({ length: 120 }, (_, i) => { const u = mix(-0.03, 1.09, i / 120), [p, q] = [seen(u, v, d), seen(u + 0.0048, v, d)]; return pipe('part', [p, q], 0.0007, { seg: 3, caps: false, color: rgb(stitch) }) }).flat()) : [],
]

// ── 지붕이 있는 조종실. 숫자는 하늬 12의 자리이고, 다른 기종은 눈의 위치와 폭에 맞춰 옮긴다.

const POST = 0.05, FLOOR = 0.44
/** 창틀 한 장. 바깥쪽은 밝은 테, 안쪽은 고무다. */
const opening = (tone, corners, normal, r = 0.07) => {
  const path = rounded(corners, r, 5)
  return [...rim('part', path, normal, [[0.001, -0.03], [0.001, 0.008], [0.006, 0.016], [0.02, 0.022], [0.052, 0.02], [0.074, 0.006], [0.078, -0.03]], { color: tone.frame ?? tone.pale }), ...rim('part', path, normal, [[-0.007, -0.02], [-0.007, 0], [-0.003, 0.0045], [0.004, 0.006], [0.004, -0.02]], { color: tone.ink })]
}
const wallAt = z => z > -0.4 ? 1.18 - 0.1 * clamp((z - 0.3) / 0.5) ** 2 : 1.18 - (-0.4 - z) * 0.13
const roofAt = y => -1.36 - 0.17 * Math.sqrt(Math.max(0, 1 - (y / 1.13) ** 2))
/** 지붕창을 뺀 천장의 조각 [앞, 뒤, 왼쪽, 오른쪽] */
const ceilings = hole => {
  if (!hole) return [[4.2, 2.1, -1.13, 1.13]]
  const [a, b, near, far] = hole
  return [[4.2, a, -1.13, 1.13], [b, 2.1, -1.13, 1.13], [a, b, -1.13, -far], [a, b, -near, near], [a, b, far, 1.13]]
}
/** 하늬 12의 자리를 다른 기종의 자리로 옮기는 식. 좌석처럼 폭이 같은 것은 moved를 쓴다. */
const fitted = (EYE, halfWidthM) => {
  const [dx, k, dz] = [EYE[0] - 3.6, halfWidthM / 1.17, EYE[2] + 0.62]
  return { fit: parts => placed(parts, ([x, y, z]) => [x + dx, y * k, z + dz]), moved: parts => placed(parts, ([x, y, z]) => [x + dx, y, z + dz]) }
}
/** 가죽 좌석. 방석, 등받이, 머리 받침과 안전띠가 있고, 가운데가 아니면 안쪽에 팔걸이가 있다. plump는 방석이 부푼 정도이고 0이면 면이 적다. */
export function seat(tone, y, plump = 1) {
  const lean = [[Math.cos(12 * DEG), 0, -Math.sin(12 * DEG)], [0, 1, 0], [Math.sin(12 * DEG), 0, Math.cos(12 * DEG)]], { hide: HIDE, cloth: CLOTH, ink: INK } = tone
  return [
    ...boxMapped([
      ...pad('leather', [3.4, y, 0.24], [0.27, 0.25, 0.09], 0.07, { color: HIDE, bulge: 0.012 * plump }), ...[-1, 1].flatMap(s => pad('leather', [3.38, y + s * 0.225, 0.19], [0.25, 0.045, 0.085], 0.04, { color: HIDE })),
      ...pad('leather', [3.07, y, -0.2], [0.07, 0.24, 0.4], 0.06, { color: HIDE, axes: lean, bulge: 0.01 * plump }), ...[-1, 1].flatMap(s => pad('leather', [3.13, y + s * 0.205, -0.16], [0.06, 0.05, 0.31], 0.045, { color: HIDE, axes: lean })),
      ...pad('leather', [2.985, y, -0.75], [0.05, 0.15, 0.095], 0.045, { color: HIDE, axes: lean, bulge: 0.008 * plump }),
      ...y ? pad('leather', [3.33, y + Math.sign(y) * -0.31, -0.02], [0.2, 0.035, 0.03], 0.028, { color: HIDE }) : [],
    ], scaleOf.leather),
    ...boxMapped([...pad('weave', [3.42, y, 0.15], [0.2, 0.15, 0.02], 0.018, { color: CLOTH, bulge: 0.012 * plump }), ...pad('weave', [3.137, y, -0.2], [0.02, 0.14, 0.3], 0.018, { color: CLOTH, axes: lean, bulge: 0.012 * plump })], 0.07),
    ...[-1, 1].flatMap(s => [...pipe('metal', [[3, y + s * 0.07, -0.68], [3.03, y + s * 0.07, -0.55]], 0.008, { seg: 8, color: STEEL }), ...pipe('part', [[2.97, y + s * 0.09, -0.6], [3.03, y + s * 0.09, -0.628], [3.085, y + s * 0.09, -0.59], [3.137, y + s * 0.088, -0.44], [3.2, y + s * 0.08, -0.13], [3.238, y + s * 0.065, 0.06], [3.3, y + s * 0.03, 0.108]], 0.022, { seg: 6, color: INK, squash: 0.12 })]),
    ...pad('metal', [3.33, y, 0.108], [0.03, 0.035, 0.009], 0.008, { n: 2, color: STEEL }),
    ...pad('part', [3.36, y, 0.38], [0.2, 0.17, 0.07], 0.03, { n: 2, color: INK }),
    ...[-1, 1].flatMap(s => pad('metal', [3.3, y + s * 0.15, FLOOR - 0.01], [0.55, 0.018, 0.012], 0.006, { n: 2, color: STEEL })),
  ]
}
/**
 * 지붕, 벽, 바닥과 뒷벽. windows는 하늬 12의 자리로 적은 [네 모서리, 안쪽 방향, 모서리 반지름]이고 sides는 오른쪽 창이다. 왼쪽은 뒤집어 쓴다.
 * post는 앞유리 가운데의 옆자리, seats(tone, y)는 좌석, skylight는 지붕창 [앞, 뒤, 안쪽, 바깥쪽], extras와 loose는 더 놓는 부품이다. loose는 폭에 맞춰 늘리지 않는다.
 */
export const cabin = ({ windows, sides, pillars = [[[4.47, 1.17, -0.44], [4.2, 1.12, -0.9], [3.93, 1.06, -1.36]]], post = POST, seats = seat, trim = null, skylight = null, extras = [], loose = [] }) => ({ EYE, both, tone, halfWidthM }) => {
  const { hide: HIDE, ink: INK, plate: PLATE, pale: PALE, kick: KICK, carpet: CARPET } = tone, FRAME = tone.frame ?? PALE, { fit, moved } = fitted(EYE, halfWidthM)
  const side = [
    ...boxMapped([
      ...sheet('weave', steps(8, t => mix(-0.41, 0.24, t)).map(z => steps(26, t => [mix(4.9, 2.1, t), wallAt(z), z])), { facing: [0, -1, 0], color: PALE }),
      ...sheet('weave', steps(8, t => mix(-0.36, -1.42, t)).map(z => steps(10, t => [mix(3, 2.1, t), wallAt(z), z])), { facing: [0, -1, 0], color: PALE }),
    ], 0.09),
    ...boxMapped(sheet('powder', steps(3, t => mix(0.24, FLOOR, t)).map(z => steps(26, t => [mix(4.9, 2.1, t), wallAt(z) - 0.006, z])), { facing: [0, -1, 0], color: KICK }), 0.07),
    ...boxMapped([
      ...pad('leather', [3.62, 1.13, -0.405], [0.86, 0.07, 0.034], 0.03, { color: HIDE }),
      ...pad('leather', [3.42, 1.1, -0.03], [0.42, 0.075, 0.05], 0.045, { color: HIDE }),
      ...pad('leather', [2.98, 1.15, 0.27], [0.24, 0.03, 0.13], 0.028, { color: HIDE }),
    ], scaleOf.leather),
    // 앞창과 옆창 사이의 기둥
    ...pillars.flatMap(points => pipe('part', points, 0.055, { seg: 10, color: FRAME })),
    ...pipe('metal', [[4.6, 1.172, 0.24], [2.1, 1.172, 0.24]], 0.006, { seg: 6, color: STEEL }),
    // 바람 구멍
    ...lathe('part', [4.12, 1.18, -0.24], [0, -1, 0], [[0, 0.05], [0.014, 0.048], [0.018, 0.04], [0.008, 0.036], [0.02, 0.026], [0.026, 0.012], [0.02, 0.004]], { seg: 24, color: INK }),
    // 창틀 위의 손잡이
    ...pipe('part', [[3.75, 1.045, -1.335], [3.74, 0.985, -1.32], [3.7, 0.97, -1.315], [3.4, 0.97, -1.315], [3.36, 0.985, -1.32], [3.35, 1.045, -1.335]], 0.012, { seg: 10, color: INK }),
    ...trim?.() ?? [],
  ]
  const shell = [
    ...windows.flatMap(w => opening(tone, ...w)), ...both(sides.flatMap(w => opening(tone, ...w))), ...both(side),
    // 앞유리 아래와 기둥 뒤의 빈틈을 메우는 안쪽 면
    ...sheet('part', steps(20, t => { const y = mix(-1.2, 1.3, t), x = 4.79 - 0.24 * Math.abs((y - post) / 1.13) ** 1.6; return [[x + 0.06, y, -0.452], [x - 0.06, y, -0.44], [x - 0.12, y, 0.1]] }), { facing: [-0.4, 0, -1], color: INK }),
    ...pipe('part', steps(12, t => { const y = mix(-1.1, 1.2, t); return [4.17 - 0.12 * Math.abs((y - post) / 1.1) ** 2, y, -1.42 + 0.03 * Math.abs((y - post) / 1.1) ** 2] }), 0.055, { seg: 10, color: FRAME }),
    // 앞바퀴가 드나드는 자리를 덮은 가운데 턱
    ...boxMapped(pad('powder', [4.25, 0, 0.27], [0.5, 0.16, 0.2], 0.03, { color: PLATE }), 0.07),
    ...boxMapped([
      ...ceilings(skylight).flatMap(([x0, x1, y0, y1]) => sheet('weave', steps(Math.max(2, Math.round(18 * (x0 - x1) / 2.1)), t => mix(x0, x1, t)).map(x => steps(Math.max(3, Math.round(24 * (y1 - y0) / 2.26)), t => { const y = mix(y0, y1, t); return [x - (x > 4.1 ? 0.02 : 0), y, roofAt(y) + clamp((x - 3.95) / 0.25) * 0.02] })), { facing: [0, 0, 1], color: PALE })),
      ...sheet('weave', steps(10, t => mix(-1.55, FLOOR, t)).map(z => steps(12, t => [2.1, mix(-1.2, 1.2, t), z])), { facing: [1, 0, 0], color: PALE }),
    ], 0.09),
    ...boxMapped(sheet('weave', steps(24, t => mix(4.9, 2.1, t)).map(x => steps(14, t => [x, mix(-1.2, 1.2, t), FLOOR])), { facing: [0, 0, -1], color: CARPET }), 0.09),
    // 객실로 난 문
    ...rim('part', rounded([[2.1, -0.34, 0.4], [2.1, 0.34, 0.4], [2.1, 0.34, -1.28], [2.1, -0.34, -1.28]], 0.1, 6), [1, 0, 0], [[0, -0.01], [0, 0.02], [0.045, 0.02], [0.05, -0.01]], { color: KICK }),
    ...boxMapped(pad('powder', [2.1, 0, -0.44], [0.012, 0.33, 0.83], 0.01, { n: 2, color: PLATE }), 0.07), ...pipe('metal', [[2.115, 0.24, -0.12], [2.15, 0.24, -0.12], [2.15, 0.24, 0.02], [2.115, 0.24, 0.02]], 0.008, { seg: 8, color: STEEL }),
    // 천장의 가운데 보와 등
    ...boxMapped(pad('powder', [3.15, 0, -1.505], [0.85, 0.12, 0.03], 0.025, { n: 2, color: PLATE }), 0.07),
    ...[3.6, 2.7].flatMap(x => [...lathe('part', [x, 0, -1.478], [0, 0, 1], [[0, 0.05], [0.012, 0.047], [0.014, 0.036]], { seg: 24, color: INK, caps: false }), ...lathe('gloss', [x, 0, -1.474], [0, 0, 1], [[0, 0.038], [0.008, 0.03], [0.012, 0.004]], { seg: 20, color: rgb('#f1efe4') })]),
    // 접어 올린 햇빛 가리개
    ...[-1, 1].flatMap(s => pad('part', [3.86, post + s * 0.55, -1.385], [0.1, 0.24, 0.007], 0.006, { color: rgb('#39474f'), axes: [unit([1, 0, 0.12]), [0, 1, 0], unit([-0.12, 0, 1])] })),
    ...skylight ? both(opening(tone, [[skylight[0], skylight[2]], [skylight[0], skylight[3]], [skylight[1], skylight[3]], [skylight[1], skylight[2]]].map(([x, y]) => [x, y, roofAt(y)]), unit([0, -0.12, 1]), 0.05)) : [],
    ...extras,
  ]
  return [...fit(shell), ...moved([...seats(tone, EYE[1]), ...seats(tone, -EYE[1]), ...loose])]
}

// ── 투명한 덮개를 쓴 앞뒤 두 자리의 조종실. 숫자는 눈에서 잰 거리(앞, 오른쪽, 아래)다.

/**
 * bows는 덮개의 틀 [밑동의 앞뒤, 꼭대기가 뒤로 물러난 거리, 꼭대기의 높이, 굵기], beams는 앞뒤로 잇는 틀의 [각도, 굵기]다.
 * ledge는 옆 판의 너비, sill은 옆 난간의 [높이, 반너비, 반높이], seats(tone, y)는 좌석, extras는 더 놓는 부품이다.
 */
export const tub = ({ bows, beams = [], ledge = 0.2, sill: [rail, railW, railH] = [0.17, 0.05, 0.035], seats = seat, extras = [], console: consoleM = 0.42 }) => ({ EYE, both, tone, halfWidthM: W }) => {
  const { hide, ink, plate, pale, kick, carpet } = tone, frame = tone.frame ?? plate, floor = 1, back = -2.2, { moved } = fitted(EYE, W)
  const wall = z => W - 0.1 * clamp((z - rail) / 0.8) ** 2
  const hoop = ([x, lean, high]) => steps(30, t => { const a = t * Math.PI, s = Math.sin(a); return [x - lean * s, -Math.cos(a) * (W - 0.01), rail - s ** 0.85 * (rail + high)] })
  const side = [
    ...boxMapped(sheet('weave', steps(8, t => mix(rail, floor, t)).map(z => steps(30, t => [mix(1.35, back, t), wall(z), z])), { facing: [0, -1, 0], color: pale }), 0.09),
    // 옆 판과 팔을 얹는 자리
    ...boxMapped(pad('powder', [-0.05, W - ledge / 2, (consoleM + floor) / 2], [0.72, ledge / 2, (floor - consoleM) / 2], 0.02, { n: 2, color: plate }), 0.07),
    ...boxMapped([...pad('leather', [-0.16, W - ledge / 2, consoleM - 0.012], [0.34, ledge / 2 - 0.025, 0.026], 0.024, { color: hide, bulge: 0.006 }), ...pad('leather', [mix(1.3, back, 0.5), W - 0.02, rail], [(1.3 - back) / 2, railW, railH], Math.min(railW, railH) * 0.95, { color: hide })], scaleOf.leather),
    ...boxMapped(pad('leather', [-0.2, wall(0.62) - ledge + 0.008, 0.68], [0.17, 0.014, 0.1], 0.012, { color: hide }), scaleOf.leather),
    ...pipe('metal', [[1.2, W - railW - 0.018, rail + railH], [back, W - railW - 0.018, rail + railH]], 0.006, { seg: 6, color: STEEL }),
    ...lathe('part', [0.62, W - 0.035, 0.3], [0, -1, 0], [[0, 0.042], [0.014, 0.04], [0.018, 0.033], [0.008, 0.03], [0.02, 0.02], [0.025, 0.01], [0.02, 0.003]], { seg: 24, color: ink }),
  ]
  const shell = [
    ...both(side),
    ...boxMapped(sheet('weave', steps(24, t => mix(1.35, back, t)).map(x => steps(12, t => [x, mix(-W, W, t), floor])), { facing: [0, 0, -1], color: carpet }), 0.09),
    ...boxMapped(sheet('powder', steps(8, t => mix(-0.12, floor, t)).map(z => steps(12, t => [back, mix(-W, W, t), z])), { facing: [1, 0, 0], color: kick }), 0.07),
    // 앞유리 아래의 무광 덮개
    ...sheet('part', steps(3, t => mix(1.1, 1.36, t)).map(x => steps(16, t => [x, mix(-W, W, t), mix(0.156, 0.166, (x - 1.1) / 0.26)])), { facing: [0, 0, -1], color: ink }),
    // 앞바퀴가 드나드는 자리를 덮은 턱
    ...boxMapped(pad('powder', [0.45, 0, 0.88], [0.62, 0.12, 0.14], 0.03, { color: plate }), 0.07),
    // 앞뒤 자리를 나누는 가로대와 뒷자리의 꺼진 화면
    ...boxMapped([...pad('powder', [-0.86, 0, 0.36], [0.05, W - 0.06, 0.3], 0.03, { color: plate }), ...pad('leather', [-0.86, 0, 0.05], [0.075, W - 0.05, 0.035], 0.03, { color: hide })], 0.075), ...pad('gloss', [-0.915, 0, 0.26], [0.004, 0.2, 0.11], 0.003, { n: 2, color: rgb('#0c1115') }),
    ...bows.flatMap(b => pipe('part', hoop(b), b[3], { seg: 10, color: frame, squash: 1.5 })),
    ...beams.flatMap(([deg, r]) => bows.slice(1).flatMap((b, i) => { const at = v => { const s = Math.sin((90 + deg) * DEG); return [v[0] - v[1] * s, Math.sin(deg * DEG) * (W - 0.01), rail - s ** 0.85 * (rail + v[2])] }; return pipe('part', [at(bows[i]), at(b)], r, { seg: 8, color: frame }) })),
    ...extras,
  ]
  const placedAt = parts => placed(parts, p => add(p, EYE)), chair = seats(tone, 0)
  return [...placedAt(shell), ...moved([...chair, ...placed(chair, p => add(p, [-1.32, 0, -0.06]))])]
}
