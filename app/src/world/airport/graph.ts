/** [경도, 위도] */
export type LonLat = [lonDeg: number, latDeg: number]
export interface TaxiNode { at: LonLat; /** 주 활주로 첫 끝에서 이 진입점까지의 거리 */ runwayM?: number }
export interface TaxiEdge { id: string; a: string; b: string; lengthM: number; line: LonLat[] }
export interface TaxiGraph { nodes: Record<string, TaxiNode>; edges: TaxiEdge[] }
export interface TaxiPath { nodes: string[]; edges: string[]; lengthM: number }

/** 이보다 급하게 꺾는 길은 이만큼 먼 길로 친다. */
const SHARP = Math.cos(100 * Math.PI / 180)
const SHARP_COST_M = 600

const lines = new WeakMap<TaxiEdge, LonLat[]>()
/** 노드 from에서 시작하는 방향의 선 */
export const directed = (e: TaxiEdge, from: string) => {
  if (e.a === from) return e.line
  if (!lines.has(e)) lines.set(e, [...e.line].reverse())
  return lines.get(e)!
}
const heading = (p: LonLat, q: LonLat) => {
  const x = (q[0] - p[0]) * Math.cos(p[1] * Math.PI / 180), y = q[1] - p[1], n = Math.hypot(x, y) || 1
  return [x / n, y / n]
}

/** 두 노드를 잇는 가장 짧은 유도로. blocked의 구간은 지나지 않고, 활주로 진입점은 양 끝에만 쓴다. */
export function findPath(graph: TaxiGraph, from: string, isGoal: (node: string) => boolean, blocked: ReadonlySet<string> = new Set()): TaxiPath | null {
  interface Step { node: string; edge: TaxiEdge | null; before: Step | null; cost: number }
  const open: Step[] = [{ node: from, edge: null, before: null, cost: 0 }]
  const closed = new Set<string>()
  while (open.length) {
    const at = open.reduce((m, s) => s.cost < m.cost ? s : m)
    open.splice(open.indexOf(at), 1)
    const key = `${at.edge?.id}>${at.node}`
    if (closed.has(key)) continue
    closed.add(key)
    if (isGoal(at.node) && at.edge) {
      const steps: Step[] = []
      for (let s: Step | null = at; s; s = s.before) steps.unshift(s)
      return { nodes: steps.map(s => s.node), edges: steps.slice(1).map(s => s.edge!.id), lengthM: steps.reduce((sum, s) => sum + (s.edge?.lengthM ?? 0), 0) }
    }
    if (at.edge && graph.nodes[at.node].runwayM !== undefined) continue
    for (const e of graph.edges) {
      if (e === at.edge || blocked.has(e.id) || (e.a !== at.node && e.b !== at.node)) continue
      const out = directed(e, at.node)
      let turn = 0
      if (at.edge) {
        const came = directed(at.edge, at.before!.node)
        const [u, v] = [heading(came.at(-2)!, came.at(-1)!), heading(out[0], out[1])]
        if (u[0] * v[0] + u[1] * v[1] < SHARP) turn = SHARP_COST_M
      } else if (graph.nodes[at.node].runwayM !== undefined && graph.nodes[e.a === at.node ? e.b : e.a].runwayM !== undefined) continue
      open.push({ node: e.a === at.node ? e.b : e.a, edge: e, before: at, cost: at.cost + e.lengthM + turn })
    }
  }
  return null
}

/** 경로를 잇는 점들. 각 점은 그 점에 닿을 때 지나는 구간의 ID를 갖는다. */
export function pathLine(graph: TaxiGraph, path: TaxiPath): { at: LonLat; edge: string }[] {
  const out: { at: LonLat; edge: string }[] = []
  path.edges.forEach((id, i) => {
    const line = directed(graph.edges.find(e => e.id === id)!, path.nodes[i])
    for (const at of i ? line.slice(1) : line) out.push({ at, edge: id })
  })
  return out
}
