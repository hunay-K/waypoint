import { findPath, pathLine, type TaxiPath } from './graph'
import { alongRunway, runwayPoint, type Port, type RunwayEnd, type Stand, type XY } from './port'

/** 지상에서 따라갈 선. spans는 예약하는 유도로 구간이 선의 어디인지를 나타낸다. */
export interface TaxiRoute {
  points: readonly XY[]
  alongM: readonly number[]
  spans: readonly { id: string; from: number; to: number }[]
  /** 구간의 경계가 되는 유도로 지점. spans보다 하나 많다. */
  nodes: readonly string[]
  /** 활주로에 들어가기 전에 멈추는 곳 */
  holdM: number | null
}

/** 활주로 중심선에서 정지선까지 */
const HOLD_OFF_M = 75
/** 활주로에 들어간 뒤 기수를 맞추며 나아가는 거리 */
const LINE_UP_M = 70
/** 공항 자료에 없을 때 이륙을 시작할 수 있는 진입점의 범위 */
const ENTRY_M = 300
const STAND_HALF_M = 15
const gap = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1])

function route(port: Port, lead: XY[], path: TaxiPath, tail: XY[]): TaxiRoute {
  const points: XY[] = [], alongM: number[] = [], spans: { id: string; from: number; to: number }[] = []
  const put = (p: XY) => {
    const last = points.at(-1)
    if (last && gap(last, p) < 0.5) return
    alongM.push(last ? alongM.at(-1)! + gap(last, p) : 0)
    points.push(p)
  }
  lead.forEach(put)
  for (const { at, edge } of pathLine(port.data.taxi, path)) {
    put(port.xy(at))
    const here = alongM.at(-1)!
    if (spans.at(-1)?.id === edge) spans.at(-1)!.to = here
    else spans.push({ id: edge, from: spans.at(-1)?.to ?? here, to: here })
  }
  tail.forEach(put)
  return { points, alongM, spans, nodes: path.nodes, holdM: null }
}

const segment = (r: TaxiRoute, m: number) => {
  const i = r.alongM.findIndex(v => v > m)
  return i < 0 ? r.points.length - 1 : Math.max(1, i)
}
export function pointAt(r: TaxiRoute, m: number): XY {
  const i = segment(r, m), [a, b] = [r.points[i - 1], r.points[i]], t = Math.min(1, Math.max(0, (m - r.alongM[i - 1]) / (r.alongM[i] - r.alongM[i - 1])))
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}
export function headingAt(r: TaxiRoute, m: number) {
  const i = segment(r, m)
  return Math.atan2(r.points[i][0] - r.points[i - 1][0], r.points[i][1] - r.points[i - 1][1])
}
/** 선에서 가장 가까운 곳까지의 거리. 지난번 위치 둘레에서만 찾아, 겹치는 길에서 건너뛰지 않는다. */
export function project(r: TaxiRoute, at: XY, nearM: number): number {
  const search = (lo: number, hi: number) => {
    let best = Infinity, m = nearM
    for (let i = 1; i < r.points.length; i++) {
      if (r.alongM[i] < lo || r.alongM[i - 1] > hi) continue
      const [a, b] = [r.points[i - 1], r.points[i]], n = r.alongM[i] - r.alongM[i - 1]
      const t = Math.min(1, Math.max(0, ((at[0] - a[0]) * (b[0] - a[0]) + (at[1] - a[1]) * (b[1] - a[1])) / (n * n)))
      const d = Math.hypot(a[0] + (b[0] - a[0]) * t - at[0], a[1] + (b[1] - a[1]) * t - at[1])
      if (d < best) { best = d; m = r.alongM[i - 1] + n * t }
    }
    return { best, m }
  }
  const near = search(nearM - 20, nearM + 60)
  return near.best < 40 ? near.m : search(0, Infinity).m
}

