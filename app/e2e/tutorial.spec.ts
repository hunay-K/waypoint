import { expect, test, type Page } from '@playwright/test'
import { cockpitOf, HOME_VIEW, type ControlId } from '../src/cockpit/layout'
import { lessonOf, type LessonId } from '../src/tutorial/lessons'
import { acceptOffer, button, credits, departShort, fly, tabTo } from './helpers'
import { departReal, expectClearLayout, numberIn, read } from './route.helpers'

const at = (page: Page, id: LessonId, step: string) => {
  const { name, steps } = lessonOf(id)
  return expect(page.locator('.lesson .ops-now')).toHaveText(`${name} ${steps.findIndex(s => s.id === step) + 1}/${steps.length}`, { timeout: 45_000 })
}
/** 수업 목록에서 수업을 열고 step까지 넘긴다. */
async function lesson(page: Page, id: LessonId, step?: string) {
  await page.goto('/')
  await button(page, '튜토리얼').click()
  await button(page, `${lessonOf(id).name} 수업 시작`).click()
  await button(page, '수업 시작').click({ timeout: 40_000 })
  await at(page, id, lessonOf(id).steps[0].id)
  if (!step) return
  // 넘긴 뒤 이미 된 단계는 저절로 지나가므로 지금 단계를 보며 넘긴다.
  const now = async () => +(await page.locator('.lesson .ops-now').textContent())!.match(/(\d+)\//)![1], goal = lessonOf(id).steps.findIndex(s => s.id === step) + 1
  await expect(async () => { if (await now() < goal) await button(page, '이 단계 넘기기').click(); expect(await now()).toBe(goal) }).toPass({ timeout: 20_000, intervals: [100] })
}
function spot(page: Page, id: ControlId) {
  const { width, height } = page.viewportSize()!, { CONTROLS, placeOnScreen } = cockpitOf('hani12'), p = placeOnScreen(CONTROLS[id].centerM, HOME_VIEW, width / height)!
  return [p.x * width, p.y * height] as const
}
/** 값이 목표에 이를 때까지 키를 누르고 있는다. */
async function holdUntil(page: Page, key: string, done: () => Promise<unknown>) { await page.keyboard.down(key); await done(); await page.keyboard.up(key) }
const inside = async (page: Page, target: string) => {
  const card = (await page.locator('.ops').boundingBox())!, b = (await page.locator('.ops').getByRole('button', { name: target }).boundingBox())!
  expect(b.y >= card.y && b.y + b.height <= card.y + card.height, `${target}가 창 안에 보인다`).toBe(true)
}

test('처음 온 조종사는 교습을 권유받아 조종석을 익히고, 경력은 그대로이며 진행은 이 브라우저에 남는다', async ({ page }) => {
  await page.goto('/')
  await button(page, '교습 시작').click()
  await button(page, '수업 시작').click({ timeout: 40_000 })
  await at(page, 'cockpit', 'look')
  await page.mouse.move(600, 200); await page.mouse.down({ button: 'right' }); await page.mouse.move(900, 200, { steps: 5 }); await page.mouse.up({ button: 'right' })
  await at(page, 'cockpit', 'zoom')
  await page.mouse.move(683, 200); await page.mouse.wheel(0, -400)
  await at(page, 'cockpit', 'home')
  await page.keyboard.press('Home')
  await at(page, 'cockpit', 'outside')
  await page.keyboard.press('KeyC')
  await at(page, 'cockpit', 'inside')
  await expect(page.locator('.sim')).toHaveAttribute('data-place', 'outside')
  await page.keyboard.press('KeyC')
  await at(page, 'cockpit', 'gauges')
  await page.keyboard.press('KeyE')
  await at(page, 'cockpit', 'map')
  await page.mouse.move(...spot(page, 'MAP')); await page.mouse.wheel(0, -300)
  await at(page, 'cockpit', 'flap')
  // 표시한 테두리 안을 누르면 그 레버가 움직인다.
  const frame = (await page.locator('.sim-marks polygon[data-mark=FLAP]').boundingBox())!
  await page.mouse.click(frame.x + frame.width / 2, frame.y + frame.height / 2)
  await at(page, 'cockpit', 'power')
  await expect(read(page, 'flap')).toHaveText('50%', { timeout: 8000 })
  await holdUntil(page, 'KeyW', () => at(page, 'cockpit', 'idle'))
  await holdUntil(page, 'KeyS', () => at(page, 'cockpit', 'brake'))
  await holdUntil(page, 'Space', () => expect(page.getByRole('dialog', { name: '조종석 익히기 수업을 마쳤습니다' })).toBeVisible({ timeout: 30_000 }))
  await button(page, '수업 목록으로').click()
  await expect(button(page, '조종석 익히기 다시 하기')).toBeVisible()
  await page.reload()
  await expect(credits(page)).toHaveText('3,000 CR')
  await expect(page.locator('header')).toContainText('0 XP')
  await expect(page.getByLabel('튜토리얼 권유')).toBeHidden()
  await expect(page.getByLabel('경력 안내', { exact: true })).toContainText('‘의뢰 수락’')
  await button(page, '비행 일지').click()
  await expect(page.locator('main')).toContainText('아직')
  await button(page, '튜토리얼').click()
  await expect(button(page, '조종석 익히기 다시 하기')).toBeVisible()
})

test('이륙 수업을 키보드로 끝까지 마치고 다음 수업으로 이어 간다', async ({ page }) => {
  await lesson(page, 'takeoff')
  await page.keyboard.press('KeyF')
  await at(page, 'takeoff', 'power')
  await holdUntil(page, 'KeyW', () => at(page, 'takeoff', 'roll'))
  await at(page, 'takeoff', 'rotate')
  await holdUntil(page, 'ArrowDown', () => at(page, 'takeoff', 'gear'))
  await page.keyboard.press('KeyG')
  await at(page, 'takeoff', 'climb')
  await at(page, 'takeoff', 'clean')
  await page.keyboard.press('KeyF'); await page.keyboard.press('KeyF')
  await at(page, 'takeoff', 'height')
  await expect(page.getByRole('dialog', { name: '이륙 수업을 마쳤습니다' })).toBeVisible({ timeout: 60_000 })
  expect(await numberIn(page, 'altitude')).toBeGreaterThanOrEqual(299)
  await expect(button(page, '다음 수업 시작')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: '선회와 고도 수업' })).toBeVisible()
})

