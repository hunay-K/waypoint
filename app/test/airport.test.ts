import { expect, test } from 'vitest'
import { findPath, pathLine, type TaxiGraph } from '../src/world/airport/graph'

/** 100m 남짓한 칸을 이은 작은 유도로. S는 주기장, R1과 R2는 활주로 진입점이다. */
const at = { S: [0, 0], A: [0.001, 0], B: [0.002, 0], C: [0.001, 0.001], D: [0.002, 0.001], R1: [0.003, 0], R2: [0.003, 0.001] } as const
const edge = (a: keyof typeof at, b: keyof typeof at, lengthM: number) => ({ id: `${a}${b}`, a, b, lengthM, line: [[...at[a]], [...at[b]]] as [number, number][] })
const graph: TaxiGraph = {
  nodes: Object.fromEntries(Object.entries(at).map(([id, p]) => [id, { at: [...p] as [number, number], ...(id === 'R1' ? { runwayM: 40 } : id === 'R2' ? { runwayM: 900 } : {}) }])),
  edges: [edge('S', 'A', 100), edge('A', 'B', 100), edge('B', 'R1', 100), edge('A', 'C', 90), edge('C', 'D', 100), edge('D', 'B', 100), edge('D', 'R2', 100), edge('R1', 'R2', 10)],
}

test('유도로는 가장 짧은 길을 고르고 활주로를 가로지르지 않는다', () => {
  expect(findPath(graph, 'S', n => n === 'R1')).toEqual({ nodes: ['S', 'A', 'B', 'R1'], edges: ['SA', 'AB', 'BR1'], lengthM: 300 })
  // R1에서 R2로 바로 이어지는 짧은 길은 활주로 위라 쓰지 않는다.
  expect(findPath(graph, 'S', n => n === 'R2')!.edges).toEqual(['SA', 'AC', 'CD', 'DR2'])
})

test('막힌 구간이 있으면 다른 길을 찾고 없으면 null이다', () => {
  expect(findPath(graph, 'S', n => n === 'R1', new Set(['AB']))!.edges).toEqual(['SA', 'AC', 'CD', 'DB', 'BR1'])
  expect(findPath(graph, 'S', n => n === 'R1', new Set(['SA']))).toBeNull()
})

test('활주로에서 나와 주기장으로 갈 때도 같은 길을 쓴다', () => {
  const path = findPath(graph, 'R1', n => n === 'S')!
  expect(path.edges).toEqual(['BR1', 'AB', 'SA'])
  expect(pathLine(graph, path).map(p => p.at)).toEqual([[...at.R1], [...at.B], [...at.A], [...at.S]])
  expect(pathLine(graph, path).map(p => p.edge)).toEqual(['BR1', 'BR1', 'AB', 'SA'])
})
