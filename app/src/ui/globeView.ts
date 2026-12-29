import type { LonLat } from '../world/airport/graph'
import type { Airport, Region } from '../world/regions'

/** 지구본을 보는 위치. zoom이 1이면 지구 전체가 보인다. */
export interface GlobeView { lonDeg: number; latDeg: number; zoom: number }
export const ZOOM = { min: 1, max: 14 }
/** 화면 짧은 쪽의 절반을 1로 볼 때 zoom 1인 지구의 반지름 */
export const RADIUS = 0.9
/** 이보다 멀면 나라마다 묶어서 보여 준다. */
const GROUP_ZOOM = 2.5
const DEG = Math.PI / 180

export const wrapLon = (lon: number) => ((lon + 180) % 360 + 360) % 360 - 180
/** 두 자리 사이를 짧은 쪽으로 옮겨 간다. */
export const turn = (a: GlobeView, b: GlobeView, t: number): GlobeView => ({
  lonDeg: wrapLon(a.lonDeg + wrapLon(b.lonDeg - a.lonDeg) * t), latDeg: a.latDeg + (b.latDeg - a.latDeg) * t, zoom: a.zoom * (b.zoom / a.zoom) ** t,
})

/** 지구 위의 점을 화면에 놓는다. x는 오른쪽, y는 위쪽이다. */
export function project(v: GlobeView, [lon, lat]: LonLat) {
  const [l, p, p0] = [(lon - v.lonDeg) * DEG, lat * DEG, v.latDeg * DEG], r = RADIUS * v.zoom
  return {
    x: r * Math.cos(p) * Math.sin(l), y: r * (Math.cos(p0) * Math.sin(p) - Math.sin(p0) * Math.cos(p) * Math.cos(l)),
    visible: Math.sin(p0) * Math.sin(p) + Math.cos(p0) * Math.cos(p) * Math.cos(l) > 0,
  }
}
export function unproject(v: GlobeView, x: number, y: number): LonLat | null {
  const [a, b] = [x / RADIUS / v.zoom, y / RADIUS / v.zoom], c2 = 1 - a * a - b * b
  if (c2 < 0) return null
  const c = Math.sqrt(c2), p0 = v.latDeg * DEG
  return [wrapLon(v.lonDeg + Math.atan2(a, c * Math.cos(p0) - b * Math.sin(p0)) / DEG), Math.asin(Math.max(-1, Math.min(1, b * Math.cos(p0) + c * Math.sin(p0)))) / DEG]
}

const unit = ([lon, lat]: LonLat) => [Math.cos(lat * DEG) * Math.cos(lon * DEG), Math.cos(lat * DEG) * Math.sin(lon * DEG), Math.sin(lat * DEG)]
const lonLat = ([x, y, z]: number[]): LonLat => [Math.atan2(y, x) / DEG, Math.atan2(z, Math.hypot(x, y)) / DEG]
/** 두 점을 잇는 가장 짧은 길 */
export function line(from: LonLat, to: LonLat, steps = 24): LonLat[] {
  const [a, b] = [unit(from), unit(to)]
  return Array.from({ length: steps + 1 }, (_, i) => lonLat(a.map((v, k) => v * (1 - i / steps) + b[k] * i / steps)))
}
/** 모든 점이 들어오도록 가운데와 크기를 정한다. */
export function fit(points: readonly LonLat[]): GlobeView {
  const [lonDeg, latDeg] = lonLat(points.map(unit).reduce((s, p) => s.map((v, i) => v + p[i])))
  const reach = Math.max(...points.map(p => { const q = project({ lonDeg, latDeg, zoom: 1 }, p); return Math.hypot(q.x, q.y) }))
  return { lonDeg, latDeg, zoom: Math.max(ZOOM.min, Math.min(7, 0.55 / Math.max(reach, 1e-6))) }
}

export interface Group { key: string; name: string; at: LonLat; airports: readonly Airport[] }
/** 멀면 나라마다, 가까우면 공항마다 하나의 표식 */
export function groups(regions: readonly Region[], zoom: number): Group[] {
  if (zoom >= GROUP_ZOOM) return regions.flatMap(r => r.airports.map(a => ({ key: a.id, name: a.name, at: a.at, airports: [a] })))
  return regions.flatMap(r => [...new Set(r.airports.map(a => a.country))].map(name => {
    const airports = r.airports.filter(a => a.country === name)
    return { key: `${r.id}/${name}`, name, airports, at: lonLat(airports.map(a => unit(a.at)).reduce((s, p) => s.map((v, i) => v + p[i]))) }
  }))
}
