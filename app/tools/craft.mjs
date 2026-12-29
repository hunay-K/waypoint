// 기체 모델을 만드는 공통 부분. 형상은 { material, positions, uvs?, colors?, indices } 목록이고, 법선은 finish가 한꺼번에 구한다.
// 글꼴, 사진, 외부 모델을 쓰지 않는다.
import sharp from 'sharp'
import { add, cross, dot, faces, mix, mul, sub, unit } from './glb.mjs'

export const DEG = Math.PI / 180
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
export const steps = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n, i))

/** 표 [x, 값]을 넘침 없이 매끈하게 잇는다. x는 늘거나 줄기만 한다. */
export function curve(table) {
  const t = table[0][0] <= table.at(-1)[0] ? table : [...table].reverse(), n = t.length
  const slope = t.slice(1).map((p, i) => (p[1] - t[i][1]) / (p[0] - t[i][0]))
  const m = t.map((_, i) => i === 0 ? slope[0] : i === n - 1 ? slope[n - 2] : slope[i - 1] * slope[i] <= 0 ? 0 : 2 * slope[i - 1] * slope[i] / (slope[i - 1] + slope[i]))
  return x => {
    if (x <= t[0][0]) return t[0][1]
    if (x >= t[n - 1][0]) return t[n - 1][1]
    const i = t.findIndex(p => p[0] > x) - 1, h = t[i + 1][0] - t[i][0], s = (x - t[i][0]) / h
    return (1 + 2 * s) * (1 - s) ** 2 * t[i][1] + s * (1 - s) ** 2 * h * m[i] + s * s * (3 - 2 * s) * t[i + 1][1] + s * s * (s - 1) * h * m[i + 1]
  }
}

// ── 형상

function triangle(g, points, uvs, colors) {
  const at = g.positions.length
  g.positions.push(...points)
  if (uvs) g.uvs.push(...uvs)
  if (colors) g.colors.push(...colors)
  g.indices.push(at, at + 1, at + 2)
}
/**
 * 점의 격자 rows[i][j]를 겉면으로 만든다. closed면 j가 한 바퀴 돈다. 겉은 각 줄의 중심에서 먼 쪽이고, facing을 주면 그 방향이다.
 * uv(i, j)는 그림 좌표다. 닫힌 면에서 마지막 j는 열의 수와 같아 이음매가 어긋나지 않는다.
 */
