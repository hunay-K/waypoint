import { expect, test, type Page } from '@playwright/test'
import { button, credits, inherit, PILOTS } from './helpers'
import { approach, carryOn, departReal, expectClearLayout, numberIn, read, ready, resumeAt } from './route.helpers'

const TILES = '**/world/asia-east/height/**', IMAGES = '**/world/asia-east/image/**'
const said = (page: Page) => page.locator('.ops-last')

test('실지형으로 출발해 지상 서비스를 받고 이동하며, 새로 고침한 뒤 같은 자리에서 이어진다', async ({ page }) => {
  const outside: string[] = [], errors: string[] = []
  page.on('request', r => { if (/^https?:/.test(r.url()) && new URL(r.url()).hostname !== '127.0.0.1') outside.push(r.url()) })
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  await departReal(page)
  await expect(read(page, 'altitude')).toHaveText('14 m')
  await button(page, '모두 시작').click()
  await expect(page.getByRole('progressbar', { name: '급유 진행' })).toBeVisible()
  await page.keyboard.press('KeyT')
  await expect(page.locator('.sim-top')).toContainText('지상에서는 1배속')
  await expect(said(page)).toContainText('이동을 요청할까요?', { timeout: 40_000 })
  await page.keyboard.press('KeyE')
  await expect(said(page)).toContainText('안내선을 표시할까요?')
  await page.keyboard.press('KeyE')
  await expect(said(page)).toContainText('안내선을 표시했습니다')
  await expect.poll(() => numberIn(page, 'groundspeed'), { timeout: 20_000 }).toBeGreaterThan(5)

  await page.locator('.sim-credit').click()
  const sources = page.getByRole('dialog')
  await expect(sources.getByRole('heading', { level: 3 })).toHaveCount(8)
  await expect(sources).toContainText('실제 항법에 사용할 수 없습니다')
  await button(page, '닫기').click()
  await expect(page.getByRole('heading', { name: '비행을 멈췄습니다' })).toBeVisible()
  const before = await Promise.all(['time', 'next', 'heading'].map(n => read(page, n).textContent()))

  await page.reload()
  await button(page, '이어서 비행').click()
  await ready(page)
  expect(await Promise.all(['time', 'next', 'heading'].map(n => read(page, n).textContent()))).toEqual(before)
  await button(page, '계속 비행').click()
  await expect.poll(() => numberIn(page, 'groundspeed'), { timeout: 20_000 }).toBeGreaterThan(5)
  expect(outside).toEqual([])
  expect(errors).toEqual([])
})

for (const who of PILOTS) for (const [from, name, to, weather] of [['gimpo', '김포', '제주', 'clear'], ['jeju', '제주', '김포', 'rain']] as const) {
  test(`Q05 ${name}에서 ${to}로 착륙 직전 지면 자료가 끊기면 멈추고, 복구하면 한 번 도착해 정산한다 (${who})`, async ({ page }) => {
    const moved = who === '이관한 조종사', balance = moved ? '4,000 CR' : '6,000 CR'
    if (moved) await inherit(page)
    // 한 방향은 위성 영상을 한 장도 받지 못한다. 화면 자료의 오류만으로는 비행을 막지 않는다.
    if (from === 'jeju') await page.route(IMAGES, r => r.abort())
    const [state] = await Promise.all([approach(from, weather, 900), departReal(page, name)])
    await page.route(TILES, r => r.abort())
    await resumeAt(page, state)
    const wait = page.locator('.sim-wait')
    await expect(wait).toContainText('기체와 의뢰 시계를 멈췄습니다', { timeout: 40_000 })
    await expect(wait).toContainText('자료를 받지 못해 다시 요청하고 있습니다', { timeout: 20_000 })
    const values = () => Promise.all(['time', 'height', 'airspeed', 'heading'].map(n => read(page, n).textContent()))
    const held = await values()
    expect(await numberIn(page, 'height')).toBeGreaterThan(0)
    await page.waitForTimeout(4000)
    expect(await values()).toEqual(held)

    // 기다리는 동안 저장하고 나갔다가 다시 접속해도 같은 자리에서 기다린다.
    await button(page, '저장 후 나가기').click()
    await page.reload()
    await carryOn(page)
    await expect(wait).toBeVisible({ timeout: 20_000 })
    expect(await values()).toEqual(held)

    await page.unroute(TILES) // 자동 재시도가 먼저 복구하면 버튼이 사라진다.
    await button(page, '다시 시도').click({ timeout: 3000 }).catch(() => {})
    await expect(wait).toBeHidden()
    await expect(said(page)).toContainText(`${to}에 착륙했습니다`, { timeout: 40_000 })
    await button(page, '주기장 이동').click({ timeout: 40_000 })
    await button(page, '운임 받기').click({ timeout: 30_000 })
    await expect(credits(page)).toHaveText(balance)
    await page.reload()
    await expect(credits(page)).toHaveText(balance)
    await expect(page.locator('header')).toContainText(`현재 공항 ${to}`)
    await button(page, '비행 일지').click()
    await expect(page.locator('tbody tr')).toHaveCount(moved ? 5 : 1)
  })
}

