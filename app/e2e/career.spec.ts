import { expect, test, type Page } from '@playwright/test'
import { acceptOffer, button, credits, departShort, establish, fly, inherit, moveTo, open, PILOTS, setFastest, tabTo } from './helpers'

for (const who of PILOTS) test(`Q01 키보드만으로 여객 4회, 격납고와 하늬 12 구매, 자유비행까지 이어진다 (${who})`, async ({ page }) => {
  await page.clock.install()
  if (who === '이관한 조종사') await inherit(page, JSON.stringify({ version: 1, credits: 3000, xp: 0, rep: 0, base: null, owned: [], serial: 0, log: [] }))
  else await page.goto('/')
  await expect(credits(page)).toHaveText('3,000 CR')
  for (const balance of ['6,000 CR', '9,000 CR', '12,000 CR', '15,000 CR']) {
    await tabTo(page, '의뢰 수락')
    await page.keyboard.press('Enter')
    await expect(button(page, '단축 운항')).toBeVisible()
    await tabTo(page, '단축 운항')
    await page.keyboard.press('Enter')
    await expect(button(page, '보조 조종으로 출발')).toBeFocused()
    await page.keyboard.press('Enter')
    await fly(page)
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { name: '3,000 CR을 받았습니다' })).toBeVisible()
    await expect(credits(page)).toHaveText(balance)
    await expect(button(page, '다음 의뢰')).toBeFocused()
    await page.keyboard.press('Enter')
  }
  await expect(page.locator('header')).toContainText('220 XP')
  await expect(page.locator('header')).toContainText('평판 20')

  await tabTo(page, '격납고')
  await page.keyboard.press('Enter')
  for (const [buy, balance] of [['격납고 구매', '9,000 CR'], ['기체 구매', '1,000 CR']]) {
    await tabTo(page, buy)
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog').getByRole('button', { name: '취소' })).toBeFocused()
    await page.keyboard.press('Tab')
    await page.keyboard.press('Enter')
    await expect(credits(page)).toHaveText(balance)
  }

  await tabTo(page, '자유비행')
  await page.keyboard.press('Enter')
  await tabTo(page, '비행 시작')
  await page.keyboard.press('Enter')
  await expect.poll(async () => { await page.clock.runFor(100); return parseFloat((await page.locator('[data-read=airspeed]').textContent())!) }, { timeout: 20_000 }).toBeGreaterThan(20)
  await page.keyboard.press('KeyP')
  await tabTo(page, '격납고로 복귀')
  await page.keyboard.press('Enter')
  await expect(button(page, /^하늬 12/)).toBeFocused()

  await page.reload()
  await expect(credits(page)).toHaveText('1,000 CR')
  await expect(page.locator('header')).toContainText('220 XP')
  await button(page, '비행 일지').click()
  await expect(page.locator('tbody tr')).toHaveCount(4)
  await button(page, '격납고').click()
  await expect(button(page, /^하늬 12/)).toContainText('보유김포')
  await expect(page.locator('.preview img[alt="하늬 12 외형"]')).toHaveJSProperty('naturalWidth', 1440)
})

test('출발 준비 화면은 뜨는 순간 출발 버튼에 초점을 주고, 그 뒤에 초점을 빼앗지 않는다', async ({ page }) => {
  await page.goto('/')
  // 화면이 바뀐 직후, 다른 일이 끼어들기 전의 초점을 적어 둔다.
  await page.evaluate(() => {
    const seen = window as unknown as { focused?: string }
    new MutationObserver(() => { if (seen.focused === undefined && document.querySelector('.preflight')) seen.focused = document.activeElement?.textContent ?? '' }).observe(document.body, { childList: true, subtree: true })
  })
  await button(page, '의뢰 수락').click()
  await expect(button(page, '실지형으로 출발')).toBeFocused()
  expect(await page.evaluate(() => (window as unknown as { focused?: string }).focused)).toBe('실지형으로 출발')
})

