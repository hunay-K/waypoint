import { expect, test, type Page } from '@playwright/test'
import { REGIONS } from '../src/world/regions'
import { acceptOffer, button, credits, establish, inherit, LEGACY, moveTo, PILOTS, tabTo } from './helpers'
import { expectClearLayout, lightMission, numberIn, read, ready, resumeAt } from './route.helpers'

const veteran = (page: Page) => page.addInitScript(() => localStorage.setItem('waypoint.pilot.v1',
  JSON.stringify({ version: 1, credits: 0, xp: 900, rep: 90, base: null, owned: [], serial: 0, log: [] })))
const problems = (page: Page) => {
  const found: string[] = []
  page.on('console', m => { if (m.type() === 'error') found.push(m.text()) })
  page.on('pageerror', e => found.push(String(e)))
  page.on('request', r => { if (/^https?:/.test(r.url()) && new URL(r.url()).hostname !== '127.0.0.1') found.push(r.url()) })
  return found
}

test('지구본에서 지역을 확대해 공항을 고르고, 그 공항으로 옮기면 그곳의 의뢰와 항로가 보인다', async ({ page }) => {
  const found = problems(page)
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await button(page, '지구 전체').click()
  // 멀리서는 나라별로 묶고, 고르면 확대해 공항 이름을 보인다.
  const globe = page.getByRole('group', { name: /지구본/ })
  await expect(globe.getByRole('button', { name: /대한민국/ })).toBeVisible()
  await globe.focus()
  for (let i = 0; i < 13; i++) await page.keyboard.press('ArrowLeft')
  await expect(globe.getByRole('button', { name: /대한민국/ })).toHaveCount(0)
  await globe.getByRole('button', { name: /스위스/ }).click()
  await globe.getByRole('button', { name: /제네바/ }).click()
  await button(page, '무료로 이동').click()
  await expect(page.locator('header')).toContainText('현재 공항 제네바')
  await expect(page.locator('.detail h2')).toHaveText('제네바 → 니스')
  await expect(globe.getByRole('button', { name: /니스/ })).toBeVisible()
  // 실제 지역의 공항에서는 민간 의뢰만 보이고 훈련은 오로라 분야에만 있다.
  await page.getByLabel('분야').selectOption({ label: '민간과 구호' })
  for (const strip of await page.locator('.strip').allTextContents()) expect(strip).toMatch(/^(여객|화물) 운송/)
  await page.getByLabel('분야').selectOption({ label: '오로라 훈련' })
  for (const strip of await page.locator('.strip').allTextContents()) expect(strip).not.toMatch(/여객|화물/)
  expect(found).toEqual([])
})

test('오로라 훈련은 실제 지역 자료 없이 열리고, 빛 표식을 남긴 뒤 착륙하면 정산한다', async ({ page }) => {
  const found = problems(page), earth: string[] = []
  page.on('request', r => { if (/\/world\/(?!earth\/map)/.test(r.url())) earth.push(r.url()) })
  const [first, home] = await Promise.all([lightMission(0, s => s.training!.inside), lightMission(3, s => s.goalIndex === 3 && s.assist.phase === 'final' && s.posM[2] < 60)])
  await veteran(page)
  await page.goto('/')
  await button(page, '기록 이어받기').click()
  await acceptOffer(page, /모의 폭격/)
  await button(page, '훈련 시작').click()
  await ready(page)
  const mission = page.getByRole('region', { name: '훈련 임무' })
  await expect(mission).toContainText('빛 표식 0/3')
  await expect(page.locator('.sim-credit')).toHaveCount(0)

  await resumeAt(page, first)
  await expect(button(page, /빛 표식 남기기/)).toBeVisible()
  await page.keyboard.press('KeyE')
  await expect(mission).toContainText('빛 표식 1/3')
  expect(earth).toEqual([])

  await resumeAt(page, home)
  await expect(mission).toContainText('빛 표식 3/3')
  await button(page, '운임 받기').click({ timeout: 60_000 })
  await expect(credits(page)).toHaveText('6,300 CR')
  await expect(page.locator('header')).toContainText('현재 공항 김포')
  expect(found).toEqual([])
})

test('화물편은 화물 무게를 고르고, 싣는 동안의 상태를 보인다', async ({ page }) => {
  const found = problems(page)
  await page.goto('/')
  await acceptOffer(page, /화물 운송 편도/)
  const weight = page.locator('.preflight .facts')
  await page.getByLabel(/^화물/).selectOption({ label: '1,500 kg' })
  const light = await weight.textContent()
  await page.getByLabel(/^화물/).selectOption({ label: '4,000 kg' })
  expect(await weight.textContent()).not.toBe(light)
  await button(page, '실지형으로 출발').click()
  await ready(page)
  await button(page, '모두 시작').click()
  await expect(page.getByRole('progressbar', { name: /화물/ })).toBeVisible()
  await expect(page.locator('.ops-last')).toContainText('이동을 요청할까요?', { timeout: 60_000 })
  expect(found).toEqual([])
})