/** 주기장(또는 이미 와 있는 유도로 지점)에서 활주로 시작 쪽까지. 활주로에 들어서면 중심선을 따라 기수를 맞춘다. */
export function routeOut(port: Port, from: Pick<Stand, 'node' | 'at'>, end: RunwayEnd, blocked?: ReadonlySet<string>): TaxiRoute | null {
  const { taxi, entryM } = port.data, limitM = entryM?.[end.first ? 0 : 1] ?? ENTRY_M
  const along = (node: string) => alongRunway(end, port.nodes[node])[0]
  const path = findPath(taxi, from.node, n => taxi.nodes[n].runwayM !== undefined && along(n) <= limitM, blocked)
  if (!path) return null
  const entry = along(path.nodes.at(-1)!)
  const r = route(port, [from.at], path, [25, 45, LINE_UP_M].map(d => runwayPoint(end, entry + d)))
  let holdM = r.spans.at(-1)!.to
  while (holdM > 0 && Math.abs(alongRunway(end, pointAt(r, holdM))[1]) < HOLD_OFF_M) holdM -= 2
  return { ...r, holdM }
}

/** 활주로의 fromM에서 앞쪽 출구로 나가 주기장까지. exitM보다 먼 출구가 없으면 되돌아간다. */
export function routeIn(port: Port, end: RunwayEnd, fromM: number, exitM: number, stand: Stand, blocked?: ReadonlySet<string>): TaxiRoute | null {
  const { taxi } = port.data
  const exits = Object.keys(taxi.nodes).filter(n => taxi.nodes[n].runwayM !== undefined).map(node => ({ node, along: alongRunway(end, port.nodes[node])[0] }))
  const best = (list: typeof exits) => {
    let found: { path: TaxiPath; along: number } | null = null, least = Infinity
    for (const { node, along } of list) {
      const path = findPath(taxi, node, n => n === stand.node, blocked)
      if (!path) continue
      const [a, b] = pathLine(taxi, path).map(p => port.xy(p.at))
      // 진행 방향을 거슬러 꺾는 출구는 조금 더 멀어도 되는 다른 출구보다 뒤로 미룬다.
      const back = (b[0] - a[0]) * end.dir[0] + (b[1] - a[1]) * end.dir[1] < -0.3 * gap(a, b)
      const cost = Math.abs(along - fromM) + path.lengthM + Number(back) * 600
      if (cost < least) { least = cost; found = { path, along } }
    }
    return found
  }
  const found = best(exits.filter(e => e.along >= exitM)) ?? best(exits)
  if (!found) return null
  const ahead = found.along > fromM
  return route(port, [runwayPoint(end, fromM), ...ahead ? [runwayPoint(end, Math.max(fromM + 1, found.along - 20))] : []], found.path, [stand.at])
}

/** 지금 구간(here)의 끝까지는 그대로 가고, 그 뒤는 막힌 구간을 피해 새로 찾은 길로 바꾼다. */
export function reroute(port: Port, r: TaxiRoute, here: number, goal: Stand | RunwayEnd, taken: ReadonlySet<string>): TaxiRoute | null {
  const node = r.nodes[here + 1], from = { node, at: port.nodes[node] }, blocked = new Set(taken).add(r.spans[here].id)
  const path = 'node' in goal ? findPath(port.data.taxi, node, n => n === goal.node, blocked) : null
  const next = 'node' in goal ? path && route(port, [from.at], path, [goal.at]) : routeOut(port, from, goal, blocked)
  if (!next) return null
  const to = r.spans[here].to, keep = r.alongM.filter(m => m <= to + 0.01).length
  return {
    points: [...r.points.slice(0, keep), ...next.points.slice(1)], alongM: [...r.alongM.slice(0, keep), ...next.alongM.slice(1).map(m => m + to)],
    spans: [...r.spans.slice(0, here + 1), ...next.spans.map(s => ({ ...s, from: s.from + to, to: s.to + to }))],
    nodes: [...r.nodes.slice(0, here + 2), ...next.nodes.slice(1)], holdM: next.holdM === null ? null : next.holdM + to,
  }
}

/** 주기장 자리의 네모 안인지. 바퀴 위치마다 확인한다. */
export function inStand(stand: Stand, at: XY) {
  const [x, y] = [at[0] - stand.at[0], at[1] - stand.at[1]], [s, c] = [Math.sin(stand.headingRad), Math.cos(stand.headingRad)]
  return Math.abs(x * s + y * c) <= STAND_HALF_M && Math.abs(x * c - y * s) <= STAND_HALF_M
}
