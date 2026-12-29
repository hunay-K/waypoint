import { geodetic } from '../world/GeoFrame'
import type { SimFrame } from '../sim/frame'
import { packAt } from '../world/packs'

const degrees = (v: number, [plus, minus]: string) => `${v >= 0 ? plus : minus} ${Math.abs(v).toFixed(2)}°`
export interface FreeView { place: string; clock: string; area: string | null; polar: boolean }

/** 자유비행 중 지금 있는 곳. 상세 자료가 없는 곳과 극지를 알린다. */
export function freeView(f: SimFrame): FreeView | null {
  if (f.position.world !== 'earth') return null
  const { lonDeg, latDeg } = geodetic(f.position.ecefM), pack = packAt(lonDeg, latDeg)
  return {
    place: `${degrees(latDeg, '북남')}, ${degrees(lonDeg, '동서')}`, clock: `${new Date(f.simUtcMs).toISOString().slice(11, 16)} UTC`,
    area: pack ? null : '미검수 지역입니다. 낮은 해상도의 지형이라 높이가 실제와 다를 수 있습니다.', polar: !!f.axisM,
  }
}
export const FreePanel = ({ view }: { view: FreeView }) => (
  <section className="ops free" aria-label="현재 위치">
    <p className="ops-now"><b>{view.place}</b><small>{view.clock}</small></p>
    {view.area && <p className="ops-last" role="status">{view.area}</p>}
    {view.polar && <small>극점 둘레입니다. 방위가 북쪽이 아니라 들어올 때의 방향을 기준으로 표시됩니다.</small>}
  </section>
)