// 이관한 조종사는 자격이 모두 열린 시점이고, 새 조종사는 잠긴 의뢰까지 함께 본다.
for (const who of PILOTS) test(`Q04 어느 지역에도 민간과 구호 운송만 있고 훈련은 오로라에만 있다 (${who})`, async ({ page }) => {
  const open = who === '이관한 조종사'
  if (open) await inherit(page, JSON.stringify({ version: 1, credits: 0, xp: 1600, rep: 100, base: null, owned: [], serial: 0, log: [] }))
  else await page.goto('/')
  const field = page.getByLabel('분야'), jobs = page.locator('.strip b'), strips = page.locator('.strip')
  for (const region of REGIONS) {
    const airport = region.airports.find(a => a.check !== 'pending')!.name
    if (!(await page.locator('header').textContent())!.includes(`현재 공항 ${airport}`)) await moveTo(page, airport)
    await field.selectOption({ label: '민간과 구호' })
    await expect(jobs.first()).toHaveText('여객 운송')
    expect(new Set(await jobs.allTextContents()), region.name).toEqual(new Set(['여객 운송', '화물 운송']))
    expect((await strips.allTextContents()).join(), region.name).not.toContain('오로라')
    await strips.first().click()
    if (region.relief) await expect(page.locator('.detail')).toContainText('구호 인력')
    await field.selectOption({ label: '오로라 훈련' })
    await expect(jobs).toHaveCount(4)
    expect((await jobs.allTextContents()).filter(name => /운송/.test(name)), region.name).toEqual([])
    if (open) for (const text of await strips.allTextContents()) expect(text, region.name).toContain('오로라')
    else await expect(page.locator('.strip[data-locked=false]')).toHaveCount(0)
  }
})

for (const who of PILOTS) test(`Q07 지도에서 고른 바다 위에서 시작해 날짜 변경선을 넘고, 끝낸 뒤 다시 접속해도 기록이 같다 (${who})`, async ({ page }) => {
  const found = problems(page)
  await establish(page, who)
  await button(page, '격납고').click()
  const facts = (await page.locator('.detail .facts').textContent())!, header = (await page.locator('header').textContent())!
  await button(page, '비행 일지').click()
  const log = await page.locator('tbody').textContent()
  await button(page, '격납고').click()
  await button(page, '자유비행').click()

  // 마우스 없이 지구본을 돌려 변경선 바로 서쪽을 고른다.
  await page.locator('.pane-tabs').getByRole('button', { name: '지도' }).click()
  const globe = page.getByRole('group', { name: /지구본/ }), title = page.locator('.detail h2')
  const picked = async () => {
    await page.keyboard.press('Enter')
    const [, side, deg] = /(동경|서경) ([\d.]+)°/.exec((await title.textContent())!)!
    return side === '동경' ? +deg : 360 - +deg
  }
  await globe.focus()
  let lon = await picked()
  for (let i = 0; i < 80 && (lon < 179.9 || lon >= 180); i++) {
    await page.keyboard.press(lon < 180 ? 'ArrowRight' : 'ArrowLeft')
    const next = await picked()
    if (next >= 180) { await page.keyboard.press('ArrowLeft'); await page.keyboard.press('+'); lon = await picked() } else lon = next
  }
  expect(lon).toBeGreaterThanOrEqual(179.9)
  await page.locator('.pane-tabs').getByRole('button', { name: '상세' }).click()
  await expect(page.locator('.detail')).toContainText('공중에서 시작')
  await tabTo(page, '비행 시작')
  await page.keyboard.press('Enter')
  await ready(page)
  const here = page.getByRole('region', { name: '현재 위치' })
  await expect(here).toContainText('동 1')
  await expect(here).toContainText('미검수 지역입니다')
  // 입문 보조가 나는 채로 동쪽을 고른다.
  for (let i = 0; i < 18; i++) await page.keyboard.press('Period')
  await expect(read(page, 'hdg')).toContainText('90° 유지 중')
  await page.keyboard.press('KeyT'); await page.keyboard.press('KeyT')
  await expect(here).toContainText('서 1', { timeout: 90_000 })
  expect(await numberIn(page, 'height')).toBeGreaterThan(500)

  await page.keyboard.press('KeyP')
  await button(page, '격납고로 복귀').click()
  await expect(button(page, /^하늬 12/)).toBeFocused()
  await page.reload()
  await expect(page.locator('header')).toHaveText(header)
  await button(page, '격납고').click()
  await expect(page.locator('.detail .facts')).toHaveText(facts)
  await button(page, '비행 일지').click()
  await expect(page.locator('tbody')).toHaveText(log!)
  await expect(button(page, '이어서 비행')).toHaveCount(0)
  expect(found).toEqual([])
})

for (const [width, height] of [[1920, 1080], [1366, 768], [1093, 614], [900, 560]] as const) {
  test(`${width}×${height}에서 훈련과 자유비행의 준비 화면과 비행 화면이 잘리거나 겹치지 않는다`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await veteran(page)
    await page.goto('/')
    await button(page, '기록 이어받기').click()
    await acceptOffer(page, /고고도 정찰/)
    await button(page, '훈련 시작').click()
    await ready(page)
    await expect(page.getByRole('region', { name: '훈련 임무' })).toBeVisible()
    await expectClearLayout(page)
    await button(page, '정지 (P)').click()
    await button(page, '운항 중단').click()
    await page.getByRole('dialog').getByRole('button', { name: '운항 중단' }).click()
    await expect(page.getByRole('heading', { name: '운항 의뢰' })).toBeVisible()

    await page.getByRole('button', { name: '저장 관리' }).click()
    await page.getByLabel('파일 가져오기').setInputFiles(LEGACY)
    await expect(credits(page)).toHaveText('1,000 CR')
    await page.keyboard.press('Escape')
    await button(page, '격납고').click()
    await button(page, '자유비행').click()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await button(page, '비행 시작').click()
    await ready(page)
    await expect(page.getByRole('region', { name: '현재 위치' })).toBeVisible()
    await expectClearLayout(page)
  })
}
