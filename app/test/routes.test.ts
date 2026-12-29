import { describe, expect, test } from 'vitest'
import { AIRCRAFT } from '../src/aircraft/specs'
import type { V3 } from '../src/domain/types'
import { fixedWeather } from '../src/weather/weather'
import { portOf, type Port, type RunwayEnd } from '../src/world/airport/port'
import { ecef } from '../src/world/GeoFrame'
import { REGIONS } from '../src/world/regions'
import { endOf, planRoute } from '../src/world/routePlan'
import { NOON_KST } from './route.helpers'

const calm = fixedWeather('clear', 7, NOON_KST)
const facing = (end: RunwayEnd) => ({ ...calm, windEnuMps: [-3 * end.dir[0], -3 * end.dir[1], 0] as V3 })
/** 바람이 고를 수 있는 활주로 방향 */
const usable = (port: Port, use: 'departure' | 'arrival') => port.ends.filter(e => endOf(port, use, facing(e).windEnuMps) === e)

const pairs = REGIONS.flatMap(r => r.airports.flatMap(a => r.airports.filter(b => b !== a).map(b => [portOf(a.id)!, portOf(b.id)!] as const)))

describe('비행 계획', () => {
  test('민간 6개 노선과 구호 3곳을 양방향으로 잇는다', () => expect(pairs).toHaveLength(18))

  test.each(pairs.flatMap(([from, to]) => usable(from, 'departure').flatMap(d => usable(to, 'arrival').map(a => [`${from.id}/${d.name} → ${to.id}/${a.name}`, from, to, d, a] as const))))('%s의 내리막은 보조가 따라갈 수 있는 경사다', (_, from, to, d, a) => {
    for (const spec of [AIRCRAFT.hani12, AIRCRAFT.maru40]) {
      const { waypoints } = planRoute({ fromId: from.id, toId: to.id, weather: { from: facing(d), to: facing(a) } }, spec)
      const at = waypoints.map(w => ecef(w.at[0], w.at[1], 0))
      for (let i = 1; i < waypoints.length; i++) {
        const metres = Math.hypot(...at[i].map((v, k) => v - at[i - 1][k])), drop = waypoints[i - 1].altitudeM - waypoints[i].altitudeM
        expect(drop / metres, `${waypoints[i - 1].name} → ${waypoints[i].name}`).toBeLessThan(0.0525)
      }
    }
  })
})
