import { registerPort, type AirportData } from './airport/port'
import earth from './earth.json' with { type: 'json' }
import { REGIONS } from './regions'
import type { LevelIndex, RegionIndex } from './SurfaceProvider'

export interface Imagery { date: string; credit: string; levels: Omit<LevelIndex, 'scaleM'>[] }
export interface Pack { index: RegionIndex; imagery: Imagery }

/** 지구 전체의 성긴 지형. 상세 구역 밖에서는 이 자료만 있다. */
export const EARTH = earth as unknown as RegionIndex

// 구역의 타일 목록과 공항 자료는 그 구역을 비행할 때만 내려받는다. 여기에 없는 구역은 단축 운항만 할 수 있다.
const files = () => import.meta.glob<{ default: unknown }>(['./*.json', './airport/*.json', '!./earth.json', '!./geoid.json'])
const read = async (path: string) => (await files()[path]()).default
const packs = new Map<string, Pack>(), jobs = new Map<string, Promise<void>>()

export const packOf = (regionId: string) => packs.get(regionId)
export const openPacks = () => [...packs.values()]
/** 이 자리를 덮는 상세 자료. 없으면 성긴 지형만 있는 미검수 지역이다. */
export const packAt = (lonDeg: number, latDeg: number) => openPacks().find(({ index: { bounds: [w, s, e, n] } }) => lonDeg >= w && lonDeg <= e && latDeg >= s && latDeg <= n)
export function addPack(regionId: string, index: unknown, imagery: unknown, airports: readonly unknown[]) {
  airports.forEach(a => registerPort(a as AirportData))
  packs.set(regionId, { index: index as RegionIndex, imagery: imagery as Imagery })
}
/** 이 구역의 자료를 연다. 이미 열었으면 바로 끝난다. 실패하면 다음에 다시 받을 수 있다. */
export function openRegion(regionId: string): Promise<void> {
  if (!jobs.has(regionId)) {
    const region = REGIONS.find(r => r.id === regionId)!
    const job = Promise.all([read(`./${regionId}.json`), read(`./${regionId}-imagery.json`), ...region.airports.map(a => read(`./airport/${a.id}.json`))]).then(([index, imagery, ...airports]) => addPack(regionId, index, imagery, airports))
    jobs.set(regionId, job)
    job.catch(() => jobs.delete(regionId))
  }
  return jobs.get(regionId)!
}
/** 지구 어디로든 날아갈 수 있는 자유비행이 쓴다. */
export const openAll = () => Promise.all(REGIONS.map(r => openRegion(r.id))).then(() => {})
