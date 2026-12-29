import { openPorts } from '../world/airport/port'
import { geoidAt } from '../world/geoid'
import { EARTH, openPacks, type Pack } from '../world/packs'
import { codeAt, POSTS, tileSizeDeg, type HeightTile, type RegionIndex } from '../world/SurfaceProvider'

/** 이 단계까지는 지구 전체 자료를, 그보다 자세한 단계는 열어 둔 구역의 자료를 그린다. */
const WIDE = EARTH.levels.at(-1)!.level
/** 공항 모델이 지면을 대신하는 곳. 지형이 뚫고 올라오지 않게 이만큼 낮춘다. */
const UNDER_M = 3

/** 이 칸을 그릴 자료. code는 파일이 있으면 '1', 모두 바다면 's'다. 없으면 null이고 바로 위 단계의 지형을 늘려 쓴다. */
export function heightSource(x: number, y: number, level: number): { index: RegionIndex; code: string; scaleM: number } | null {
  for (const index of level <= WIDE ? [EARTH] : openPacks().map(p => p.index)) {
    const l = index.levels.find(l => l.level === level), code = l ? codeAt(l, x, y) : '0'
    if (code !== '0') return { index, code, scaleM: l!.scaleM }
  }
  return null
}
export const hasTerrain = (x: number, y: number, level: number) => heightSource(x, y, level) !== null
export const hasImage = ({ imagery }: Pack, x: number, y: number, level: number) => { const l = imagery.levels.find(l => l.level === level); return !!l && codeAt(l, x, y) === '1' }

/** Cesium 지형 타일의 높이. 정표고 H에 지오이드고 N을 더해 타원체고로 바꾼다. */
export function heightsFor(level: number, x: number, y: number, tile: HeightTile | null): Float32Array {
  const d = tileSizeDeg(level), out = new Float32Array(POSTS * POSTS), [west, north] = [-180 + x * d, 90 - y * d]
  const pads = openPorts().map(p => p.data.pad).filter(p => p.west < west + d && p.east > west && p.south < north && p.north > north - d)
  for (let j = 0; j < POSTS; j++) for (let i = 0; i < POSTS; i++) {
    const k = j * POSTS + i, lon = -180 + (x + i / (POSTS - 1)) * d, lat = 90 - (y + j / (POSTS - 1)) * d
    const under = pads.some(p => lon > p.west + 1e-9 && lon < p.east - 1e-9 && lat > p.south + 1e-9 && lat < p.north - 1e-9)
    out[k] = (tile && tile.kinds[k] !== 255 ? tile.heightsM[k] : 0) + geoidAt(lon, lat) - (under ? UNDER_M : 0)
  }
  return out
}
