import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { acceptOffer, button, credits, departShort, fly, LEGACY, open, setFastest } from './helpers'

const breakStorage = (page: Page, broken: boolean) => page.evaluate(on => {
  const proto = IDBObjectStore.prototype as IDBObjectStore & { real?: IDBObjectStore['put'] }
  proto.real ??= proto.put
  proto.put = on ? () => { throw new DOMException('quota', 'QuotaExceededError') } : proto.real
}, broken)

test('도착을 저장하지 못하면 결과를 지키고 재시도 후 한 번만 정산한다', async ({ page, browser }) => {
  await open(page)
  await acceptOffer(page, /여객 운송 편도/)
  await departShort(page)
  await setFastest(page)
  await page.clock.runFor(8000)
  await breakStorage(page, true)
  const failed = page.getByRole('heading', { name: '저장하지 못했습니다' })
  await expect(async () => { await page.clock.runFor(2000); await expect(failed).toBeVisible({ timeout: 100 }) }).toPass({ intervals: [0] })
  // 비행 중 저장 실패는 멈춘 뒤 계속할 수 있다. 도착 기록 실패가 될 때까지 진행한다.
  while (await button(page, '저장하지 않고 계속').isVisible()) {
    await button(page, '저장하지 않고 계속').click()
    await expect(async () => { await page.clock.runFor(2000); await expect(failed).toBeVisible({ timeout: 100 }) }).toPass({ intervals: [0] })
  }
  await expect(page.getByText('비행은 끝났지만')).toBeVisible()
  await button(page, '다시 저장').click()
  await expect(failed).toBeVisible()
  const saving = page.waitForEvent('download')
  await button(page, '복구 파일 내보내기').click()
  const recovery = await (await saving).path()

  await breakStorage(page, false)
  await button(page, '다시 저장').click()
  await button(page, '운임 받기').click()
  await expect(credits(page)).toHaveText('6,000 CR')

  const other = await (await browser.newContext()).newPage()
  await other.goto('/')
  await button(other, '저장 관리').click()
  await other.getByLabel('파일 가져오기').setInputFiles({ name: 'r.json', mimeType: 'application/json', buffer: readFileSync(recovery) })
  await button(other, '운임 받기').click()
  await expect(credits(other)).toHaveText('6,000 CR')
})

test('비행 중에 내보낸 기록을 가져오면 출발 조건을 다시 고른다', async ({ page }) => {
  await open(page)
  await acceptOffer(page, /여객 운송 편도/)
  await departShort(page)
  await expect(page.locator('[data-hud=rate]')).toHaveText('1배속')
  await page.keyboard.press('KeyP')
  await button(page, '저장 후 나가기').click()
  await expect(button(page, '이어서 비행')).toBeVisible()
  await button(page, '저장 관리').click()
  const saving = page.waitForEvent('download')
  await button(page, '파일로 내보내기').click()
  await page.getByLabel('파일 가져오기').setInputFiles({ name: 's.json', mimeType: 'application/json', buffer: readFileSync(await (await saving).path()) })
  await expect(button(page, '실지형으로 출발')).toBeVisible()
  await expect(button(page, '이어서 비행')).toHaveCount(0)
})

test('저장 실패 창은 Esc로 사라지지 않고, 복구 파일을 못 만들면 알린다', async ({ page }) => {
  await open(page)
  await acceptOffer(page, /여객 운송 편도/)
  await departShort(page)
  await expect(page.locator('[data-hud=rate]')).toHaveText('1배속')
  await breakStorage(page, true)
  await page.keyboard.press('KeyP')
  const failed = page.getByRole('heading', { name: '저장하지 못했습니다' })
  await expect(failed).toBeVisible()
  for (let i = 0; i < 3; i++) await page.keyboard.press('Escape')
  await expect(failed).toBeVisible()
  await page.evaluate(() => { IDBDatabase.prototype.transaction = () => { throw new DOMException('closed', 'InvalidStateError') } })
  await button(page, '복구 파일 내보내기').click()
  await expect(page.getByText('복구 파일을 만들지 못했습니다')).toBeVisible()
})

test('거래 후 다시 읽기만 실패하면 저장 실패로 알리지 않는다', async ({ page }) => {
  await page.goto('/')
  await expect(button(page, '의뢰 수락')).toBeVisible()
  await page.evaluate(() => {
    const real = IDBDatabase.prototype.transaction
    IDBDatabase.prototype.transaction = function (this: IDBDatabase, ...args: Parameters<typeof real>) {
      if (args[1] === 'readonly') throw new DOMException('read', 'UnknownError')
      return real.apply(this, args)
    }
  })
  await button(page, '의뢰 수락').click()
  await expect(page.getByRole('alert')).toContainText('저장했지만')
  await page.reload()
  await expect(button(page, '실지형으로 출발')).toBeVisible()
})

