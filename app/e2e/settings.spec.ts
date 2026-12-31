import { expect, test, type Page } from '@playwright/test'
import { button, credits, departShort, tabTo } from './helpers'
import { departReal, expectClearLayout, read, ready } from './route.helpers'

const use = (page: Page, saved: object) => page.addInitScript(s => { localStorage.getItem('waypoint.settings') ?? localStorage.setItem('waypoint.settings', JSON.stringify(s)) }, saved)
const quality = (page: Page) => read(page, 'quality')
async function trial(page: Page) {
  await page.goto('/')
  await button(page, '격납고').click()
  await button(page, '시험 비행').click()
  await ready(page)
  await page.getByRole('radio', { name: /^자세 안정/ }).check()
  await button(page, '비행 시작').click()
  await expect(read(page, 'mode')).toContainText('자세 안정')
}
const assign = async (page: Page, action: RegExp, key: string) => { await page.locator('.keys').getByRole('button', { name: action }).press('Enter'); await page.keyboard.press(key) }

test('키를 다시 지정하면 겹치는 키를 알리고, 새 키와 이름을 두 비행 화면이 함께 쓰며 다시 열어도 남는다', async ({ page }) => {
  await page.goto('/')
  await tabTo(page, '설정')
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: '설정' })
  await dialog.getByText('키 지정').click()
  await assign(page, /^정지와 계속/, 'KeyO')
  await expect(dialog.getByRole('button', { name: '정지와 계속: O' })).toBeVisible()
  // 이미 쓰는 키는 바로 빼앗지 않는다.
  await assign(page, /^착륙 장치/, 'KeyF')
  await expect(dialog.getByRole('alert')).toContainText('F 키는 이미 ‘플랩’에 쓰고 있습니다')
  await expect(dialog.getByRole('button', { name: '착륙 장치: G' })).toBeVisible()
  await dialog.getByRole('button', { name: '두 키 맞바꾸기' }).press('Enter')
  await expect(dialog.getByRole('button', { name: '착륙 장치: F' })).toBeFocused()
  // 겹침을 물리고 돌아온 버튼은 Space로도 바로 눌린다.
  await assign(page, /^배속/, 'Space')
  await dialog.getByRole('button', { name: '그대로 두기' }).press('Enter')
  await expect(dialog.getByRole('button', { name: '배속: T' })).toBeFocused()
  await page.keyboard.press('Space')
  await expect(dialog.getByRole('button', { name: '배속: 새 키를 누르세요' })).toBeVisible()
  await page.keyboard.press('Escape')
  // 창을 닫는 키는 지정하지 않고, 기다리는 동안의 Esc는 창을 닫지 않는다.
  await assign(page, /^배속/, 'Tab')
  await expect(dialog.getByRole('button', { name: '배속: T' })).toBeVisible()
  await assign(page, /^배속/, 'Escape')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button', { name: '배속: T' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(button(page, '설정')).toBeFocused()

  await page.reload()
  await trial(page)
  await expect(button(page, '정지 (O)')).toBeVisible()
  await page.keyboard.press('KeyG')
  await expect(read(page, 'flap')).toHaveText('50%', { timeout: 5000 })
  await page.keyboard.press('KeyP')
  await expect(page.getByRole('dialog')).toBeHidden()
  await page.keyboard.press('KeyO')
  await expect(page.getByRole('dialog')).toContainText('비행을 멈췄습니다')
  await button(page, '시험 비행 끝내기').click()

  await button(page, '의뢰').first().click()
  await button(page, '의뢰 수락').click()
  await departShort(page)
  await expect(button(page, '정지 (O)')).toBeVisible()
  await page.keyboard.press('KeyO')
  await expect(page.getByRole('dialog')).toContainText('비행을 멈췄습니다')
})

test('정지 창은 계속, 설정, 현재 목표, 나가기, 중단 순서이고 바꾼 설정은 비행에 바로 적용된다', async ({ page }) => {
  await departReal(page)
  await page.keyboard.press('KeyP')
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText(/계속 비행\s*설정\s*현재 목표: \S.*저장 후 나가기\s*운항 중단/)
  await button(page, '설정').click()
  await page.getByRole('radio', { name: '항공 단위' }).check()
  await page.getByRole('radio', { name: /^높음/ }).check()
  await page.getByLabel('비행 중 성능 표시').check()
  await button(page, '닫기').click()
  await expect(dialog).toContainText('비행을 멈췄습니다')
  await button(page, '계속 비행').click()
  await expect(read(page, 'altitude')).toHaveText('45 ft')
  await expect(quality(page)).toHaveText('high 0')
  await expect(page.locator('.sim-perf')).toContainText(/화면 \d+\.\d ms, 느린 5% \d+\.\d ms\. 계산의 느린 5% \d+\.\d ms\. 품질 높음/)
})

