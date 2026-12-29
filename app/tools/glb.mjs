// 코드로 만든 형상을 GLB로 쓰는 공통 부분. make-models와 make-airports가 함께 쓴다.
import { writeFileSync } from 'node:fs'

export const add = (a, b) => a.map((v, i) => v + b[i])
export const sub = (a, b) => a.map((v, i) => v - b[i])
export const mul = (a, k) => a.map(v => v * k)
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const unit = a => mul(a, 1 / (Math.hypot(...a) || 1))
export const mix = (a, b, t) => a + (b - a) * t
export const rgb = hex => [16, 8, 0].map(s => ((parseInt(hex.slice(1), 16) >> s) & 255) / 255)
/** 색은 화면(sRGB) 값으로 적고 glTF의 선형 값으로 바꾼다. */
export const linear = c => c.map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)

// ── 형상. 각 함수는 { material, positions, normals, colors?, uvs?, indices } 목록을 돌려준다.

export const faces = material => ({ material, positions: [], normals: [], colors: [], uvs: [], indices: [] })
export function quad(g, p, normal, color, uv) {
  const at = g.positions.length
  g.positions.push(...p)
  for (let i = 0; i < p.length; i++) { g.normals.push(normal); if (color) g.colors.push(color); if (uv) g.uvs.push(uv[i]) }
  // 법선 방향에서 보아 반시계가 되도록 감는다.
  const front = dot(cross(sub(p[1], p[0]), sub(p[2], p[0])), normal) > 0
  for (let i = 2; i < p.length; i++) g.indices.push(at, ...(front ? [at + i - 1, at + i] : [at + i, at + i - 1]))
}
export function box(material, c, h, color) {
  const g = faces(material)
  for (let axis = 0; axis < 3; axis++) for (const s of [-1, 1]) {
    const n = [0, 0, 0]; n[axis] = s
    const [a, b] = [(axis + 1) % 3, (axis + 2) % 3]
    quad(g, [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => { const p = [...c]; p[axis] += s * h[axis]; p[a] += u * h[a]; p[b] += v * h[b]; return p }), n, color)
  }
  return [g]
}
/** 고리를 이어 붙인 매끈한 겉면. materialAt(단면, 둘레)로 칸마다 재질을 고른다. */
export function loft(rings, materialAt, { caps = true, closed = true } = {}) {
  const count = rings[0].length
  const centers = rings.map(r => mul(r.reduce(add), 1 / count))
  const normals = rings.map(r => r.map(() => [0, 0, 0]))
  const cells = []
  for (let i = 0; i + 1 < rings.length; i++) for (let j = 0; j < (closed ? count : count - 1); j++) {
    const k = (j + 1) % count
    const p = [rings[i][j], rings[i][k], rings[i + 1][k], rings[i + 1][j]]
    let n = cross(sub(p[2], p[0]), sub(p[3], p[1]))
    if (dot(n, sub(mul(p.reduce(add), 0.25), mul(add(centers[i], centers[i + 1]), 0.5))) < 0) n = mul(n, -1)
    for (const [a, b] of [[i, j], [i, k], [i + 1, k], [i + 1, j]]) normals[a][b] = add(normals[a][b], n)
    cells.push({ i, j, k, p, n })
  }
  const groups = new Map()
  for (const { i, j, k, p, n } of cells) {
    const material = typeof materialAt === 'function' ? materialAt(i, j) : materialAt
    if (!groups.has(material)) groups.set(material, faces(material))
    const g = groups.get(material)
    quad(g, p, unit(n))
    g.normals.splice(-4, 4, ...[[i, j], [i, k], [i + 1, k], [i + 1, j]].map(([a, b]) => unit(normals[a][b])))
  }
  if (caps) for (const [i, toward] of [[0, 1], [rings.length - 1, -1]]) {
    const g = faces(typeof materialAt === 'function' ? materialAt(Math.min(i, rings.length - 2), 0) : materialAt)
    quad(g, rings[i], unit(sub(centers[i], centers[i + toward])))
    groups.set(Symbol(), g)
  }
  return [...groups.values()]
}
export function tube(material, from, to, r0, r1 = r0, seg = 20) {
  const axis = unit(sub(to, from))
  const a = unit(cross(axis, Math.abs(axis[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), b = cross(axis, a)
  const ring = (c, r) => Array.from({ length: seg }, (_, i) => { const t = i / seg * 2 * Math.PI; return add(c, add(mul(a, Math.cos(t) * r), mul(b, Math.sin(t) * r))) })
  return loft([ring(from, Math.max(r0, 1e-3)), ring(to, Math.max(r1, 1e-3))], material)
}
// ── GLB 작성

/**
 * 재질에는 색 그림(jpeg), 거칠기와 금속 그림(orm), 법선 그림(bump)을 넣을 수 있다. repeat는 그림을 이어 붙이고 glow는 스스로 빛나는 색이다.
 * compact는 법선, 꼭짓점 색, 번호를 작은 형식으로 쓴다.
 */
export function createModel(materials, toGl, note, { compact = false } = {}) {
  const nodes = [], meshes = [], accessors = [], views = [], chunks = []
  let size = 0
  const store = (typed, target, extra, stride) => {
    const bytes = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength)
    const padded = Buffer.concat([bytes, Buffer.alloc((4 - bytes.length % 4) % 4)])
    views.push({ buffer: 0, byteOffset: size, byteLength: bytes.length, ...(stride ? { byteStride: stride } : {}), target })
    chunks.push(padded)
    size += padded.length
    accessors.push({ bufferView: views.length - 1, ...extra })
    return accessors.length - 1
  }
  const names = Object.keys(materials)
  return {
    /** basis와 pivot은 노드 자신의 좌표계다. geometry는 pivot 기준 노드 좌표로 준다. */
    node(name, geometry = [], { pivot = [0, 0, 0], basis = null } = {}) {
      const node = { name, translation: toGl(pivot) }
      if (basis) node.rotation = quaternion(basis, toGl)
      const byMaterial = new Map()
      for (const g of geometry.flat()) {
        const all = byMaterial.get(g.material) ?? faces(g.material)
        const base = all.positions.length
        for (const key of ['positions', 'normals', 'colors', 'uvs']) for (const v of g[key]) all[key].push(v)
        for (const i of g.indices) all.indices.push(base + i)
        byMaterial.set(g.material, all)
      }
      if (byMaterial.size) {
        node.mesh = meshes.length
        meshes.push({ name, primitives: [...byMaterial.values()].map(g => {
          const count = g.positions.length
          const p = g.positions.map(toGl)
          const range = pick => [0, 1, 2].map(i => p.reduce((m, v) => pick(m, Math.fround(v[i])), pick === Math.min ? Infinity : -Infinity))
          const attributes = {
            POSITION: store(new Float32Array(p.flat()), 34962, { componentType: 5126, count, type: 'VEC3', min: range(Math.min), max: range(Math.max) }),
            NORMAL: compact ? store(new Int8Array(g.normals.flatMap(n => [...toGl(n).map(v => Math.round(v * 127)), 0])), 34962, { componentType: 5120, normalized: true, count, type: 'VEC3' }, 4)
              : store(new Float32Array(g.normals.map(toGl).flat()), 34962, { componentType: 5126, count, type: 'VEC3' }),
          }
          if (g.colors.length) attributes.COLOR_0 = compact ? store(new Uint8Array(g.colors.flatMap(c => [...linear(c).map(v => Math.round(v * 255)), 255])), 34962, { componentType: 5121, normalized: true, count, type: 'VEC4' })
            : store(new Float32Array(g.colors.map(c => [...linear(c), 1]).flat()), 34962, { componentType: 5126, count, type: 'VEC4' })
          if (g.uvs.length) attributes.TEXCOORD_0 = store(new Float32Array(g.uvs.flat()), 34962, { componentType: 5126, count, type: 'VEC2' })
          const small = compact && count < 65536
          return { attributes, indices: store(small ? new Uint16Array(g.indices) : new Uint32Array(g.indices), 34963, { componentType: small ? 5123 : 5125, count: g.indices.length, type: 'SCALAR' }), material: names.indexOf(g.material) }
        }) })
      }
      nodes.push(node)
    },
    write(file) {
      const unlit = Object.values(materials).some(m => m.unlit)
      const maps = names.flatMap(n => ['jpeg', 'orm', 'bump'].filter(k => materials[n][k]).map(k => ({ n, k, data: materials[n][k], repeat: !!materials[n].repeat })))
      const images = maps.map(({ n, k, data }) => {
        views.push({ buffer: 0, byteOffset: size, byteLength: data.length })
        chunks.push(data, Buffer.alloc((4 - data.length % 4) % 4))
        size += data.length + (4 - data.length % 4) % 4
        return { name: k === 'jpeg' ? n : `${n}-${k}`, mimeType: data[0] === 0x89 ? 'image/png' : 'image/jpeg', bufferView: views.length - 1 }
      })
      const map = (n, k) => ({ index: maps.findIndex(m => m.n === n && m.k === k) })
      const json = {
        asset: { version: '2.0', generator: 'WAYPOINT tools/make-models.mjs', extras: { note } }, scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }],
        ...(unlit || compact ? { extensionsUsed: [...unlit ? ['KHR_materials_unlit'] : [], ...compact ? ['KHR_mesh_quantization'] : []] } : {}), ...(compact ? { extensionsRequired: ['KHR_mesh_quantization'] } : {}),
        ...(images.length ? { images, samplers: [{ minFilter: 9987, magFilter: 9729, wrapS: 33071, wrapT: 33071 }, ...maps.some(m => m.repeat) ? [{ minFilter: 9987, magFilter: 9729, wrapS: 10497, wrapT: 10497 }] : []], textures: images.map((_, source) => ({ source, sampler: maps[source].repeat ? 1 : 0 })) } : {}),
        nodes, meshes, accessors, bufferViews: views, buffers: [{ byteLength: size }],
        materials: names.map(name => {
          const { color, metal = 0, rough = 0.7, alpha = 1, unlit: flat, twoSided, jpeg, orm, bump, glow } = materials[name]
          return {
            name, pbrMetallicRoughness: { baseColorFactor: [...linear(rgb(color)), alpha], metallicFactor: metal, roughnessFactor: rough, ...(jpeg ? { baseColorTexture: map(name, 'jpeg') } : {}), ...(orm ? { metallicRoughnessTexture: map(name, 'orm') } : {}) },
            ...(bump ? { normalTexture: map(name, 'bump') } : {}), ...(glow ? { emissiveFactor: linear(rgb(glow)) } : {}),
            ...(alpha < 1 ? { alphaMode: 'BLEND' } : {}), ...(twoSided ? { doubleSided: true } : {}), ...(flat ? { extensions: { KHR_materials_unlit: {} } } : {}),
          }
        }),
      }
      const text = Buffer.from(JSON.stringify(json))
      const body = [Buffer.concat([text, Buffer.alloc((4 - text.length % 4) % 4, ' ')]), Buffer.concat(chunks)]
      const head = Buffer.alloc(12)
      head.write('glTF'); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 16 + body[0].length + body[1].length, 8)
      const chunk = (b, type) => { const h = Buffer.alloc(8); h.writeUInt32LE(b.length, 0); h.writeUInt32LE(type, 4); return Buffer.concat([h, b]) }
      const out = Buffer.concat([head, chunk(body[0], 0x4e4f534a), chunk(body[1], 0x004e4942)])
      writeFileSync(new URL(`../public/models/${file}.glb`, import.meta.url), out)
      console.log(`${file}.glb  ${(out.length / 1024).toFixed(0)} KB, 노드 ${nodes.length}개`)
    },
  }
}
/** 노드의 세 축이 basis를 향하는 회전. glTF 축으로 옮긴 행렬에서 구한다. */
export function quaternion(basis, toGl) {
  // toGl은 축을 바꾸는 회전이므로 R' = G R Gᵀ이다.
  const G = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(toGl)
  const column = k => { // R' 의 k번째 열 = G R Gᵀ e_k
    const v = [0, 1, 2].map(i => G[i][k])
    return toGl(add(add(mul(basis[0], v[0]), mul(basis[1], v[1])), mul(basis[2], v[2])))
  }
  const [x, y, z] = [column(0), column(1), column(2)]
  const w = Math.sqrt(Math.max(0, 1 + x[0] + y[1] + z[2])) / 2
  if (w < 0.1) throw new Error('90도를 크게 넘는 노드 회전은 쓰지 않는다.')
  return [(y[2] - z[1]) / (4 * w), (z[0] - x[2]) / (4 * w), (x[1] - y[0]) / (4 * w), w]
}

/** 지역 축(동, 북, 상)에서 glTF(Y위, Z앞)로. */
export const fromLocal = ([e, n, u]) => [n, u, e]