for (const who of PILOTS) test(`Q03 대여기는 3,000 CR, 소유기는 3,500 CR을 받고 소유기는 도착지에 남는다 (${who})`, async ({ page }) => {
  await establish(page, who)
  await acceptOffer(page, /여객 운송 편도/, '대여기')
  await departShort(page)
  await fly(page)
  await button(page, '운임 받기').click()
  await expect(credits(page)).toHaveText('4,000 CR')
  await button(page, '다음 의뢰').click()
  // 소유기는 김포에 있으므로 제주에서는 대여기만 고를 수 있다.
  await expect(page.getByRole('radio', { name: /소유기/ })).toBeDisabled()
  await moveTo(page, '김포')
  await acceptOffer(page, /여객 운송 편도/, '소유기')
  await departShort(page)
  await fly(page)
  await button(page, '운임 받기').click()
  await expect(page.getByRole('heading', { name: '3,500 CR을 받았습니다' })).toBeVisible()
  await expect(credits(page)).toHaveText('7,500 CR')
  await button(page, '격납고').first().click()
  await expect(button(page, /^하늬 12/)).toContainText('보유제주')
})

for (const who of PILOTS) test(`Q08 왕복 화물의 둘째 구간을 중단하면 첫 수입만 남는다 (${who})`, async ({ page }) => {
  await establish(page, who)
  await acceptOffer(page, /화물 운송 왕복/)
  await departShort(page)
  await fly(page)
  await button(page, '운임 받기').click()
  await expect(credits(page)).toHaveText('4,600 CR')
  await button(page, '다음 구간 준비').click()
  await expect(page.getByText('2구간 중 2구간')).toBeVisible()
  await departShort(page)
  // 비행이 움직이기 전에 누른 키는 받을 곳이 없다. 정지 버튼은 그보다 조금 먼저 보인다.
  await expect.poll(async () => { await page.clock.runFor(500); return page.locator('[data-hud=speed]').textContent() }).toMatch(/^[1-9]/)
  await page.keyboard.press('KeyP')
  await button(page, '운항 중단').click()
  await expect(page.getByRole('dialog').getByRole('button', { name: '취소' })).toBeFocused()
  await page.getByRole('dialog').getByRole('button', { name: '운항 중단' }).click()
  await expect(page.getByRole('heading', { name: '운항 의뢰' })).toBeVisible()
  await page.reload()
  await expect(credits(page)).toHaveText('4,600 CR')
  await expect(page.locator('header')).toContainText('280 XP')
  await expect(page.locator('header')).toContainText('평판 25')
  await expect(button(page, '이어서 비행')).toHaveCount(0)
})

/** 모의 폭격을 수락할 수 있는 경력(잔액 0)으로 시작해 출발한다. */
async function departLightMission(page: Page) {
  await page.addInitScript(() => localStorage.setItem('waypoint.pilot.v1',
    JSON.stringify({ version: 1, credits: 0, xp: 900, rep: 90, base: null, owned: [], serial: 0, log: [] })))
  await open(page)
  await button(page, '기록 이어받기').click()
  await acceptOffer(page, /모의 폭격/)
  await departShort(page)
}

test('훈련 의뢰는 E 응답 세 번을 받아 완료하고 조종사의 공항을 바꾸지 않는다', async ({ page }) => {
  await departLightMission(page)
  await setAndRespond(page)
  await button(page, '운임 받기').click()
  await expect(credits(page)).toHaveText('6,300 CR')
  await expect(page.locator('header')).toContainText('현재 공항 김포')
})

test('신호에 응답하지 않으면 보상 없이 끝나고 새 계약으로 재도전한다', async ({ page }) => {
  await departLightMission(page)
  await setFastest(page)
  await expect(async () => {
    await page.clock.runFor(4000)
    await expect(page.getByRole('heading', { name: '운항을 마치지 못했습니다' })).toBeVisible({ timeout: 100 })
  }).toPass({ timeout: 60_000, intervals: [0] })
  await expect(credits(page)).toHaveText('0 CR')
  await button(page, '다시 도전').click()
  await expect(button(page, '단축 운항')).toBeVisible()
})

async function setAndRespond(page: Page) {
  await expect(page.locator('[data-hud=rate]')).toHaveText('1배속')
  let answered = 0
  for (let i = 0; i < 200; i++) {
    await page.clock.runFor(500)
    if (await button(page, '운임 받기').isVisible()) { expect(answered).toBe(3); return }
    if ((await page.locator('[data-hud=prompt]').allTextContents()).join('')) { await page.keyboard.press('KeyE'); answered++; await page.clock.runFor(100) }
  }
  throw new Error('도착하지 못했습니다.')
}