test('정지를 Space로 바꿔도 정지 창에서는 Space가 고른 버튼을 누른다', async ({ page }) => {
  await use(page, { keys: { KeyP: 'Space', Space: 'KeyP' } })
  await trial(page)
  await page.keyboard.press('Space')
  await expect(page.getByRole('dialog')).toContainText('비행을 멈췄습니다')
  await tabTo(page, '시험 비행 끝내기')
  await page.keyboard.press('Space')
  await expect(button(page, '시험 비행')).toBeVisible()
})

test('평면 계기의 제동을 누른 채 계기가 닫혀도 제동이 남지 않는다', async ({ page }) => {
  await trial(page)
  await page.keyboard.press('KeyI')
  const brake = page.getByRole('region', { name: '평면 계기' }).getByRole('group', { name: /제동/ })
  await brake.getByRole('button').hover()
  await page.mouse.down()
  await expect(brake).toContainText('100%')
  await page.keyboard.press('KeyI')
  await expect(brake).toBeHidden()
  await page.mouse.up()
  await page.keyboard.press('KeyI')
  await expect(brake).toContainText('풀림')
})

test('화면이 5초 넘게 느리면 품질만 낮추고, 비행은 그대로 이어진다', async ({ page }) => {
  await use(page, { quality: 'high' })
  await trial(page)
  await page.evaluate(() => {
    let id = 0
    const live = new Set<number>()
    window.requestAnimationFrame = f => { const n = ++id; live.add(n); setTimeout(() => { if (live.delete(n)) f(performance.now()) }, 45); return n }
    window.cancelAnimationFrame = n => { live.delete(n) }
  })
  await expect(quality(page)).toHaveText('high 1', { timeout: 20_000 })
  await expect(page.locator('.sim-note')).toContainText('품질을 한 단계 낮췄습니다')
  await expect(quality(page)).toHaveText('high 2', { timeout: 20_000 })
  await expect(page.getByRole('dialog')).toBeHidden()
  // 끄면 고른 품질로 돌아가 그대로 있는다.
  await page.keyboard.press('KeyP')
  await button(page, '설정').click()
  await page.getByLabel(/^느려지면 자동으로/).uncheck()
  await button(page, '닫기').click()
  await button(page, '계속 비행').click()
  await page.waitForTimeout(7000)
  await expect(quality(page)).toHaveText('high 0')
})

test('데이터를 적게 쓰면 가장 자세한 영상을 받지 않는다', async ({ page }) => {
  await use(page, { lowData: true })
  const images: number[] = [], models: string[] = []
  page.on('request', r => {
    const m = /world\/asia-east\/image\/(\d+)\//.exec(r.url())
    if (m) images.push(+m[1])
    if (r.url().includes('/models/')) models.push(r.url())
  })
  await departReal(page)
  await expect.poll(() => Math.max(...images), { timeout: 30_000 }).toBe(12)
  await page.waitForTimeout(3000)
  expect(Math.max(...images)).toBe(12)
  expect(models.some(u => u.endsWith('gimpo.glb'))).toBe(true)
})

const lose = (page: Page) => page.evaluate(() => (document.querySelector('.stage canvas') as HTMLCanvasElement).getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext())

test('그래픽 장치를 잃은 직후 창이 닫혀도 그때까지의 비행이 남고, 멈춘 채 거듭 잃으면 되살리지 못했다고 알린다', async ({ page }) => {
  await departReal(page)
  await page.waitForTimeout(3000)
  await lose(page)
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('3D 화면을 다시 만들고 있습니다')
  const time = (await read(page, 'time').textContent())!
  expect(time).not.toBe('00:00')
  await page.reload()
  await button(page, '이어서 비행').click()
  await expect(dialog).toContainText('저장한 지점에서 이어집니다')
  // 멈추는 즉시 저장하므로, 이미 계산된 몇 틱이 뒤에 도착하면 화면의 시각이 저장보다 1초 앞설 수 있다.
  const sec = (text: string) => { const [m, s] = text.split(':').map(Number); return m * 60 + s }
  await expect.poll(async () => sec((await read(page, 'time').textContent()) || '0:0')).toBeGreaterThanOrEqual(sec(time) - 1)
  expect(sec((await read(page, 'time').textContent())!)).toBeLessThanOrEqual(sec(time))
  await ready(page)
  await lose(page)
  await ready(page)
  await expect(dialog).toContainText('3D 화면을 다시 만들었습니다')
  await lose(page)
  await expect(dialog).toContainText('3D 화면을 되살리지 못했습니다')
})

