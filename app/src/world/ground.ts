import { EARTH, openPacks, packOf } from './packs'
import { createSurfaceProvider, tileSizeDeg, type Bounds, type RegionIndex, type Sample, type SurfaceProvider } from './SurfaceProvider'

export const loadHeight = (regionId: string) => async (id: string, signal?: AbortSignal) => {
  const res = await fetch(`${import.meta.env.BASE_URL}world/${regionId}/height/${id}.bin`, { signal })
  if (!res.ok) throw new Error(`높이 타일 ${regionId} ${id}: ${res.status}`)
  return res.arrayBuffer()
}
type Load = (index: RegionIndex) => (id: string, signal: AbortSignal) => Promise<ArrayBuffer>
/** 의뢰 비행의 지면. 그 구역의 상세 자료만 쓴다. */
export const createGround = (regionId: string, load: Load = index => loadHeight(index.id)): SurfaceProvider => { const { index } = packOf(regionId)!; return createSurfaceProvider(index, { load: load(index) }) }

const within = ([w, s, e, n]: Bounds, lon: number, lat: number) => lon >= w && lon <= e && lat >= s && lat <= n
/**
 * 지구 전체의 지면. 열어 둔 상세 구역 안에서는 그 자료를, 밖에서는 성긴 자료를 쓴다.
 * 위치마다 쓰는 자료가 정해져 있어 화면 해상도와 관계없이 같은 답을 준다.
 */
export function createEarthGround(load: Load = index => loadHeight(index.id)): SurfaceProvider & { detailed(lonDeg: number, latDeg: number): boolean } {
  const wide = createSurfaceProvider(EARTH, { load: load(EARTH) })
  const details = openPacks().map(({ index }) => createSurfaceProvider(index, { load: load(index) }))
  const all = [wide, ...details], wrap = (lon: number) => ((lon + 180) % 360 + 360) % 360 - 180
  const south = (lat: number) => Math.max(-90 + 1e-9, lat)
  const at = (lon: number, lat: number) => details.find(d => within(d.index.bounds, lon, lat)) ?? wide
  return {
    index: EARTH,
    detailed: (lon, lat) => at(wrap(lon), lat) !== wide,
    tile: id => wide.tile(id),
    get waiting() { return all.reduce((s, p) => s + p.waiting, 0) },
    get failures() { return Math.max(...all.map(p => p.failures)) },
    peakM: (lon, lat) => at(wrap(lon), lat).peakM(wrap(lon), south(lat)),
    sample(lon, lat): Sample { const p = at(wrap(lon), lat), s = p.sample(wrap(lon), south(lat)); return 'missing' in s ? { missing: `${p.index.id}/${s.missing}` } : s },
    request([west, south, east, north], epoch) {
      const [s, n] = [Math.max(-90, south), Math.min(90, north)]
      // 날짜 변경선을 걸친 범위는 양쪽으로 나눈다.
      const parts: Bounds[] = west < -180 ? [[west + 360, s, 180, n], [-180, s, east, n]] : east > 180 ? [[west, s, 180, n], [-180, s, east - 360, n]] : [[west, s, east, n]]
      for (const [w, , e] of parts) {
        const edge = tileSizeDeg(EARTH.levels.at(-1)!.level) * 1e-6
        wide.request([w, s + edge, e - edge, n], epoch)
        for (const d of details) { const b = d.index.bounds; if (e > b[0] && w < b[2] && n > b[1] && s < b[3]) d.request([w, s, e, n], epoch) }
      }
    },
    cancel: epoch => all.forEach(p => p.cancel(epoch)),
    retry: () => all.forEach(p => p.retry()),
  }
}
