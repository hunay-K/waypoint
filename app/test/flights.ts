import { describe, expect, test } from 'vitest'
import { specOf } from '../src/aircraft/specs'
import { accept, arrive, depart as takeSession, settle } from '../src/domain/contracts'
import { newSave } from '../src/domain/pilot'
import type { FlightEvent, V3 } from '../src/domain/types'
import { createHost, worldOf } from '../src/sim/host'
import { defaultChoice, fuelNeedKg, startFuelKg, voyageOf } from '../src/ui/voyage'
import { fixedWeather } from '../src/weather/weather'
import { portOf, type Port, type RunwayEnd } from '../src/world/airport/port'
import { REGIONS } from '../src/world/regions'
import { endOf, planRoute } from '../src/world/routePlan'
import { depart, fly, NOON_KST, tiles } from './route.helpers'

const calm = fixedWeather('clear', 7, NOON_KST)
export const facing = (end: RunwayEnd) => ({ ...calm, windEnuMps: [-3 * end.dir[0], -3 * end.dir[1], 0] as V3 })
/** 바람이 고를 수 있는 활주로 방향 */
export const usable = (port: Port, use: 'departure' | 'arrival') => port.ends.filter(e => endOf(port, use, facing(e).windEnuMps) === e)

/**
 * 한 구역의 두 공항을 양방향으로 나는 전체 비행. 의뢰를 수락해 가장 적게 허용하는 연료로 떠나고, 도착한 결과로 정산까지 한다.
 * 여객편과 화물편이 서로 다른 활주로 방향을 써서 열린 방향을 모두 지난다.
 */
export function flyRegion(regionId: string) {
  const [a, b] = REGIONS.find(r => r.id === regionId)!.airports.map(p => p.id)
  const cases = [[a, b], [b, a]].flatMap(([from, to]) => (['pax', 'freight!'] as const).map(offer => {
    const pick = offer === 'pax' ? -1 : 0, other = -1 - pick
    return { offer, from, to, dep: usable(portOf(from)!, 'departure').at(pick)!, arr: usable(portOf(to)!, 'arrival').at(other)! }
  }))
  describe.each(cases)('$offer $from/$dep.name → $to/$arr.name', ({ offer, from, to, dep, arr }) => {
    test('가장 적게 허용하는 연료로 떠나 지형을 피해 우수 운항으로 도착하고 정산한다', async () => {
      const fresh = newSave('p', 0), ready = { ...fresh, pilot: { ...fresh.pilot, airportId: from, xp: 999, reputation: 99 } }
      const flying = takeSession(accept(ready, 'c', `${offer}:${from}>${to}`, { kind: 'rental' }), 'route')
      const craft = flying.contract!.aircraft, spec = specOf(craft), choice = defaultChoice(flying), weather = { from: facing(dep), to: facing(arr) }
      const kg = offer === 'pax' ? 850 : (choice.cargoKg = 4000), needKg = Math.max(startFuelKg(flying), fuelNeedKg({ from, to }, craft, kg))
      const { config } = voyageOf(flying, 'route', { ...choice, fuelKg: needKg }, weather, NOON_KST)
      const ground = tiles(undefined, regionId), host = createHost(config, null, null, ground), world = worldOf(config, ground), plan = planRoute(config.route!, spec)
      expect(config.route).toMatchObject({ fuelKg: needKg, payloadKg: kg })
      expect([world.env(host.state).chart.now!.name, plan.arrival.name]).toEqual([`활주로 ${dep.name}`, arr.name])

      const { events } = await depart(host)
      let lowest = Infinity, onFinal = Infinity
      events.push(...await fly(host, 4 * 3600 * 60, () => false, s => {
        if (s.ops!.stage !== 'airborne' || s.groundM === null) return
        // 두 공항 둘레를 뺀 나머지의 지형 여유. 최종 접근로는 활강로가 정해져 있어 따로 본다.
        const env = world.env(s), out = env.runway(s.posM, 'departure'), final = env.runway(s.posM, 'arrival')
        if (Math.min(Math.hypot(out.along - out.lengthM, out.right), Math.hypot(final.along, final.right)) < 4000) return
        const h = env.at(s.posM).altitudeM - s.groundM
        if (Math.abs(final.right) < 400 && final.along < 0 && final.along > -20_000) onFinal = Math.min(onFinal, h)
        else lowest = Math.min(lowest, h)
      }))
      const goals = events.filter(e => e.type === 'goal').map(e => e.goalId), end = events.at(-1)! as Extract<FlightEvent, { type: 'arrived' }>
      expect(events.filter(e => e.type === 'failed')).toEqual([])
      expect(end).toMatchObject({ type: 'arrived', airportId: to, quality: true })
      expect(lowest).toBeGreaterThan(200)
      expect(onFinal).toBeGreaterThan(100)
      expect(host.state.landings.at(-1)!.peakMps).toBeLessThan(3)
      expect(host.state.fuelKg).toBeGreaterThan(0.03 * needKg)
      const { save, receipt } = settle(arrive(flying, 'route', end, goals, host.state.fuelKg), 'c', 'leg-1', NOON_KST)
      expect(save.pilot.credits - ready.pilot.credits).toBe(receipt.baseCR + receipt.qualityCR)
      expect(receipt.qualityCR).toBeGreaterThan(0)
      expect(save.pilot.airportId).toBe(to)
      console.log(`${offer} ${from}/${dep.name}>${to}/${arr.name}: ${(host.state.tick / 3600).toFixed(0)}분, 연료 ${(needKg - host.state.fuelKg).toFixed(0)}/${needKg}kg, 최저 여유 ${lowest.toFixed(0)}m (최종 접근로 ${onFinal.toFixed(0)}m), 접지 ${host.state.landings.at(-1)!.peakMps.toFixed(1)}m/s`)
    }, 400_000)
  })
}