test('그래픽 장치를 잃으면 멈춰 저장하고 3D를 다시 만들어 보던 시점으로 돌아가며, 거듭 잃으면 평면 계기로 바꾼다', async ({ page }) => {
  await departReal(page)
  await lose(page)
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('3D 화면을 다시 만들고 있습니다')
  await ready(page)
  await expect(page.locator('.sim')).toHaveAttribute('data-place', 'cockpit')
  await expect(page.locator('.sim')).toHaveAttribute('data-panel', 'false')
  await expect(page.locator('.stage canvas')).toHaveCount(1)
  const time = await read(page, 'time').textContent()
  await button(page, '계속 비행').click()
  await expect(read(page, 'time')).not.toHaveText(time!)

  await lose(page)
  await expect(page.locator('.sim')).toHaveAttribute('data-scene', 'failed')
  await expect(dialog).toContainText('3D 화면을 되살리지 못했습니다')
  await button(page, '계속 비행').click()
  await expect(page.getByRole('region', { name: '평면 계기' })).toBeVisible()
  await page.keyboard.press('KeyP')
  await button(page, '저장 후 나가기').click()
  await button(page, '이어서 비행').click()
  await ready(page)
})

test('계산이 배속을 따라가지 못하면 한 단계씩 낮추고 알린다', async ({ page }) => {
  await page.addInitScript(() => {
    const Real = Worker
    const w = window as unknown as { behind: boolean }
    window.Worker = class extends Real {
      set onmessage(f: (e: MessageEvent) => void) { super.onmessage = e => { if (w.behind) { w.behind = false; e.data.behind = true } f(e) } }
    } as typeof Worker
  })
  await trial(page)
  const lag = () => page.evaluate(() => { (window as unknown as { behind: boolean }).behind = true }), rate = page.locator('.sim-top')
  await page.keyboard.press('KeyT'); await page.keyboard.press('KeyT')
  await expect(rate).toContainText('4배속')
  await lag()
  await expect(rate).toContainText('2배속')
  await expect(page.locator('.sim-note')).toContainText('2배속으로 낮췄습니다')
  await lag()
  await expect(rate).toContainText('1배속')
  await lag()
  await page.waitForTimeout(500)
  await expect(rate).toContainText('1배속')
})

test('소리는 비행 중에만 나고, 멈추면 조용해지며 나가면 닫힌다', async ({ page }) => {
  await page.addInitScript(() => {
    const Real = AudioContext, w = window as unknown as { audio: AudioContext[] }
    w.audio = []
    window.AudioContext = class extends Real { constructor() { super(); w.audio.push(this) } }
  })
  const states = () => page.evaluate(() => (window as unknown as { audio: AudioContext[] }).audio.map(a => a.state))
  await trial(page)
  await expect.poll(states).toEqual(['running'])
  await page.keyboard.press('KeyP')
  await expect.poll(states).toEqual(['suspended'])
  await button(page, '계속 비행').click()
  await expect.poll(states).toEqual(['running'])
  await page.keyboard.press('KeyP')
  await button(page, '시험 비행 끝내기').click()
  await expect.poll(states).toEqual(['closed'])
})

test('글자와 버튼을 125%로 키워도 화면 안에 있고, 키보드로 확인과 취소를 고른다', async ({ page }) => {
  await use(page, { scale: 125, showPerf: true })
  await page.goto('/')
  await expect(credits(page)).toHaveText('3,000 CR')
  const inside = async (selector: string) => {
    for (const el of await page.locator(selector).all()) {
      const box = await el.boundingBox()
      if (box) expect(box.x >= 0 && box.y >= 0 && box.x + box.width <= 1366 && box.y + box.height <= 768, selector).toBe(true)
    }
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await inside('header, footer')
  await tabTo(page, '의뢰 수락')
  await page.keyboard.press('Enter')
  await tabTo(page, '운항 중단')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog').getByRole('button', { name: '취소' })).toBeFocused()
  await inside('dialog, dialog button')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeHidden()
  await tabTo(page, '실지형으로 출발')
  await page.keyboard.press('Enter')
  await ready(page)
  await expectClearLayout(page)
  await page.keyboard.press('KeyP')
  await inside('dialog, dialog button')
  await tabTo(page, '운항 중단')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: '운항 의뢰' })).toBeVisible()
})

test('화면을 그리다 오류가 나도 빈 화면 대신 안내와 기록 내보내기를 보인다', async ({ page }) => {
  await page.goto('/')
  await expect(credits(page)).toHaveText('3,000 CR')
  await page.evaluate(() => { Date.prototype.toLocaleString = () => { throw new Error('시험') } })
  await button(page, '저장 관리').click()
  await expect(page.getByRole('heading', { name: '화면에 문제가 생겼습니다' })).toBeVisible()
  const saving = page.waitForEvent('download')
  await button(page, '기록 파일로 내보내기').click()
  expect((await saving).suggestedFilename()).toBe('waypoint-save.json')
  await button(page, '새로 고침').click()
  await expect(credits(page)).toHaveText('3,000 CR')
})