test('온라인 날씨를 받지 못하면 출발하지 않고 고정 날씨를 권하며, 받으면 그 날씨로 출발한다', async ({ page }) => {
  await page.route('https://api.open-meteo.com/**', r => r.abort())
  await page.goto('/')
  await button(page, '의뢰 수락').click()
  await page.getByLabel('날씨').selectOption({ label: '온라인 (현재 날씨)' })
  await button(page, '실지형으로 출발').click()
  await expect(page.getByRole('alert')).toContainText('고정 날씨를 고르세요')
  await expect(button(page, '실지형으로 출발')).toBeEnabled()

  await page.unroute('https://api.open-meteo.com/**')
  let asked = '', wind = 15
  await page.route('https://api.open-meteo.com/**', r => {
    asked = r.request().url()
    const now = {
      current: { time: new Date().toISOString().slice(0, 16), wind_speed_10m: wind, wind_direction_10m: 320, wind_gusts_10m: wind + 3, visibility: 9000, cloud_cover: 90, cloud_cover_low: 80, rain: 1, showers: 0, snowfall: 0 },
      current_units: { time: 'iso8601', wind_speed_10m: 'm/s', wind_gusts_10m: 'm/s', visibility: 'm', cloud_cover: '%' },
    }
    return r.fulfill({ json: [now, now] })
  })
  // 보조가 내릴 수 없는 바람이면 출발 기록을 남기지 않는다.
  await button(page, '실지형으로 출발').click()
  await expect(page.getByRole('alert')).toContainText('한계 12 m/s를 넘습니다')
  await expect(page.getByRole('button', { name: '이어서 비행' })).toHaveCount(0)
  wind = 6
  await button(page, '실지형으로 출발').click()
  await expect(page.locator('.ops-now')).toContainText('바람 6 m/s, 가시거리 9 km, 비')
  expect(asked).not.toMatch(/key|mail|pilot/i)
})

test('다른 탭이 이어받으면 먼저 비행하던 탭을 잠그고, 저장 실패는 지점을 지킨 채 다시 시도한다', async ({ context, page: a }) => {
  await departReal(a)
  await a.evaluate(() => {
    const proto = IDBObjectStore.prototype as IDBObjectStore & { real?: IDBObjectStore['put'] }
    proto.real = proto.put
    proto.put = () => { throw new DOMException('quota', 'QuotaExceededError') }
  })
  await a.keyboard.press('KeyP')
  await expect(a.getByRole('heading', { name: '저장하지 못했습니다' })).toBeVisible()
  await a.evaluate(() => { const proto = IDBObjectStore.prototype as IDBObjectStore & { real?: IDBObjectStore['put'] }; proto.put = proto.real! })
  await button(a, '다시 저장').click()
  await expect(a.getByRole('heading', { name: '비행을 멈췄습니다' })).toBeVisible()

  const b = await context.newPage()
  await b.goto('/')
  await button(b, '이어서 비행').click()
  await expect(a.getByRole('heading', { name: '다른 창에서 조종하고 있습니다' })).toBeVisible()
  await expect(b.getByText('저장한 지점에서 이어집니다')).toBeVisible()
  await button(b, '운항 중단').click()
  await b.getByRole('dialog').getByRole('button', { name: '운항 중단' }).click()
  await expect(b.getByRole('heading', { name: '운항 의뢰' })).toBeVisible()
  await expect(credits(b)).toHaveText('3,000 CR')
})

for (const [width, height] of [[1920, 1080], [1366, 768], [1093, 614], [900, 560]] as const) {
  test(`${width}×${height}에서 실지형 비행의 창과 버튼이 화면 안에 있고 겹치지 않는다`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await departReal(page)
    await expectClearLayout(page)
  })
}
