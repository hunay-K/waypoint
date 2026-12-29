import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, type Page } from '@playwright/test'

export const LEGACY = fileURLToPath(new URL('../../spec/legacy-save.json', import.meta.url))

export const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
export const credits = (page: Page) => page.getByTestId('credits')

/** 가상 시계를 설치하고 연다. 시간은 평소처럼 흐르며 fly가 필요할 때만 앞당긴다. */
export async function open(page: Page) {
  await page.clock.install()
  await page.goto('/')
}

/** 비행 화면이 뜨면 4배속으로 바꾸고 도착까지 화면 주기를 그대로 실행한다. */
export async function fly(page: Page) {
  await setFastest(page)
  await expect(async () => {
    await page.clock.runFor(4000)
    await expect(button(page, '운임 받기')).toBeVisible({ timeout: 100 })
  }).toPass({ timeout: 60_000, intervals: [0] })
}

export async function setFastest(page: Page) {
  await expect(page.locator('[data-hud=rate]')).toHaveText('1배속')
  await page.keyboard.press('KeyT')
  await page.keyboard.press('KeyT')
  await expect(page.locator('[data-hud=rate]')).toHaveText('4배속')
}

/** 인수 시험(Q01~Q08)은 새 조종사와 시제품에서 이관한 조종사로 각각 한다. */
export const PILOTS = ['새 조종사', '이관한 조종사'] as const
export type Who = typeof PILOTS[number]

/** 시제품 기록이 남은 브라우저로 처음 접속해 이어받는다. */
export async function inherit(page: Page, v1 = readFileSync(LEGACY, 'utf8')) {
  await page.addInitScript(text => localStorage.setItem('waypoint.pilot.v1', text), v1)
  await page.goto('/')
  await button(page, '기록 이어받기').click()
  await expect(credits(page)).toHaveText(`${(JSON.parse(v1).credits as number).toLocaleString('ko-KR')} CR`)
}

/** 1,000 CR, 220 XP와 김포의 하늬 12 한 대를 갖춘다. 새 조종사는 여객편을 네 번 날아 산다. */
export async function establish(page: Page, who: Who) {
  await page.clock.install()
  if (who === '이관한 조종사') await inherit(page)
  else {
    await page.goto('/')
    for (let i = 0; i < 4; i++) {
      await button(page, '의뢰 수락').click()
      await departShort(page)
      await fly(page)
      await button(page, '운임 받기').click()
      await button(page, '다음 의뢰').click()
    }
    await button(page, '격납고').click()
    for (const buy of ['격납고 구매', '기체 구매']) {
      await button(page, buy).click()
      await page.getByRole('dialog').getByRole('button', { name: '구매' }).click()
      await expect(page.getByRole('dialog')).toBeHidden()
    }
    await button(page, '의뢰').click()
  }
  await expect(credits(page)).toHaveText('1,000 CR')
}

export async function acceptOffer(page: Page, name: RegExp, plane: '대여기' | '소유기' = '대여기') {
  await page.getByRole('button', { name }).click()
  await page.getByRole('radio', { name: new RegExp(plane) }).check()
  await button(page, '의뢰 수락').click()
}

/** 하늬 12의 김포와 제주 구간은 실지형이 기본이다. 합성 풍경의 단축 운항을 골라 출발한다. */
export async function departShort(page: Page) {
  await button(page, '단축 운항').click()
  await button(page, '보조 조종으로 출발').click()
}

export async function moveTo(page: Page, airport: string) {
  await page.getByLabel('출발 공항').selectOption({ label: airport })
  await button(page, '무료로 이동').click()
  await expect(page.locator('header')).toContainText(`현재 공항 ${airport}`)
}

/** 마우스 없이 Tab만으로 이름이 맞는 요소까지 이동한다. */
export async function tabTo(page: Page, name: string) {
  for (let i = 0; i < 60; i++) {
    if (await page.evaluate(n => document.activeElement?.textContent?.trim().startsWith(n), name)) return
    await page.keyboard.press('Tab')
  }
  throw new Error(`Tab으로 ‘${name}’에 닿을 수 없습니다.`)
}
