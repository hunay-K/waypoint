import type { V3 } from '../../domain/types'
import { ecef, frameAt, type GeoFrame } from '../GeoFrame'
import { geoidAt } from '../geoid'
import type { LonLat, TaxiGraph } from './graph'

export interface AirportData {
  airportId: string; name: string; icao: string; timezone: string; sourceId: string; sourceRevision: string; datum: string; license: string
  referenceHeightM: number; reference: LonLat; validationStatus: string; allowedAircraft: string[]
  /** 주 활주로의 양 끝에서 이 안에 있는 진입점에서 이륙한다. */
  entryM?: [number, number]
  runways: { id: string; active: boolean; widthM: number; lengthM: number; ends: { name: string; at: LonLat; altitudeM: number }[] }[]
  stands: { id: string; name: string; node: string; at: LonLat; headingDeg: number; class: string }[]
  taxi: TaxiGraph
  pad: { west: number; east: number; south: number; north: number }
  paved: { west: number; north: number; lonStepDeg: number; latStepDeg: number; w: number; h: number; bits: string }
}

/** 공항 기준점에서 동쪽과 북쪽으로 잰 거리(m) */
export type XY = readonly [eastM: number, northM: number]
/** 한 방향으로 쓰는 활주로. dir은 뜨고 내리며 나아가는 방향이다. */
export interface RunwayEnd {
  name: string; first: boolean; start: XY; dir: XY; headingRad: number; lengthM: number; widthM: number
  altitudeM: number; farAltitudeM: number
}
/** headingRad는 주기장에서 유도로로 나가는 방향이다. */
export interface Stand { id: string; name: string; node: string; at: XY; headingRad: number; class: string }
export interface Port {
  id: string; name: string; icao: string; timezone: string; data: AirportData
  /** 기준점의 평균 해면에 놓은 고정 좌표. 비행 중 옮겨 가는 원점과 별개다. */
  frame: GeoFrame
  xy(at: LonLat): XY
  nodes: Readonly<Record<string, XY>>
  /** 운항에 쓰는 주 활주로의 두 방향 */
  ends: readonly [RunwayEnd, RunwayEnd]
  runways: readonly RunwayEnd[]
  stands: readonly Stand[]
}

const bits = new WeakMap<Port, Uint8Array>()

function build(data: AirportData): Port {
  const frame = frameAt(ecef(...data.reference, geoidAt(...data.reference)))
  const xy = ([lon, lat]: LonLat): XY => { const p = frame.toLocal(ecef(lon, lat, data.referenceHeightM + geoidAt(lon, lat))); return [p[0], p[1]] }
  const way = (r: AirportData['runways'][number], from: number): RunwayEnd => {
    const [a, b] = [r.ends[from], r.ends[1 - from]], start = xy(a.at), far = xy(b.at), n = Math.hypot(far[0] - start[0], far[1] - start[1])
    const dir: XY = [(far[0] - start[0]) / n, (far[1] - start[1]) / n]
    return { name: a.name, first: from === 0, start, dir, headingRad: Math.atan2(dir[0], dir[1]), lengthM: n, widthM: r.widthM, altitudeM: a.altitudeM, farAltitudeM: b.altitudeM }
  }
  const main = data.runways.find(r => r.active)!
  return {
    id: data.airportId, name: data.name, icao: data.icao, timezone: data.timezone, data, frame, xy,
    nodes: Object.fromEntries(Object.entries(data.taxi.nodes).map(([id, n]) => [id, xy(n.at)])),
    ends: [way(main, 0), way(main, 1)], runways: data.runways.map(r => way(r, 0)),
    stands: data.stands.map(s => ({ id: s.id, name: s.name, node: s.node, at: xy(s.at), headingRad: s.headingDeg * Math.PI / 180, class: s.class })),
  }
}

const made = new Map<string, Port>()
const data = new Map<string, AirportData>()
/** 받은 공항 자료를 등록한다. world/packs.ts가 구역을 열 때 부른다. */
export const registerPort = (d: AirportData) => { data.set(d.airportId, d) }
/** 열어 둔 구역의 공항. 자료가 없거나 아직 받지 않았으면 null이다. */
export function portOf(id: string): Port | null {
  const found = data.get(id)
  if (!found) return null
  if (!made.has(id)) made.set(id, build(found))
  return made.get(id)!
}

export const openPorts = () => [...data.keys()].map(id => portOf(id)!)

/** 활주로 시작에서 앞으로 간 거리와 중심선에서 오른쪽으로 벗어난 거리 */
export function alongRunway(end: RunwayEnd, at: XY): [along: number, right: number] {
  const [x, y] = [at[0] - end.start[0], at[1] - end.start[1]]
  return [x * end.dir[0] + y * end.dir[1], x * end.dir[1] - y * end.dir[0]]
}
export const runwayPoint = (end: RunwayEnd, along: number): XY => [end.start[0] + end.dir[0] * along, end.start[1] + end.dir[1] * along]
export const runwayAltitude = (end: RunwayEnd, along: number) => {
  const t = Math.min(1, Math.max(0, along / end.lengthM))
  return end.altitudeM + (end.farAltitudeM - end.altitudeM) * t
}

export function onRunway(port: Port, at: XY, runways: readonly RunwayEnd[] = port.runways) {
  return runways.some(r => { const [along, right] = alongRunway(r, at); return along >= 0 && along <= r.lengthM && Math.abs(right) <= r.widthM / 2 })
}
/** 활주로, 유도로, 계류장처럼 포장된 곳인지 */
export function onPaved(port: Port, at: XY) {
  if (onRunway(port, at)) return true
  const [lon0, lat0] = port.data.reference
  // shortcut: 기준점 둘레 몇 km 안에서만 쓰므로 위도에 따른 축척은 기준점 값으로 고정한다. 더 넓은 공항을 넣으면 타원체 식으로 바꾼다.
  const lon = lon0 + at[0] / (111_320 * Math.cos(lat0 * Math.PI / 180)), lat = lat0 + at[1] / 110_950
  return pavedAt(port, lon, lat)
}
export function pavedAt(port: Port, lonDeg: number, latDeg: number) {
  const { paved: p } = port.data
  const i = Math.floor((lonDeg - p.west) / p.lonStepDeg), j = Math.floor((p.north - latDeg) / p.latStepDeg), k = j * p.w + i
  if (i < 0 || j < 0 || i >= p.w || j >= p.h) return false
  if (!bits.has(port)) bits.set(port, Uint8Array.from(atob(p.bits), c => c.charCodeAt(0)))
  return (bits.get(port)![k >> 3] >> (k & 7) & 1) === 1
}

/** 바람을 안고 뜨고 내리는 방향 */
export const endFor = (port: Port, windEnuMps: V3): RunwayEnd => {
  const head = (e: RunwayEnd) => -(windEnuMps[0] * e.dir[0] + windEnuMps[1] * e.dir[1])
  return head(port.ends[1]) > head(port.ends[0]) + 0.01 ? port.ends[1] : port.ends[0]
}
