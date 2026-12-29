import { readFileSync, statSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { AIRCRAFT, specOf } from '../src/aircraft/specs'
import { basisOf, cockpitOf, HOME_VIEW, lens } from '../src/cockpit/layout'
import type { AircraftId, V3 } from '../src/domain/types'
import { blink } from '../src/render/sheen'

const CRAFT = Object.keys(AIRCRAFT) as AircraftId[]

interface Part { node: string; material: string; tri: [V3, V3, V3][] }
const path = (name: string) => `public/models/${name}.glb`
/** GLB의 삼각형을 기체 축(전방, 우측, 하방)으로 읽는다. */
function read(name: string): Part[] {
  const file = readFileSync(path(name)), size = file.readUInt32LE(12), json = JSON.parse(file.toString('utf8', 20, 20 + size)), bin = file.subarray(28 + size)
  const values = (i: number) => {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView], at = bin.byteOffset + (v.byteOffset ?? 0) + (a.byteOffset ?? 0), n = a.count * ({ SCALAR: 1, VEC3: 3 } as Record<string, number>)[a.type]
    const bytes = bin.buffer.slice(at, at + n * (a.componentType === 5123 ? 2 : 4))
    return a.componentType === 5126 ? new Float32Array(bytes) : a.componentType === 5123 ? new Uint16Array(bytes) : new Uint32Array(bytes)
  }
  return json.nodes.flatMap((node: { name: string; mesh?: number; translation?: number[]; rotation?: number[] }) => node.mesh === undefined ? [] : json.meshes[node.mesh].primitives.map((p: { attributes: { POSITION: number }; indices: number; material: number }) => {
    const pos = values(p.attributes.POSITION), index = values(p.indices), [x, y, z, w] = node.rotation ?? [0, 0, 0, 1], t = node.translation ?? [0, 0, 0]
    const at = (i: number): V3 => {
      const [a, b, c] = pos.subarray(i * 3, i * 3 + 3), [u, v, s] = [2 * (y * c - z * b), 2 * (z * a - x * c), 2 * (x * b - y * a)]
      const q = [a + w * u + y * s - z * v + t[0], b + w * v + z * u - x * s + t[1], c + w * s + x * v - y * u + t[2]]
      return [q[2], -q[0], -q[1]]
    }
    return { node: node.name, material: json.materials[p.material].name, tri: Array.from({ length: index.length / 3 }, (_, i) => [at(index[i * 3]), at(index[i * 3 + 1]), at(index[i * 3 + 2])]) }
  }))
}
/** 그래픽 장치가 따로 준비해야 하는 재질의 종류. 색이나 거칠기의 값이 아니라 어떤 자료를 쓰는지로 갈린다. */
function kinds(name: string) {
  const file = readFileSync(path(name)), { materials, meshes } = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12)))
  return new Set(meshes.flatMap((m: { primitives: { material: number; attributes: object }[] }) => m.primitives.map(({ material, attributes }) => {
    const { pbrMetallicRoughness: p, normalTexture, emissiveFactor, alphaMode, doubleSided } = materials[material]
    return JSON.stringify([Object.keys(attributes).sort(), Object.keys(p).filter(k => k.endsWith('Texture')).sort(), p.baseColorFactor.some((v: number) => v !== 1), p.metallicFactor === 1, p.roughnessFactor === 1, !!normalTexture, !!emissiveFactor, alphaMode, doubleSided])
  })))
}
const count = (parts: Part[]) => parts.reduce((n, p) => n + p.tri.length, 0)
const span = (parts: Part[], axis: number) => parts.flatMap(p => p.tri.flat()).reduce(([a, b], v) => [Math.min(a, v[axis]), Math.max(b, v[axis])], [Infinity, -Infinity])

/** 눈에서 나간 광선이 처음 만나는 삼각형까지의 거리 */
function hit(from: V3, dir: V3, parts: Part[]) {
  let best = Infinity, node = ''
  for (const part of parts) for (const [a, b, c] of part.tri) {
    const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
    const p = [dir[1] * f[2] - dir[2] * f[1], dir[2] * f[0] - dir[0] * f[2], dir[0] * f[1] - dir[1] * f[0]], det = e[0] * p[0] + e[1] * p[1] + e[2] * p[2]
    if (Math.abs(det) < 1e-12) continue
    const s = [from[0] - a[0], from[1] - a[1], from[2] - a[2]], u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) / det
    if (u < 0 || u > 1) continue
    const q = [s[1] * e[2] - s[2] * e[1], s[2] * e[0] - s[0] * e[2], s[0] * e[1] - s[1] * e[0]], v = (dir[0] * q[0] + dir[1] * q[1] + dir[2] * q[2]) / det
    if (v < 0 || u + v > 1) continue
    const t = (f[0] * q[0] + f[1] * q[1] + f[2] * q[2]) / det
    if (t > 1e-4 && t < best) { best = t; node = part.node }
  }
  return { best, node }
}

