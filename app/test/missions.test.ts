import { describe, expect, test } from 'vitest'
import { specOf } from '../src/aircraft/specs'
import { goalIdsFor } from '../src/domain/contracts'
import { purchaseBlock } from '../src/domain/fleet'
import { aircraft, balance } from '../src/domain/pilot'
import type { AircraftId, FlightEvent } from '../src/domain/types'
import { createHost } from '../src/sim/host'
import type { SimState } from '../src/sim/state'
import { defaultChoice, freeConfig, voyageOf } from '../src/ui/voyage'
import { fixedWeather } from '../src/weather/weather'
import { flyPax, newCareer } from './helpers'
import { depart, earthTiles, fly, idle, NOON_KST, tiles } from './route.helpers'

const calm = fixedWeather('clear', 7, NOON_KST), weather = { from: calm, to: calm }
const last = (events: readonly FlightEvent[]) => events.at(-1)!

describe.each(balance.jobs)('$name', ({ id: kind, spec, world, fee, xp, rep }) => {
  test('사서 배정하고, 한 번 실패한 뒤 다시 받아 정산하고, 자유비행을 다녀온다', async () => {
    const { career, id } = await newCareer(), craft = spec as AircraftId, req = () => crypto.randomUUID()
    const load = async () => (await career.load())!
    while ((await load()).pilot.credits < balance.hangarCR + aircraft(craft).price || (await load()).pilot.xp < 440) await flyPax(career, id, 2)
    await career.buyHangar(id, req(), (await load()).pilot.revision, 'gimpo')
    expect(purchaseBlock(await load(), craft)).toBeNull()
    await career.buyAirframe(id, req(), (await load()).pilot.revision, craft)
    const before = await load(), airframeId = before.airframes[0].id, offer = world === 'aurora' ? `${kind}:aurora>aurora` : `${kind}:gimpo>jeju`

    /** 받은 의뢰를 끝까지 난다. drain이면 뜬 뒤에 연료가 바닥난다. */
    async function attempt(drain: boolean) {
      await career.accept(id, req(), offer, { kind: 'owned', airframeId })
      const { save, session } = await career.depart(id)
      const { config } = voyageOf(save, 'route', defaultChoice(save), world === 'aurora' ? null : weather, NOON_KST)
      const ground = world === 'aurora' ? null : tiles()
      let host = createHost(config, null, null, ground), seq = 0, answered = -1
      const events: FlightEvent[] = world === 'aurora' ? [] : (await depart(host)).events
      // 훈련에서는 구역에 들 때마다 한 번 응답한다.
      const respond = (s: SimState) => {
        if (!s.training?.inside || answered === s.goalIndex) return
        answered = s.goalIndex
        host.push({ sessionId: 'route', seq: ++seq, tick: s.tick, pitch: 0, roll: 0, yaw: 0, throttle01: s.throttle01, brake01: 0, flap01: s.flapTarget, gearDown: s.gearDown, trim: s.trim, edges: ['ops:respond'] })
      }
      const up = (s: SimState) => !s.onGround && s.tick - s.lastGroundTick > 600
      events.push(...await fly(host, 2 * 3600 * 60, s => drain && up(s), respond))
      if (drain) {
        host = createHost(config, { ...host.state, fuelKg: 0.01 }, null, ground)
        events.push(...await fly(host, 600))
      }
      return { host, session, events, goals: events.filter(e => e.type === 'goal').map(e => e.goalId) }
    }

    const lost = await attempt(true), failed = last(lost.events) as Extract<FlightEvent, { type: 'failed' }>
    expect(failed).toMatchObject({ type: 'failed', reason: '연료를 모두 썼습니다.' })
    await career.fail(id, lost.session.id, failed)
    const after = await load()
    expect({ ...after, pilot: { ...after.pilot, revision: 0 } }).toEqual({ ...before, pilot: { ...before.pilot, revision: 0 } })

    const won = await attempt(false), arrived = last(won.events) as Extract<FlightEvent, { type: 'arrived' }>
    expect(arrived).toMatchObject({ type: 'arrived', airportId: world === 'aurora' ? 'aurora' : 'jeju', quality: true })
    expect(won.goals).toEqual(goalIdsFor(kind as never))
    await career.arrive(id, won.session.id, arrived, won.goals, won.host.state.fuelKg)
    const { save, receipt } = await career.settle(id, (await load()).contract!.id, 'leg-1')
    expect(receipt).toMatchObject({ baseCR: fee, qualityCR: balance.qualityCR, ownedCR: balance.ownedCR })
    expect(save.pilot).toMatchObject({ credits: before.pilot.credits + fee + balance.qualityCR + balance.ownedCR, xp: before.pilot.xp + xp, reputation: before.pilot.reputation + rep, airportId: world === 'aurora' ? 'gimpo' : 'jeju' })

    const kept = await load(), plane = kept.airframes[0], free = await career.startFree(id, airframeId)
    const host = createHost(freeConfig(free.session.id, craft, { from: { airportId: plane.airportId }, weather: 'clear', time: '11:00', assist: 'auto', fuelKg: specOf(craft).fuelCapacityKg }, weather, NOON_KST), null, null, earthTiles())
    await fly(host, 90 * 60)
    expect(host.state.onGround).toBe(false)
    await career.endFree(id, free.session.id)
    expect(await load()).toEqual(kept)
    await idle()
  }, 120_000)
})
