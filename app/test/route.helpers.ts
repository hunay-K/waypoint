import { readFile } from 'node:fs/promises'
import type { FlightEvent } from '../src/domain/types'
import { createHost, type FlightConfig } from '../src/sim/host'
import type { AssistMode, SimState } from '../src/sim/state'
import { fixedWeather, type FixedId } from '../src/weather/weather'
import { createEarthGround, createGround } from '../src/world/ground'
import { regionOf } from '../src/world/regions'
import type { RoutePlan } from '../src/world/routeWorld'
import type { RegionIndex } from '../src/world/SurfaceProvider'
import type { AircraftId } from '../src/domain/types'

export const NOON_KST = Date.UTC(2026, 11, 28, 3)
/** 실제 높이 타일을 디스크에서 읽는다. blocked가 참이면 그 타일의 요청은 실패한다. */
const fromDisk = (blocked: (id: string) => boolean) => (index: RegionIndex) => async (id: string) => {
  if (blocked(id)) throw new Error('끊김')
  const b = await readFile(new URL(`../public/world/${index.id}/height/${id}.bin`, import.meta.url))
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
}
export const tiles = (blocked: (id: string) => boolean = () => false, regionId = 'asia-east') => createGround(regionId, fromDisk(blocked))
export const earthTiles = (blocked: (id: string) => boolean = () => false) => createEarthGround(fromDisk(blocked))
export type Ground = ReturnType<typeof tiles>
export const idle = (ms = 1) => new Promise(r => setTimeout(r, ms))

export function routeConfig(fromId: string, weather: FixedId = 'clear', patch: Partial<RoutePlan> = {}, assist: AssistMode = 'auto', aircraft: AircraftId = 'hani12'): FlightConfig {
  const w = fixedWeather(weather, 7, NOON_KST)
  return {
    sessionId: 'route', aircraft, wind: { windEnuMps: [0, 0, 0], gustMps: 0 },
    start: { place: 'runway', assist, payloadKg: 0, fuelKg: 150, seed: 7, startUtcMs: NOON_KST },
    route: { fromId, toId: regionOf(fromId)!.airports.find(a => a.id !== fromId)!.id, goalIds: ['goal-1', 'goal-2'], weather: { from: w, to: w }, traffic: 'off', fuelKg: 450, payloadKg: 850, ...patch },
  }
}

type Host = ReturnType<typeof createHost>
/** 자료를 기다리며 진행한다. until이 참이 되거나 끝나거나 제한 틱을 넘으면 돌려준다. */
export async function fly(host: Host, limitTicks: number, until: (s: SimState) => boolean = () => false, onChunk?: (s: SimState) => void) {
  const events: FlightEvent[] = []
  for (const end = host.state.tick + limitTicks; host.state.tick < end && !host.done && !until(host.state);) {
    host.prepare()
    const before = host.state.tick
    events.push(...host.advance(30).events)
    onChunk?.(host.state)
    if (host.state.tick === before || host.state.tick % 600 < 30) await idle(host.state.tick === before ? 5 : 0)
  }
  return events
}
/** 준비를 모두 마치고 이동을 요청한다. */
export async function depart(host: Host) {
  let seq = host.state.acknowledgedSeq
  const send = (edges: string[]) => { const s = host.state; host.push({ sessionId: 'route', seq: ++seq, tick: s.tick, pitch: 0, roll: 0, yaw: 0, throttle01: s.throttle01, brake01: 0, flap01: s.flapTarget, gearDown: true, trim: s.trim, edges }) }
  await fly(host, 5, s => s.tick > 0)
  send(['ops:board', 'ops:fuel', 'ops:check'])
  const events = await fly(host, 2000, s => s.ops!.stage === 'ready')
  send(['ops:move'])
  return { events, send }
}