test('추락하면 수업의 처음으로 돌아가고, 오래 막히면 힌트가 나온다', async ({ page }) => {
  await lesson(page, 'landing', 'speed')
  await expect(page.locator('.lesson .ops-last')).toBeHidden()
  await expect(page.locator('.lesson .ops-last')).toContainText('출력을', { timeout: 30_000 })
  await page.keyboard.down('ArrowUp')
  await expect(page.getByRole('dialog', { name: '비행이 끝났습니다' })).toBeVisible({ timeout: 60_000 })
  await page.keyboard.up('ArrowUp')
  await button(page, '수업 처음부터 다시').click()
  await at(page, 'landing', 'gear')
  await expect.poll(() => numberIn(page, 'height')).toBeGreaterThan(250)
  await expect(read(page, 'gear')).toHaveText('올림')
})

test('바꾼 키로 안내하고, 평면 계기에서도 만질 곳을 표시한다', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('waypoint.settings', JSON.stringify({ keys: { KeyF: 'KeyJ' } })))
  await lesson(page, 'takeoff')
  await expect(page.locator('.lesson')).toContainText('J 키를 한 번 눌러')
  await page.keyboard.press('KeyI')
  await expect(page.locator('.flat-control[data-marked=true]')).toHaveAttribute('aria-label', '플랩')
  await page.keyboard.press('KeyJ')
  await at(page, 'takeoff', 'power')
  await expect(page.locator('.flat-control[data-marked=true]')).toHaveAttribute('aria-label', '출력')
})

for (const [width, height] of [[1366, 768], [1920, 1080], [1024, 600], [900, 560]]) test(`수업 안내가 다른 창과 겹치지 않는다 (${width}×${height})`, async ({ page }) => {
  await page.setViewportSize({ width, height })
  await lesson(page, 'cockpit', 'gauges')
  await expectClearLayout(page)
  // 가장 작은 창에서는 카드를 스크롤한다. 끝내기는 정지 창에도 있다.
  if (height > 560) await inside(page, '수업 끝내기')
})

test('경력 안내는 의뢰 수락부터 격납고 목표까지 실제로 진행한 만큼 넘어간다', async ({ page }) => {
  await page.clock.install()
  await page.goto('/')
  await tabTo(page, '경력 안내만 켜기')
  await page.keyboard.press('Enter')
  const guide = page.getByLabel('경력 안내', { exact: true })
  await expect(guide).toContainText('1/5')
  await acceptOffer(page, /여객 운송 편도/, '대여기')
  await expect(guide).toContainText('‘단축 운항’')
  await departShort(page)
  await fly(page)
  await expect(guide).toContainText('‘운임 받기’')
  await button(page, '운임 받기').click()
  await expect(credits(page)).toHaveText('6,000 CR')
  await expect(guide).toContainText('여객 우수 운항 세 번')
  await button(page, '안내 그만 보기').click()
  await expect(guide).toBeHidden()
  await page.reload()
  await expect(credits(page)).toHaveText('6,000 CR')
  await expect(guide).toBeHidden()
  await expect(page.getByLabel('튜토리얼 권유')).toBeHidden()
})

for (const scale of [100, 125]) test(`첫 실지형 운항에서 탑승과 관제 응답을 한 번씩 알리고, 눌러야 할 버튼을 가리지 않는다 (글자 ${scale}%)`, async ({ page }) => {
  await page.addInitScript(s => localStorage.setItem('waypoint.settings', JSON.stringify({ scale: s })), scale)
  await departReal(page)
  const tip = page.locator('.ops-tip')
  await expect(tip).toContainText('‘모두 시작’')
  await inside(page, '모두 시작')
  await expectClearLayout(page)
  await inside(page, '모두 시작')
  await button(page, '모두 시작').click()
  await expect(tip).toBeHidden()
  await expect(tip).toContainText('E 키', { timeout: 60_000 })
  await inside(page, '이동 요청 (E)')
  await page.keyboard.press('KeyI')
  await expect(page.locator('.sim')).toHaveAttribute('data-panel', 'false')
  await inside(page, '이동 요청 (E)')
  await button(page, '안내 닫기').click()
  await expect(tip).toBeHidden()
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('waypoint.tutorial')!).tips)).toEqual(['services', 'answer'])
})