export function sheet(material, rows, { closed = false, facing = null, uv = null, color = null, caps = false } = {}) {
  const g = faces(material), n = rows[0].length, cells = []
  let vote = 0
  for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j < (closed ? n : n - 1); j++) {
    const k = (j + 1) % n, p = [rows[i][j], rows[i][k], rows[i + 1][k], rows[i + 1][j]]
    const normal = cross(sub(p[2], p[0]), sub(p[3], p[1])), middle = mul(add(rows[i].reduce(add), rows[i + 1].reduce(add)), 0.5 / n)
    vote += Math.sign(dot(normal, facing ?? sub(mul(p.reduce(add), 0.25), middle)))
    cells.push([i, j, p])
  }
  for (const [i, j, p] of cells) {
    const t = uv && [uv(i, j), uv(i, j + 1), uv(i + 1, j + 1), uv(i + 1, j)], c = color && Array(3).fill(typeof color === 'function' ? color(i, j) : color)
    for (const [a, b, d] of vote >= 0 ? [[0, 1, 2], [0, 2, 3]] : [[0, 2, 1], [0, 3, 2]]) triangle(g, [p[a], p[b], p[d]], t && [t[a], t[b], t[d]], c)
  }
  // caps가 'end'면 끝만 막는다. 흡입구처럼 앞이 열린 통에 쓴다.
  if (caps) for (const [i, j] of [[0, 1], [rows.length - 1, rows.length - 2]].slice(caps === 'end' ? 1 : 0)) {
    const middle = mul(rows[i].reduce(add), 1 / n), out = sub(middle, mul(rows[j].reduce(add), 1 / n)), c = color && Array(3).fill(typeof color === 'function' ? color(Math.min(i, j), 0) : color)
    for (let k = 0; k < n; k++) {
      const [a, b] = [rows[i][k], rows[i][(k + 1) % n]], front = dot(cross(sub(a, middle), sub(b, middle)), out) > 0
      triangle(g, front ? [middle, a, b] : [middle, b, a], uv && [uv(i, k), uv(i, k), uv(i, k)], c)
    }
  }
  return [g]
}
/** 중심선을 따라 굵기가 변하는 관. radius는 수 또는 (0~1) 함수다. */
export function pipe(material, points, radius, { seg = 12, caps = true, color = null, squash = 1 } = {}) {
  const r = typeof radius === 'function' ? radius : () => radius
  let side = null
  const rows = points.map((p, i) => {
    const along = unit(sub(points[Math.min(i + 1, points.length - 1)], points[Math.max(i - 1, 0)]))
    side = unit(side ? sub(side, mul(along, dot(side, along))) : cross(along, Math.abs(along[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]))
    const other = cross(along, side), k = r(i / (points.length - 1))
    return Array.from({ length: seg }, (_, j) => { const a = j / seg * 2 * Math.PI; return add(p, add(mul(side, Math.cos(a) * k), mul(other, Math.sin(a) * k * squash))) })
  })
  return sheet(material, rows, { closed: true, caps, color })
}
/** 축을 따라 [거리, 반지름]을 돌려 만든 형상 */
export function lathe(material, from, axis, table, { seg = 24, color = null, caps = true } = {}) {
  const a = unit(axis), s = unit(cross(a, Math.abs(a[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), o = cross(a, s)
  return sheet(material, table.map(([d, r]) => Array.from({ length: seg }, (_, j) => { const t = j / seg * 2 * Math.PI; return add(from, add(mul(a, d), add(mul(s, Math.cos(t) * Math.max(r, 1e-4)), mul(o, Math.sin(t) * Math.max(r, 1e-4))))) })), { closed: true, caps, color })
}
/** 모서리를 둥글린 상자. axes로 기울인다. */
export function pad(material, center, half, round, { n = 4, color = null, axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], bulge = 0 } = {}) {
  const r = Math.min(round, ...half), inner = half.map(h => h - r), out = []
  const ticks = h => { const t = steps(n, s => Math.tan((s * 2 - 1) * Math.PI / 4)); return [...t.slice(0, n / 2).map(v => -h - r * (-v)), ...(h > 1e-6 ? steps(Math.max(1, Math.round(bulge ? 6 : 1)), s => mix(-h, h, s)) : [0]), ...t.slice(n / 2 + 1).map(v => h + r * v)] }
  for (let axis = 0; axis < 3; axis++) for (const s of [-1, 1]) {
    const [a, b] = [(axis + 1) % 3, (axis + 2) % 3]
    out.push(...sheet(material, ticks(inner[a]).map(u => ticks(inner[b]).map(v => {
      const p = [0, 0, 0]; p[axis] = s * half[axis]; p[a] = u; p[b] = v
      const core = p.map((c, i) => clamp(c, -inner[i], inner[i])), q = add(core, mul(unit(sub(p, core)), r))
      // 방석처럼 가운데를 부풀린다.
      if (bulge) q[axis] += s * bulge * (1 - (u / half[a]) ** 2) * (1 - (v / half[b]) ** 2)
      return add(center, axes.reduce((sum, e, i) => add(sum, mul(e, q[i])), [0, 0, 0]))
    })), { facing: mul(axes[axis], s), color }))
  }
  return out
}
/** 닫힌 길을 따라 단면을 두른 틀. profile은 [바깥쪽, 앞쪽]의 목록이고 앞은 normal 방향이다. */
export function rim(material, path, normal, profile, { color = null, closed = true } = {}) {
  const n = path.length, at = i => closed ? path[(i + n) % n] : path[clamp(i, 0, n - 1)], center = mul(path.reduce(add), 1 / n)
  const flip = Math.sign(path.reduce((sum, p, i) => sum + dot(cross(unit(sub(at(i + 1), at(i - 1))), normal), sub(p, center)), 0)) || 1
  const rows = path.map((p, i) => {
    const out = mul(unit(cross(unit(sub(at(i + 1), at(i - 1))), normal)), flip)
    return profile.map(([o, f]) => add(p, add(mul(out, o), mul(normal, f))))
  })
  if (closed) rows.push(rows[0])
  return sheet(material, rows, { closed: true, color, caps: !closed })
}
/** 모서리가 둥근 다각형의 둘레. corners는 한 평면 위의 점이다. */
export function rounded(corners, radius, n = 5) {
  return corners.flatMap((p, i) => {
    const [a, b] = [corners[(i + corners.length - 1) % corners.length], corners[(i + 1) % corners.length]].map(q => unit(sub(q, p)))
    const half = Math.acos(clamp(dot(a, b), -1, 1)) / 2, cut = radius / Math.tan(half), c = add(p, mul(unit(add(a, b)), radius / Math.sin(half)))
    const [s, e] = [add(p, mul(a, cut)), add(p, mul(b, cut))].map(q => unit(sub(q, c)))
    const turn = Math.PI - 2 * half
    return steps(n, t => add(c, mul(add(mul(s, Math.sin((1 - t) * turn)), mul(e, Math.sin(t * turn))), radius / Math.sin(turn))))
  })
}

const thickness = f => (0.2969 * Math.sqrt(f) - 0.126 * f - 0.3516 * f * f + 0.2843 * f ** 3 - 0.1036 * f ** 4) / 0.2
/** 날개 단면의 한 점. up은 두께 방향이고 side는 위(1)와 아래(-1)다. */
const foilPoint = ({ le, chord, thick, up }, f, side) => add(le, add([-f * chord, 0, 0], mul(up, side * thick * chord * thickness(f))))
/**
 * 날개 단면들을 이은 겉면. 시위의 from~to만 남긴다. from이 0보다 크면 앞을 둥글게 막아 경첩처럼 보이게 한다.
 * uv(side, 단면 번호, 시위 비율)는 위아래의 그림 자리가 다르다.
 */
export function foil(material, sections, { from = 0, to = 1, uv = null, n = 14, color = null, caps = [true, true] } = {}) {
  const fs = steps(n, t => from > 0 ? mix(from, to, t) : to * (1 - Math.cos(t * Math.PI / 2)) ** 1.15), out = []
  for (const side of [1, -1]) out.push(...sheet(material, sections.map(s => fs.map(f => foilPoint(s, f, side))), { facing: mul(sections[0].up, side), uv: uv && ((i, j) => uv(side, i, fs[j])), color }))
  const wall = (f, bulge, facing) => sheet(material, sections.map(s => steps(bulge ? 6 : 1, t => {
    const half = s.thick * s.chord * thickness(f), a = (t * 2 - 1) * Math.PI / 2
    return add(s.le, add([-f * s.chord + (bulge ? Math.cos(a) * Math.min(half, 0.02 * s.chord) : 0), 0, 0], mul(s.up, (bulge ? Math.sin(a) : t * 2 - 1) * half)))
  })), { facing, uv: uv && ((i, j) => uv(j > (bulge ? 3 : 0) ? 1 : -1, i, f)), color })
  if (to < 1) out.push(...wall(to, false, [-1, 0, 0]))
  if (from > 0) out.push(...wall(from, true, [1, 0, 0]))
  const span = sub(sections.at(-1).le, sections[0].le)
  caps.forEach((on, end) => {
    if (!on) return
    const s = sections[end ? sections.length - 1 : 0]
    out.push(...sheet(material, fs.map(f => [foilPoint(s, f, -1), foilPoint(s, f, 1)]), { facing: mul([0, span[1], span[2]], end ? 1 : -1), uv: uv && ((i, j) => uv(j ? 1 : -1, end ? sections.length - 1 : 0, fs[i])), color }))
  })
  return out
}

/** 가장 가까운 축의 평면에서 본 그림 좌표. scale은 그림 한 장이 덮는 길이(m)다. */
export function boxMapped(parts, scale) {
  for (const g of parts) {
    g.uvs = []
    for (let i = 0; i < g.positions.length; i += 3) {
      const [a, b, c] = g.positions.slice(i, i + 3), n = cross(sub(b, a), sub(c, a)).map(Math.abs), axis = n.indexOf(Math.max(...n))
      for (const p of [a, b, c]) g.uvs.push([p[(axis + 1) % 3] / scale, p[(axis + 2) % 3] / scale])
    }
  }
  return parts
}
/** 긴 변을 나눠 그늘을 담을 꼭짓점을 만든다. */
export function divided(parts, longest) {
  return parts.map(g => {
    const out = faces(g.material), queue = []
    for (let i = 0; i < g.indices.length; i += 3) queue.push([0, 1, 2].map(k => g.indices[i + k]).map(k => ({ p: g.positions[k], t: g.uvs[k], c: g.colors[k] })))
    while (queue.length) {
      const v = queue.pop(), length = [0, 1, 2].map(k => Math.hypot(...sub(v[k].p, v[(k + 1) % 3].p))), k = length.indexOf(Math.max(...length))
      if (length[k] <= longest) { triangle(out, v.map(q => q.p), v[0].t && v.map(q => q.t), v[0].c && v.map(q => q.c)); continue }
      const [a, b, c] = [v[k], v[(k + 1) % 3], v[(k + 2) % 3]], half = (x, y) => x && x.map((n, i) => (n + y[i]) / 2), m = { p: half(a.p, b.p), t: half(a.t, b.t), c: a.c }
      queue.push([a, m, c], [m, b, c])
    }
    return out
  })
}
export const placed = (parts, move) => parts.map(g => ({ ...g, positions: g.positions.map(move) }))
export const mirrored = parts => parts.map(g => ({ ...g, positions: g.positions.map(([x, y, z]) => [x, -y, z]), normals: g.normals.map(([x, y, z]) => [x, -y, z]), indices: g.indices.flatMap((_, i, all) => i % 3 ? [] : [all[i], all[i + 2], all[i + 1]]) }))

/** 기체 좌표의 형상을 노드 좌표로 옮긴다. */
export const turned = (parts, pivot, basis) => parts.map(g => ({ ...g, positions: g.positions.map(p => basis.map(axis => dot(sub(p, pivot), axis))), normals: g.normals.map(v => basis.map(axis => dot(v, axis))) }))

const key = p => p.map(v => Math.round(v * 2e4)).join()
/** 같은 재질을 모으고, crease보다 완만한 모서리는 부드럽게, 급한 모서리는 각지게 법선을 구한 뒤 같은 꼭짓점을 합친다. */
export function finish(parts, crease = 38) {
  const around = new Map(), limit = Math.cos(crease * DEG), all = []
  for (const g of parts) for (let i = 0; i < g.indices.length; i += 3) {
    const at = [0, 1, 2].map(k => g.indices[i + k]), p = at.map(k => g.positions[k]), n = cross(sub(p[1], p[0]), sub(p[2], p[0])), area = Math.hypot(...n)
    if (area < 1e-10) continue
    const face = { material: g.material, p, n, u: mul(n, 1 / area), t: g.uvs.length ? at.map(k => g.uvs[k]) : null, c: g.colors.length ? at.map(k => g.colors[k]) : null }
    all.push(face)
    for (const q of p) { const k = key(q); if (!around.has(k)) around.set(k, []); around.get(k).push(face) }
  }
  const groups = new Map()
  for (const f of all) {
    if (!groups.has(f.material)) groups.set(f.material, { g: faces(f.material), seen: new Map() })
    const { g, seen } = groups.get(f.material)
    f.p.forEach((p, i) => {
      const n = unit(around.get(key(p)).reduce((sum, o) => dot(o.u, f.u) > limit ? add(sum, o.n) : sum, [0, 0, 0]))
      const id = `${key(p)}|${n.map(v => v.toFixed(2))}|${f.t ? f.t[i].map(v => v.toFixed(5)) : ''}|${f.c ? f.c[i] : ''}`
      if (!seen.has(id)) { seen.set(id, g.positions.length); g.positions.push(p); g.normals.push(n); if (f.t) g.uvs.push(f.t[i]); if (f.c) g.colors.push(f.c[i]) }
      g.indices.push(seen.get(id))
    })
  }
  return [...groups.values()].map(v => v.g)
}

// ── 그늘. 꼭짓점마다 광선을 쏘아 가까운 것에 가린 만큼 어둡게 한다.

export function occluder(parts) {
  // 삼각형은 한 점과 두 변(수 아홉 개)으로, 상자 나무는 [작은 끝, 큰 끝]과 [첫 삼각형, 수, 오른쪽 가지]로 펼쳐 담는다.
  const flat = parts.flatMap(g => { const out = []; for (let i = 0; i < g.indices.length; i += 3) out.push([0, 1, 2].flatMap(k => g.positions[g.indices[i + k]])); return out })
  const boxes = [], links = [], order = []
  const build = list => {
    const at = links.length, box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
    for (const t of list) for (let i = 0; i < 9; i++) { const k = i % 3; if (t[i] < box[k]) box[k] = t[i]; if (t[i] > box[k + 3]) box[k + 3] = t[i] }
    boxes.push(...box); links.push([order.length, list.length, 0])
    if (list.length <= 6) { order.push(...list); return at }
    const size = [0, 1, 2].map(k => box[k + 3] - box[k]), k = size.indexOf(Math.max(...size)), sorted = [...list].sort((p, q) => p[k] + p[k + 3] + p[k + 6] - q[k] - q[k + 3] - q[k + 6]), half = sorted.length >> 1
    links[at][1] = 0
    build(sorted.slice(0, half)); links[at][2] = build(sorted.slice(half))
    return at
  }
  build(flat)
  const B = new Float64Array(boxes), N = new Int32Array(links.flat()), T = new Float64Array(order.flatMap(t => t.map((v, i) => i < 3 ? v : v - t[i % 3]))), stack = new Int32Array(64)
  /** 광선이 처음 만나는 거리. reach 밖이면 reach다. */
  return (ox, oy, oz, dx, dy, dz, reach) => {
    const ix = 1 / (dx || 1e-12), iy = 1 / (dy || 1e-12), iz = 1 / (dz || 1e-12)
    let best = reach, top = 1
    stack[0] = 0
    while (top) {
      const at = stack[--top], b = at * 6, n = at * 3
      const x0 = (B[b] - ox) * ix, x1 = (B[b + 3] - ox) * ix, y0 = (B[b + 1] - oy) * iy, y1 = (B[b + 4] - oy) * iy, z0 = (B[b + 2] - oz) * iz, z1 = (B[b + 5] - oz) * iz
      if (Math.max(0, Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)) > Math.min(best, Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1))) continue
      if (!N[n + 1]) { stack[top++] = N[n + 2]; stack[top++] = at + 1; continue }
      for (let i = N[n] * 9, end = i + N[n + 1] * 9; i < end; i += 9) {
        const ex = T[i + 3], ey = T[i + 4], ez = T[i + 5], fx = T[i + 6], fy = T[i + 7], fz = T[i + 8]
        const px = dy * fz - dz * fy, py = dz * fx - dx * fz, pz = dx * fy - dy * fx, det = ex * px + ey * py + ez * pz
        if (Math.abs(det) < 1e-12) continue
        const sx = ox - T[i], sy = oy - T[i + 1], sz = oz - T[i + 2], u = (sx * px + sy * py + sz * pz) / det
        if (u < 0 || u > 1) continue
        const qx = sy * ez - sz * ey, qy = sz * ex - sx * ez, qz = sx * ey - sy * ex, v = (dx * qx + dy * qy + dz * qz) / det
        if (v < 0 || u + v > 1) continue
        const t = (fx * qx + fy * qy + fz * qz) / det
        if (t > 1e-4 && t < best) best = t
      }
    }
    return best
  }
}
const RAYS = 48, HEMISPHERE = Array.from({ length: RAYS }, (_, i) => { const r = Math.sqrt((i + 0.5) / RAYS), a = i * 2.399963; return [Math.cos(a) * r, Math.sin(a) * r, Math.sqrt(1 - r * r)] })
/** 꼭짓점 색에 그늘을 곱한다. floor는 완전히 가린 곳에 남기는 밝기다. */
export function shade(parts, blocked, { reach, floor = 0.25, gap = 0.004 }) {
  const known = new Map()
  for (const g of parts) {
    g.colors = g.positions.map((p, i) => {
      const n = g.normals[i], id = `${key(p)}|${n.map(v => v.toFixed(1))}`
      if (!known.has(id)) {
        const s = unit(cross(n, Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), o = cross(n, s), from = add(p, mul(n, gap))
        let open = 0
        for (const [x, y, z] of HEMISPHERE) open += blocked(from[0], from[1], from[2], s[0] * x + o[0] * y + n[0] * z, s[1] * x + o[1] * y + n[1] * z, s[2] * x + o[2] * y + n[2] * z, reach)
        // 색은 sRGB로 적으므로 밝기의 비율도 그에 맞춘다.
        known.set(id, mix(floor, 1, open / RAYS / reach) ** (1 / 2.2))
      }
      return (g.colors[i] ?? [1, 1, 1]).map(v => v * known.get(id))
    })
  }
  return parts
}

// ── 획으로 그리는 글자. 너비 4, 높이 6의 칸에 y는 아래로 자란다.

const O = 'M0,1L1,0H3L4,1V5L3,6H1L0,5Z'
const GLYPHS = {
  A: 'M0,6V1.4L1.4,0H2.6L4,1.4V6M0,3.6H4', B: 'M0,0V6H3L4,5.2V3.8L3,3H0M0,0H2.8L3.7,.8V2.2L3,3', C: 'M4,1L3,0H1L0,1V5L1,6H3L4,5', D: 'M0,0V6H2.8L4,4.8V1.2L2.8,0Z', E: 'M4,0H0V6H4M0,3H3.2', F: 'M4,0H0V6M0,3H3.2', G: 'M4,1L3,0H1L0,1V5L1,6H3L4,5V3.2H2.2',
  H: 'M0,0V6M4,0V6M0,3H4', I: 'M1.5,0V6', K: 'M0,0V6M4,0L0,3.6M1.4,2.5L4,6', L: 'M0,0V6H4', M: 'M0,6V0L2,3.4L4,0V6', N: 'M0,6V0L4,6V0', O, P: 'M0,6V0H3L4,1V2.6L3,3.6H0', R: 'M0,6V0H3L4,1V2.4L3,3.3H0M2.2,3.3L4,6', S: 'M4,1L3,0H1L0,1V2L1,3H3L4,4V5L3,6H1L0,5',
  T: 'M0,0H4M2,0V6', U: 'M0,0V5L1,6H3L4,5V0', V: 'M0,0L2,6L4,0', W: 'M0,0L.9,6L2,2.4L3.1,6L4,0', X: 'M0,0L4,6M4,0L0,6', Y: 'M0,0L2,3L4,0M2,3V6',
  0: O, 1: 'M.8,1.2L2.2,0V6', 2: 'M0,1L1,0H3L4,1V2.2L0,6H4', 3: 'M0,0H4L2,2.4H3L4,3.4V5L3,6H1L0,5', 4: 'M3,6V0L0,4.2H4', 5: 'M4,0H0V2.6H3L4,3.6V5L3,6H1L0,5', 6: 'M3.6,0H1.4L0,1.6V5L1,6H3L4,5V3.6L3,2.6H0', 7: 'M0,0H4L1.4,6', 8: 'M1,2.8L.2,2V1L1,0H3L3.8,1V2L3,2.8H1L0,3.8V5L1,6H3L4,5V3.8L3,2.8', 9: 'M.4,6H2.6L4,4.4V1L3,0H1L0,1V2.4L1,3.4H4',
  '-': 'M.6,3H3.4', '.': 'M1.8,5.8H2.2', '/': 'M0,6L4,0', '%': 'M0,6L4,0M.2,.4H1.2V1.4H.2ZM2.8,4.6H3.8V5.6H2.8Z', ' ': '',
}
/** 글자의 획을 place(x, y)로 옮긴 SVG 경로. 글자 높이는 1, 원점은 왼쪽 위다. */
export function letters(text, place, spacing = 1.6) {
  let pen = 0, d = ''
  for (const ch of text) {
    let [x, y] = [0, 0]
    for (const [, op, rest] of (GLYPHS[ch] ?? '').matchAll(/([MLHVZ])([^MLHVZ]*)/g)) {
      if (op === 'Z') { d += 'Z'; continue }
      const v = rest.split(',').map(Number)
      if (op === 'H') x = v[0]; else if (op === 'V') y = v[0]; else [x, y] = v
      const [px, py] = place((pen + x) / 6, y / 6)
      d += `${op === 'M' ? 'M' : 'L'}${px.toFixed(2)},${py.toFixed(2)}`
    }
    pen += (ch === 'I' || ch === '1' ? 3 : 4) + spacing
  }
  return { d, width: (pen - spacing) / 6 }
}
export const lettersWidth = (text, spacing) => letters(text, (x, y) => [x, y], spacing).width

// ── 그림

export const svg = (w, h, body, defs = '') => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs>${defs}</defs>${body}</svg>`)
/** 색과 거칠기를 함께 칠하는 화판. rough를 주지 않은 획은 색만 바꾼다. */
export function easel(w, h, base, rough) {
  const color = [`<rect width="${w}" height="${h}" fill="${base}"/>`], matter = [`<rect width="${w}" height="${h}" fill="${orm(rough)}"/>`], defs = []
  const styled = (d, { fill = 'none', stroke = 'none', width = 0, dash, opacity = 1 }) => `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="${dash ? 'butt' : 'round'}"${dash ? ` stroke-dasharray="${dash}"` : ''} opacity="${opacity}"/>`
  return {
    defs,
    put(d, style) {
      color.push(styled(d, style))
      if (style.rough !== undefined) { const m = orm(style.rough, style.metal); matter.push(styled(d, { ...style, opacity: 1, fill: style.fill && style.fill !== 'none' ? m : 'none', stroke: style.stroke ? m : 'none' })) }
    },
    raw(body) { color.push(body) },
    color: () => svg(w, h, color.join(''), defs.join('')), matter: () => svg(w, h, matter.join('')),
  }
}
export const jpeg = (source, quality = 84) => sharp(source).flatten({ background: '#fff' }).jpeg({ quality, chromaSubsampling: '4:4:4', mozjpeg: true }).toBuffer()
export const png = source => sharp(source).flatten({ background: '#000' }).png({ palette: true, colors: 64, compressionLevel: 9 }).toBuffer()
/** 거칠기와 금속을 orm 그림의 색으로 적는다. */
export const orm = (rough, metal = 0) => `rgb(255,${Math.round(rough * 255)},${Math.round(metal * 255)})`

/** 이어 붙일 수 있는 결. height(u, v)는 0~1에서 한 바퀴 도는 높이다. */
async function tile(size, depth, height, tint) {
  const h = Array.from({ length: size * size }, (_, i) => height(i % size / size, Math.floor(i / size) / size)), at = (x, y) => h[(y + size) % size * size + (x + size) % size]
  const color = Buffer.alloc(size * size * 3), bump = Buffer.alloc(size * size * 3)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 3, n = unit([(at(x - 1, y) - at(x + 1, y)) * depth, (at(x, y + 1) - at(x, y - 1)) * depth, 1])
    for (let k = 0; k < 3; k++) { color[i + k] = clamp(tint(at(x, y))) * 255; bump[i + k] = (n[k] * 0.5 + 0.5) * 255 }
  }
  const raw = { raw: { width: size, height: size, channels: 3 } }
  return { jpeg: await sharp(color, raw).jpeg({ quality: 80, mozjpeg: true }).toBuffer(), bump: await sharp(bump, raw).jpeg({ quality: 88, chromaSubsampling: '4:4:4', mozjpeg: true }).toBuffer(), repeat: true }
}
const hash = (x, y, s) => { let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177); n = Math.imul(n ^ (n >>> 13), 1103515245); return ((n ^ (n >>> 16)) >>> 0) / 4294967296 }
const noise = (u, v, cells, seed, rows = cells) => {
  const x = u * cells, y = v * rows, i = Math.floor(x), j = Math.floor(y), ease = t => t * t * (3 - 2 * t), a = ease(x - i), b = ease(y - j), h = (p, q) => hash((i + p) % cells, (j + q) % rows, seed)
  return mix(mix(h(0, 0), h(1, 0), a), mix(h(0, 1), h(1, 1), a), b)
}
/** 가까운 두 씨앗까지의 거리. 차이가 작은 곳이 주름이다. */
const cracks = (u, v, cells, seed) => {
  let [first, second] = [9, 9]
  const [x, y] = [u * cells, v * cells], [i, j] = [Math.floor(x), Math.floor(y)]
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
    const [p, q] = [(i + a + cells) % cells, (j + b + cells) % cells], d = Math.hypot(i + a + hash(p, q, seed) - x, j + b + hash(p, q, seed + 9) - y)
    if (d < first) [first, second] = [d, first]; else if (d < second) second = d
  }
  return second - first
}
/** 바람에 쓸린 옅은 때를 그림 위에 얹는다. SVG의 난류 필터는 같은 일에 20초가 넘게 걸린다. */
export async function worn(image, size, strength) {
  const n = size / 2, smear = Buffer.alloc(n * n * 4)
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const [u, v] = [x / n, y / n], h = noise(u, v, 8, 11, 100) * 0.55 + noise(u, v, 16, 12, 200) * 0.28 + noise(u, v, 40, 13, 400) * 0.17
    smear.set([51, 54, 51, clamp(h * 1.9 - 0.8) * strength * 255], (y * n + x) * 4)
  }
  return sharp(image).composite([{ input: await sharp(smear, { raw: { width: n, height: n, channels: 4 } }).resize(size).png({ compressionLevel: 1 }).toBuffer() }]).png({ compressionLevel: 1 }).toBuffer()
}
/** 분체 도장, 가죽, 직물의 결과 두들긴 철판, 캔버스, 고무, 누빔, 스웨이드의 결 */
export const grains = {
  powder: () => tile(256, 0.9, (u, v) => noise(u, v, 64, 1) * 0.6 + noise(u, v, 128, 2) * 0.4, h => 0.93 + 0.1 * h),
  leather: () => tile(256, 2.2, (u, v) => clamp(cracks(u + noise(u, v, 9, 5) * 0.03, v + noise(u, v, 9, 6) * 0.03, 26, 3) * 2.6) * 0.85 + noise(u, v, 90, 4) * 0.15, h => 0.78 + 0.22 * h),
  weave: () => tile(256, 1.6, (u, v) => { const [a, b] = [Math.sin(u * 2 * Math.PI * 32), Math.sin(v * 2 * Math.PI * 32)]; return 0.5 + 0.3 * (Math.sign(a * b) > 0 ? Math.abs(a) : Math.abs(b)) + 0.2 * noise(u, v, 64, 7) }, h => 0.74 + 0.26 * h),
  hammer: () => tile(256, 1.5, (u, v) => Math.sqrt(clamp(cracks(u, v, 20, 21) * 1.5)) * 0.8 + noise(u, v, 128, 22) * 0.2, h => 0.88 + 0.13 * h),
  canvas: () => tile(256, 2, (u, v) => { const [a, b] = [Math.sin(u * 2 * Math.PI * 22), Math.sin(v * 2 * Math.PI * 22)]; return clamp(0.45 + 0.4 * (a * b > 0 ? Math.abs(a) ** 0.6 : Math.abs(b) ** 0.6) + 0.3 * (noise(u, v, 90, 23) - 0.5)) }, h => 0.66 + 0.34 * h),
  rubber: () => tile(256, 0.8, (u, v) => noise(u, v, 40, 24) * 0.5 + noise(u, v, 128, 25) * 0.5, h => 0.86 + 0.14 * h),
  quilt: () => tile(256, 9, (u, v) => { const [a, b] = [Math.abs(Math.sin((u + v) * Math.PI * 2)), Math.abs(Math.sin((u - v) * Math.PI * 2))]; return (Math.min(a, 1) * Math.min(b, 1)) ** 0.35 * 0.94 + noise(u, v, 100, 26) * 0.012 }, h => 0.62 + 0.38 * h),
  suede: () => tile(256, 0.7, (u, v) => noise(u, v, 12, 27) * 0.35 + noise(u, v, 110, 28) * 0.65, h => 0.84 + 0.16 * h),
}
