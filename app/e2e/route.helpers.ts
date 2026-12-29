import { readFileSync } from 'node:fs'
import { expect, type Page } from '@playwright/test'
import { createHost, worldOf, type FlightConfig } from '../src/sim/host'
import type { Environment, SimState } from '../src/sim/state'
import type { RouteSnapshot } from '../src/ui/voyage'
import type { FixedId } from '../src/weather/weather'
import { depart, fly, routeConfig, tiles } from '../test/route.helpers'
import { AURORA_WIND } from '../src/world/aurora'
import { addPack } from '../src/world/packs'
import { REGIONS } from '../src/world/regions'
import { button, moveTo } from './helpers'

// Playwright는 Vite처럼 구역 자료를 나눠 받지 못하므로 시험에서 계산할 김포와 제주의 자료를 직접 연다.
const json = (name: string) => JSON.parse(readFileSync(new URL(`../src/world/${name}.json`, import.meta.url), 'utf8')) as unknown
addPack('asia-east', json('asia-east'), json('asia-east-imagery'), REGIONS[0].airports.map(a => json(`airport/${a.id}`)))

export const read = (page: Page, name: string) => page.locator(`[data-read=${name}]`)
export const numberIn = async (page: Page, name: string) => parseFloat((await read(page, name).textContent())!)

/** 게시판에서 첫 여객 의뢰를 받아 실지형으로 출발하고 3D 화면이 준비될 때까지 기다린다. */
export async function departReal(page: Page, from: '김포' | '제주' = '김포') {
  await page.goto('/')
  if (from === '제주') await moveTo(page, '제주')
  await page.getByRole('radio', { name: /대여기/ }).check()
  await button(page, '의뢰 수락').click()
  await button(page, '실지형으로 출발').click()
  await ready(page)
}
export const ready = (page: Page) => expect(page.locator('.sim')).toHaveAttribute('data-scene', 'ready', { timeout: 40_000 })

/** 비행 화면의 창과 버튼이 화면 안에 있고 서로 겹치지 않는지 평면 계기를 닫고 연 상태에서 본다. */
export async function expectClearLayout(page: Page) {
  const { width, height } = page.viewportSize()!
  for (const flat of [false, true]) {
    if (await page.locator('.sim').getAttribute('data-panel') !== String(flat)) await page.keyboard.press('KeyI')
    await expect(page.locator('.sim')).toHaveAttribute('data-panel', String(flat))
    const parts = (await Promise.all((await page.locator('.sim-top, .sim-tools, .sim-credit, .sim-perf, .ops, .flat, .readings:not(.hidden)').all()).map(async el => ({ name: await el.getAttribute('class'), box: await el.boundingBox() })))).filter(p => p.box)
    expect(parts.length).toBeGreaterThan(2)
    for (const [i, { name, box: a }] of parts.entries()) {
      expect(a!.x >= 0 && a!.y >= 0 && a!.x + a!.width <= width && a!.y + a!.height <= height, `${name} 화면 안`).toBe(true)
      for (const { name: other, box: b } of parts.slice(i + 1)) expect(a!.x < b!.x + b!.width && b!.x < a!.x + a!.width && a!.y < b!.y + b!.height && b!.y < a!.y + a!.height, `${name}과 ${other} 겹침`).toBe(false)
    }
  }
}

type Until = (s: SimState, env: Environment) => boolean
/** 주기장에서 떠나 until이 참이 될 때까지 화면과 같은 규칙과 자료로 비행한 상태 */
export async function flown(from: 'gimpo' | 'jeju', weather: FixedId, until: Until) {
  const config = routeConfig(from, weather), host = createHost(config, null, null, tiles()), world = worldOf(config)
  await depart(host)
  await fly(host, 100 * 3600, s => until(s, world.env(s)))
  expect(host.done).toBe(false)
  return { config, state: host.state }
}
/** 활주로 끝에서 aheadM미터 앞까지 내려온 시점 */
export const onFinal = (aheadM: number): Until => (s, env) => {
  const { along, right } = env.runway(s.posM, 'arrival')
  return s.ops!.flown && along > -aheadM && along < 0 && Math.abs(right) < 60
}
export const approach = (from: 'gimpo' | 'jeju', weather: FixedId, aheadM: number) => flown(from, weather, onFinal(aheadM))

/** 입문 보조로 나는 모의 폭격 훈련의 한 시점. marks번까지는 구역에 들 때마다 응답한다. */
export async function lightMission(marks: number, until: (s: SimState) => boolean) {
  const config: FlightConfig = {
    sessionId: 'light', aircraft: 'atlasB', wind: AURORA_WIND, training: { kind: 'light', goalIds: ['goal-1', 'goal-2', 'goal-3'] },
    start: { place: 'runway', assist: 'auto', payloadKg: 0, fuelKg: 2000, seed: 3, startUtcMs: 0 },
  }
  const host = createHost(config)
  let seq = 0
  await fly(host, 3600 * 60, until, s => {
    if (s.training!.inside && s.goalIndex < marks) host.push({ sessionId: 'light', seq: ++seq, tick: s.tick, pitch: 0, roll: 0, yaw: 0, throttle01: s.throttle01, brake01: 0, flap01: s.flapTarget, gearDown: s.gearDown, trim: s.trim, edges: ['ops:respond'] })
  })
  expect(host.done).toBe(false)
  return { config, state: host.state }
}

/** 비행을 저장하고 나간 뒤, 저장된 지점을 주어진 상태로 바꾼다. */
export async function park(page: Page, { config, state }: { config: FlightConfig; state: SimState }) {
  await button(page, '정지 (P)').click()
  await button(page, '저장 후 나가기').click()
  await expect(button(page, '이어서 비행')).toBeVisible()
  await page.evaluate(async snap => {
    const db = await new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open('waypoint', 1); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
    await new Promise<void>((ok, no) => {
      const tx = db.transaction('snapshots', 'readwrite'), store = tx.objectStore('snapshots'), all = store.getAll()
      all.onsuccess = () => store.put({ ...all.result.find((x: { kind: string }) => x.kind === 'flight'), tick: snap.state.tick, state: snap })
      tx.oncomplete = () => ok()
      tx.onerror = () => no(tx.error)
    })
    db.close()
  }, { kind: 'route', config, state, online: false } satisfies RouteSnapshot)
}
export async function resumeAt(page: Page, at: { config: FlightConfig; state: SimState }) {
  await park(page, at)
  await carryOn(page)
}
export async function carryOn(page: Page) {
  await button(page, '이어서 비행').click()
  await expect(page.getByText('저장한 지점에서 이어집니다')).toBeVisible()
  await button(page, '계속 비행').click()
}