describe.each(CRAFT)('%s의 모델', craft => {
  const outside = read(`${craft}-exterior`), inside = read(`${craft}-cockpit`), spec = specOf(craft)

  test('바퀴 밑면은 물리 접점의 높이에 있고 다른 부품은 땅에 닿지 않는다', () => {
    for (const g of spec.gearContacts) expect(Math.abs(span(outside.filter(p => p.node === `GEAR_${g.id}`), 2)[1] - g.positionM[2]), g.id).toBeLessThan(0.02)
    const others = outside.filter(p => !p.node.startsWith('GEAR_')), lowest = Math.min(...spec.gearContacts.map(g => g.positionM[2]))
    expect(span(others, 2)[1]).toBeLessThan(lowest - 0.2)
  })
  test('날개폭과 동체의 길이, 높이가 물리 모델과 맞는다', () => {
    const fixed = outside.filter(p => p.node === 'AIRFRAME'), wings = span(fixed, 1), body = outside.filter(p => p.node === 'FUSELAGE'), [nose, belly, tail] = spec.hullPointsM
    expect(Math.abs(wings[1] - wings[0] - spec.spanM)).toBeLessThan(0.6)
    expect(wings[0]).toBeCloseTo(-wings[1], 1)
    expect(Math.abs(span(body, 0)[1] - nose[0])).toBeLessThan(0.15)
    // 그리핀 C의 꼬리는 동체가 아니라 날개에서 뻗은 막대의 끝이다.
    expect(Math.abs(span([...body, ...craft === 'griffinC' ? fixed : []], 0)[0] - tail[0])).toBeLessThan(0.3)
    expect(Math.abs(span(body, 2)[1] - belly[2])).toBeLessThan(0.12)
  })
  test('번쩍이는 등화가 이름 붙은 노드로 있다', () => {
    for (const name of ['STROBE', 'BEACON']) expect(outside.some(p => p.node === name), name).toBe(true)
  })
  test('용량과 삼각형이 한도 안에 있다', () => {
    const mb = (names: string[]) => names.reduce((sum, n) => sum + statSync(path(`${craft}-${n}`)).size, 0) / 1e6
    expect(mb(['exterior', 'cockpit', 'screens'])).toBeLessThan(3.5)
    expect(count(outside)).toBeLessThan(80_000)
    expect(count(inside)).toBeLessThan(80_000)
  })
  test('재질의 종류가 적어 비행 화면이 늦게 열리지 않는다', () => {
    // 종류마다 셰이더를 준비하는 데 0.1초쯤 든다.
    expect([...kinds(`${craft}-exterior`)].length).toBeLessThanOrEqual(4)
    expect([...kinds(`${craft}-cockpit`)].length).toBeLessThanOrEqual(2)
  })
  test('장식이 계기 화면과 조작면을 가리지 않는다', () => {
    const { EYE, SCREENS, LABELS, CONTROLS } = cockpitOf(craft), decor = inside.filter(p => ['PANEL', 'SHELL'].includes(p.node))
    const clear = (name: string, p: V3) => {
      const d = [p[0] - EYE[0], p[1] - EYE[1], p[2] - EYE[2]] as unknown as V3, { best, node } = hit(EYE, d, decor)
      expect(best, `${name}: ${node}`).toBeGreaterThan(0.999)
    }
    const across = ([a, b, , d]: readonly V3[], u: number, v: number) => [0, 1, 2].map(i => a[i] + (b[i] - a[i]) * u + (d[i] - a[i]) * v) as unknown as V3
    for (const [name, { corners }] of [...Object.entries(SCREENS), ...Object.entries(LABELS)]) for (const u of [0.02, 0.25, 0.5, 0.75, 0.98]) for (const v of [0.04, 0.5, 0.96]) clear(name, across(corners as readonly V3[], u, v))
    for (const [name, { centerM }] of Object.entries(CONTROLS)) if (name !== 'MAP') clear(name, centerM.map((v, i) => v - basisOf(HOME_VIEW).forward[i] * 0.012) as unknown as V3)
  })
  test('앞창의 가운데로 바깥이 보인다', () => {
    const { EYE, SCREENS } = cockpitOf(craft), { forward, right, down } = basisOf(HOME_VIEW), { tanX, tanY } = lens(16 / 9, 1), mission = SCREENS.MISSION?.rect
    for (let u = 0.3; u <= 0.7; u += 0.05) for (let v = 0.05; v <= 0.431; v += 0.038) {
      // 임무 표시가 서는 자리와 그 테두리는 빼고 본다.
      if (mission && v > mission.v0 - 0.02 && u > mission.u0 - 0.015 && u < mission.u1 + 0.015) continue
      const ray = [0, 1, 2].map(i => forward[i] + right[i] * (u - 0.5) * 2 * tanX + down[i] * (v - 0.5) * 2 * tanY) as unknown as V3
      expect(hit(EYE, ray, inside).best, `${u.toFixed(2)}, ${v.toFixed(2)}`).toBe(Infinity)
    }
  })
})

test.each(CRAFT)('%s의 격납고 사진이 있고 가볍다', craft => {
  const file = readFileSync(`public/hangar/${craft}.webp`)
  expect(file.toString('latin1', 8, 12)).toBe('WEBP')
  expect(file.length / 1e3).toBeLessThan(300)
})

test('주변 항공기는 가벼운 모델을 쓴다', () => {
  const far = read('hani12-far')
  expect(statSync(path('hani12-far')).size / 1e6).toBeLessThan(0.5)
  expect(count(far)).toBeLessThan(8000)
  // 가까운 모델과 같은 종류만 써서 처음 보일 때 멈칫하지 않는다.
  const near = kinds('hani12-exterior')
  expect([...kinds('hani12-far')].filter(k => !near.has(k))).toEqual([])
  expect(readFileSync('src/render/earth.ts', 'utf8')).toContain("load('hani12-far'")
})

test('번쩍이는 등은 1초에 한 번쯤 켜지고 둘이 함께 켜지지 않는다', () => {
  const ticks = Array.from({ length: 600 }, (_, i) => blink(i))
  for (const lamp of ['STROBE', 'BEACON'] as const) {
    const flashes = ticks.filter((t, i) => t[lamp] && !ticks[i - 1]?.[lamp]).length
    // 빛에 민감한 사람을 위해 1초에 세 번을 넘지 않는다.
    expect(flashes, lamp).toBeGreaterThanOrEqual(8)
    expect(flashes, lamp).toBeLessThanOrEqual(12)
  }
  expect(ticks.some(t => t.STROBE && t.BEACON)).toBe(false)
})