test('파일 선택을 취소해도 저장 관리 창은 남고, 닫으면 연 버튼으로 초점이 돌아온다', async ({ page }) => {
  await page.goto('/')
  await button(page, '저장 관리').click()
  await page.getByLabel('파일 가져오기').evaluate(el => el.dispatchEvent(new Event('cancel', { bubbles: true })))
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(button(page, '저장 관리')).toBeFocused()
})

test('비행 중 새로 고침해도 저장 지점에서 이어 비행한다', async ({ page }) => {
  await open(page)
  await acceptOffer(page, /여객 운송 편도/)
  await departShort(page)
  await setFastest(page)
  const goal = page.locator('[data-hud=goal]')
  await expect(async () => { await page.clock.runFor(1000); await expect(goal).toContainText('목표 2/2', { timeout: 50 }) }).toPass({ intervals: [0] })
  await page.evaluate(() => dispatchEvent(new Event('blur')))
  await expect(page.getByRole('heading', { name: '비행을 멈췄습니다' })).toBeVisible()
  await page.reload()
  await button(page, '이어서 비행').click()
  await expect(goal).toContainText('목표 2/2')
  await fly(page)
  await button(page, '운임 받기').click()
  await expect(credits(page)).toHaveText('6,000 CR')
})

test('시제품 기록을 이관해도 원본은 한 글자도 바뀌지 않는다', async ({ page }) => {
  const original = readFileSync(LEGACY, 'utf8')
  await page.goto('/v1-export.html')
  await page.evaluate(text => localStorage.setItem('waypoint.pilot.v1', text), original)
  await page.reload()
  const saving = page.waitForEvent('download')
  await button(page, 'waypoint-v1.json 저장').click()
  expect(readFileSync(await (await saving).path(), 'utf8')).toBe(original)

  await page.goto('/')
  await expect(page.getByText('레벨 3, 220 XP, 평판 20, 잔액 1,000 CR, 기체 1대')).toBeVisible()
  await button(page, '기록 이어받기').click()
  await expect(credits(page)).toHaveText('1,000 CR')
  await expect(page.getByRole('alert')).toContainText('연료를 초기 상태로')
  await button(page, '비행 일지').click()
  await expect(page.locator('tbody tr')).toHaveCount(4)
  await expect(page.locator('tbody')).toContainText('시제품 기록')
  expect(await page.evaluate(() => localStorage.getItem('waypoint.pilot.v1'))).toBe(original)
})

test('손상된 파일은 이유를 알리고 현재 기록을 유지한다', async ({ page }) => {
  await page.goto('/')
  await button(page, '저장 관리').click()
  await page.getByLabel('파일 가져오기').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"version":1,"credits":-1}') })
  await expect(page.getByRole('alert')).toContainText('저장 파일을 읽을 수 없습니다')
  await expect(credits(page)).toHaveText('3,000 CR')
})

for (const [width, height, label] of [[1920, 1080, '1920×1080'], [1366, 768, '1366×768'], [1093, 614, '1366×768 배율 125%']] as const) {
  test(`${label}에서 주요 버튼과 계기가 화면 안에 있다`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto('/')
    const inside = async (selector: string) => {
      for (const el of await page.locator(selector).all()) {
        const box = await el.boundingBox()
        if (!box) continue
        expect(box.x, selector).toBeGreaterThanOrEqual(0)
        expect(box.y, selector).toBeGreaterThanOrEqual(0)
        expect(box.x + box.width, selector).toBeLessThanOrEqual(width)
        expect(box.y + box.height, selector).toBeLessThanOrEqual(height)
      }
    }
    await expect(button(page, '의뢰 수락')).toBeVisible()
    await inside('header, footer')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await button(page, '의뢰 수락').click()
    await button(page, '단축 운항').click()
    await button(page, '직접 조종으로 출발').click()
    await expect(page.locator('[data-hud=prompt]')).toContainText('W 키로 출력')
    await inside('.hud > *')
    const boxes = (await Promise.all((await page.locator('.hud > *').all()).map(el => el.boundingBox()))).filter(b => b !== null)
    for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) {
      expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height, 'HUD 겹침').toBe(false)
    }
  })
}
