import { expect, test, type Page } from '@playwright/test'
import { cockpitOf, HOME_VIEW, type ControlId } from '../src/cockpit/layout'
import { button, credits, inherit, LEGACY, PILOTS } from './helpers'

const read = (page: Page, name: string) => page.locator(`[data-read=${name}]`)
const numberIn = async (page: Page, name: string) => parseFloat((await read(page, name).textContent())!)
const running = (page: Page) => expect(button(page, '정지 (P)')).toBeEnabled()

/** 멈춘 뒤 계기 글자가 마지막 상태로 갱신될 때까지 기다렸다가 읽는다. */
const settledPower = async (page: Page) => { await page.waitForTimeout(300); return numberIn(page, 'power') }
/** 입력이 남아 있으면 0.7초에 28%p가 오른다. 확인되지 않은 마지막 한 프레임을 되돌리는 1%p는 허용한다. */
const samePower = async (page: Page, before: number) => expect(Math.abs(await numberIn(page, 'power') - before)).toBeLessThanOrEqual(1)

type Mode = '입문' | '자세 안정' | '직접 조종'
/** 시험 비행을 열고 시작한다. 이 화면은 Worker의 실제 시간으로 움직이므로 가상 시계를 쓰지 않는다. */
async function trial(page: Page, mode: Mode = '자세 안정', scene: 'ready' | 'no-cockpit' | 'failed' = 'ready') {
  await page.goto('/')
  await button(page, '격납고').click()
  await button(page, '시험 비행').click()
  await expect(page.locator('.sim')).toHaveAttribute('data-scene', scene, { timeout: 25_000 })
  await page.getByRole('radio', { name: new RegExp(`^${mode}`) }).check()
  await button(page, '비행 시작').click()
  await expect(read(page, 'mode')).toContainText(mode === '입문' ? '입문 보조' : mode)
}
/** 조종석 모델의 조작면이 보이는 화면 좌표. 게임의 클릭 판정과 같은 배치 파일에서 구한다. */
function spot(page: Page, id: ControlId) {
  const { width, height } = page.viewportSize()!
  const { CONTROLS, placeOnScreen } = cockpitOf('hani12'), at = placeOnScreen(CONTROLS[id].centerM, HOME_VIEW, width / height)!
  return { x: at.x * width, y: at.y * height }
}
const click = async (page: Page, id: ControlId) => { const { x, y } = spot(page, id); await page.mouse.click(x, y) }
const fast = async (page: Page) => {
  await page.keyboard.press('KeyT'); await page.keyboard.press('KeyT')
  await expect(page.locator('.sim-top')).toContainText('4배속')
}
/** requestAnimationFrame을 정한 주기로 낮추거나 높인다. */
const frameRate = (fps: number) => `(() => { let id = 0; const live = new Set(); window.requestAnimationFrame = f => { const n = ++id; live.add(n); setTimeout(() => live.delete(n) && f(performance.now()), 1000 / ${fps}); return n }; window.cancelAnimationFrame = n => live.delete(n) })()`

test('시험 비행: 입문 보조로 이륙하고 조종을 인수하며 경력은 바뀌지 않는다', async ({ page }) => {
  const outside: string[] = []
  page.on('request', r => { if (/^https?:/.test(r.url()) && new URL(r.url()).hostname !== '127.0.0.1') outside.push(r.url()) })
  await trial(page, '입문')
  await expect(page.locator('.sim')).toHaveAttribute('data-place', 'cockpit')
  await fast(page)
  await expect.poll(() => numberIn(page, 'height'), { timeout: 30_000 }).toBeGreaterThan(20)
  await expect(read(page, 'gear')).toHaveText('올림')
  await expect(read(page, 'next')).toContainText('이륙 후 직진')
  await button(page, '조종 인수 (H)').click()
  await expect(read(page, 'mode')).toHaveText('자세 안정')
  await expect(button(page, '조종 인수 (H)')).toBeHidden()
  await button(page, '정지 (P)').click()
  await button(page, '시험 비행 끝내기').click()
  await expect(credits(page)).toHaveText('3,000 CR')
  await button(page, '비행 일지').click()
  await expect(page.locator('main')).toContainText('아직')
  expect(outside).toEqual([])
})

test('조종석: 스위치, 레버, 노브를 마우스로 조작하면 계기가 같은 결과를 보인다', async ({ page }) => {
  await trial(page)
  // 스위치. 지상에서는 접지 않고 이유를 알린다.
  await click(page, 'GEAR')
  await expect(page.locator('.sim-note')).toContainText('지상에서는 착륙 장치를 접을 수 없습니다')
  await expect(read(page, 'gear')).toHaveText('내림 고정')
  await click(page, 'FLAP')
  await expect(read(page, 'flap')).toHaveText('50%', { timeout: 5000 })
  await click(page, 'LIGHT')
  await expect(read(page, 'light')).toHaveText('어둡게')

  // 레버. 끄는 동안 희망값을 보여 주고 놓은 자리에 머문다.
  const lever = spot(page, 'POWER')
  await page.mouse.move(lever.x, lever.y)
  await page.mouse.down()
  await page.mouse.move(lever.x, lever.y - 40, { steps: 4 })
  await expect(page.locator('.sim-hint')).toContainText('희망')
  await page.mouse.up()
  await expect(page.locator('.sim-hint')).toBeHidden()
  await expect.poll(() => numberIn(page, 'power')).toBeGreaterThan(25)

  // 노브. 돌리면 선택값만, 누르면 유지 모드가 바뀐다.
  const knob = spot(page, 'HDG')
  await page.mouse.move(knob.x, knob.y)
  for (let i = 0; i < 5; i++) { await page.mouse.wheel(0, -100); await page.waitForTimeout(120) }
  await expect(read(page, 'hdg')).toHaveText('005° 꺼짐')
  // 한꺼번에 굴린 다섯 칸은 두 칸만 1도이고 나머지는 5도씩 넘어간다.
  await page.waitForTimeout(250)
  await page.mouse.wheel(0, -500)
  await expect(read(page, 'hdg')).toHaveText('020° 꺼짐')
  await page.mouse.click(knob.x, knob.y)
  await expect(read(page, 'hdg')).toHaveText('020° 유지 중')
  // 이름표와 선택값 위에서도 다이얼이 돌고 시야는 확대되지 않는다.
  const { SCREENS } = cockpitOf('hani12'), { u0, u1, v0, v1 } = SCREENS.MODE.rect, { width, height } = page.viewportSize()!
  const look = await read(page, 'look').textContent()
  await page.mouse.move((u0 + (u1 - u0) * 0.6) * width, (v0 + v1) / 2 * height)
  await page.mouse.wheel(0, -500)
  await expect(read(page, 'alt')).toHaveText('600 m 꺼짐')
  await page.mouse.move(knob.x + 0.05 * width, knob.y)
  await page.mouse.wheel(0, 100)
  await expect(read(page, 'hdg')).toHaveText('019° 유지 중')
  await expect(read(page, 'look')).toHaveText(look!)
})

test('조종석: 0.4초 뒤 도움말, 둘러보기와 확대, 시선 복원, 지도 배율이 서로 섞이지 않는다', async ({ page }) => {
  await trial(page)
  const flap = spot(page, 'FLAP')
  await page.mouse.move(flap.x, flap.y)
  await expect(page.locator('.sim-hint')).toContainText('플랩')
  await expect(page.locator('.sim-hint')).toContainText('현재 0%')

  const home = await read(page, 'look').textContent()
  const map = spot(page, 'MAP')
  await page.mouse.move(map.x, map.y)
  await page.mouse.wheel(0, -400)
  await expect.poll(() => numberIn(page, 'map')).toBeGreaterThan(1.3)
  await expect(read(page, 'look')).toHaveText(home!)

  const zoomed = await read(page, 'map').textContent()
  await page.mouse.move(683, 180)
  await page.mouse.wheel(0, -400)
  await page.mouse.down({ button: 'right' })
  await page.mouse.move(500, 220, { steps: 4 })
  await page.mouse.up({ button: 'right' })
  await expect(read(page, 'look')).not.toHaveText(home!)
  await expect(read(page, 'map')).toHaveText(zoomed!)
  await page.keyboard.press('Home')
  await expect(read(page, 'look')).toHaveText(home!)
  await page.keyboard.press('KeyC')
  await expect(page.locator('.sim')).toHaveAttribute('data-place', 'outside')
  await expect(page.locator('.readings')).toBeVisible()
  // 도움말이 떠 있을 때 멈추면 함께 사라진다.
  await page.keyboard.press('KeyC')
  await page.mouse.move(flap.x, flap.y)
  await expect(page.locator('.sim-hint')).toContainText('플랩')
  await page.keyboard.press('KeyP')
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.locator('.sim-hint')).toBeHidden()
})

test('창 전환: 키와 레버를 잡은 채 떠나면 멈추고, 돌아와도 입력이 붙거나 계산이 둘이 되지 않는다', async ({ page }) => {
  await trial(page)
  const lever = spot(page, 'POWER')
  await page.keyboard.down('KeyW')
  await expect.poll(() => numberIn(page, 'power')).toBeGreaterThan(10)
  await page.keyboard.down('KeyD')
  await page.mouse.move(lever.x, lever.y)
  await page.mouse.down()
  await page.mouse.move(lever.x, lever.y - 20, { steps: 3 })
  await page.evaluate(() => dispatchEvent(new Event('blur')))
  await expect(page.getByRole('dialog')).toContainText('비행을 멈췄습니다')
  await expect(page.locator('.sim-hint')).toBeHidden()
  const power = await settledPower(page)
  const stopped = await read(page, 'time').textContent()
  await page.waitForTimeout(2500)
  expect(await read(page, 'time').textContent()).toBe(stopped)
  expect(page.workers()).toHaveLength(1)

  // 마우스와 키를 떼지 않은 채 돌아온다.
  await button(page, '계속 비행').press('Enter')
  await running(page)
  await page.mouse.move(lever.x, lever.y - 60, { steps: 3 })
  await page.waitForTimeout(1200)
  await samePower(page, power)
  expect(await read(page, 'time').textContent()).not.toBe(stopped)
  expect(page.workers()).toHaveLength(1)
  await page.mouse.up()
})

test('비행 계산이 멎으면 지연을 표시하고 2초 뒤 멈춰 마지막 시점에서 다시 연결한다', async ({ page }) => {
  await page.addInitScript(() => {
    const Real = Worker
    const w = window as unknown as { muted: boolean }
    window.Worker = class extends Real {
      set onmessage(f: (e: MessageEvent) => void) { super.onmessage = e => { if (!w.muted) f(e) } }
    } as typeof Worker
  })
  await trial(page)
  await page.keyboard.down('KeyW')
  await expect.poll(() => numberIn(page, 'groundspeed'), { timeout: 15_000 }).toBeGreaterThan(10)
  await page.keyboard.up('KeyW')
  const mute = (muted: boolean) => page.evaluate(m => { (window as unknown as { muted: boolean }).muted = m }, muted)
  // 2초를 넘기 전에 풀리면 멈추지 않고 이어진다.
  await mute(true)
  await expect(read(page, 'alert')).toHaveText('자료 지연')
  await mute(false)
  await expect(read(page, 'alert')).toHaveText('')
  await page.waitForTimeout(1500)
  await expect(page.getByRole('dialog')).toBeHidden()

  const last = await read(page, 'time').textContent()
  await mute(true)
  await expect(page.getByRole('dialog')).toContainText('다시 연결했습니다', { timeout: 6000 })
  await mute(false)
  await expect.poll(() => page.workers().length).toBe(1)
  await button(page, '계속 비행').click()
  await expect(read(page, 'time')).not.toHaveText(last!)
  expect(await numberIn(page, 'groundspeed')).toBeGreaterThan(5)
})

// 화면 품질도 회차마다 바꿔 판정과 계산이 그리기 설정과 무관한지 함께 본다.
for (const who of PILOTS) for (const [fps, quality] of [[30, 'low'], [60, 'medium'], [120, 'high']] as const) {
  test(`Q06 ${fps} FPS로 60초를 재생하며 시점을 바꿔도 위치와 계기가 기록과 같다 (${who})`, async ({ page }) => {
    if (who === '이관한 조종사') await inherit(page)
    await page.addInitScript(q => localStorage.setItem('waypoint.settings', JSON.stringify({ quality: q })), quality)
    await trial(page)
    await expect(read(page, 'quality')).toHaveText(`${quality} 0`)
    await fast(page)
    await click(page, 'FLAP')
    await page.keyboard.down('KeyW')
    await expect(read(page, 'power')).toHaveText('100%')
    await page.keyboard.up('KeyW')
    await expect.poll(() => numberIn(page, 'airspeed'), { timeout: 20_000 }).toBeGreaterThan(155)
    await page.keyboard.down('ArrowDown')
    await expect.poll(() => numberIn(page, 'height'), { timeout: 10_000 }).toBeGreaterThan(3)
    await page.keyboard.up('ArrowDown')
    await click(page, 'GEAR')
    await expect.poll(() => numberIn(page, 'height'), { timeout: 20_000 }).toBeGreaterThan(40)
    await page.keyboard.down('ArrowRight')
    await page.waitForTimeout(500)
    await page.keyboard.up('ArrowRight')
    await expect.poll(async () => { const [m, s] = (await read(page, 'time').textContent())!.split(':').map(Number); return m * 60 + s }, { timeout: 20_000 }).toBeGreaterThanOrEqual(60)
    await button(page, '정지 (P)').click()
    const recorded = await read(page, 'heading').textContent()

    await page.evaluate(frameRate(fps))
    await button(page, '처음부터 기록 재생').click()
    await expect(page.locator('.sim-top')).toContainText('기록 재생')
    // 화면 주기를 바꾸기 전에 예약된 반복을 새 주기로 넘긴다.
    await page.waitForTimeout(1500)
    await page.keyboard.press('KeyC')
    await expect(page.locator('.sim')).toHaveAttribute('data-place', 'outside')
    await page.waitForTimeout(1500)
    await page.keyboard.press('KeyC')
    await expect(page.locator('.sim')).toHaveAttribute('data-place', 'cockpit')
    const result = page.getByRole('dialog')
    // 컴퓨터가 바쁘면 게임이 배속을 낮춘다. 1배속이면 60초 기록의 재생에 60초가 넘게 걸린다.
    await expect(result).toContainText('재생을 마쳤습니다', { timeout: 90_000 })
    await expect(result).toContainText('0.000 m')
    await expect(result).toContainText('모두 일치')
    await expect(read(page, 'heading')).toHaveText(recorded!)
    expect(page.workers()).toHaveLength(1)

    await button(page, '비행으로 돌아가기').click()
    await button(page, '계속 비행').click()
    await expect.poll(async () => { const [m, s] = (await read(page, 'time').textContent())!.split(':').map(Number); return m * 60 + s }).toBeGreaterThan(61)
  })
}

test('조종석 모델을 불러오지 못하면 외부 시점과 평면 계기로 비행한다', async ({ page }) => {
  await page.route('**/models/hani12-cockpit.glb', r => r.abort())
  await trial(page, '자세 안정', 'no-cockpit')
  await expect(page.locator('.sim')).toHaveAttribute('data-place', 'outside')
  const panel = page.getByRole('region', { name: '평면 계기' })
  await expect(panel).toBeVisible()
  await page.keyboard.press('KeyC')
  await expect(page.locator('.sim-note')).toContainText('조종석을 불러오지 못해')
  await expect(page.locator('.sim')).toHaveAttribute('data-place', 'outside')

  // 마우스 없이 초점만으로 같은 명령을 보낸다.
  const more = panel.getByRole('button', { name: '출력 늘리기' })
  await more.focus()
  for (let i = 0; i < 4; i++) await page.keyboard.press('Enter')
  await expect(panel.locator('[data-now=POWER]')).toContainText('20%')
  await panel.getByRole('group', { name: '착륙 장치' }).getByRole('button').press('Enter')
  await expect(page.locator('.sim-note')).toContainText('지상')
  await panel.getByRole('group', { name: '제동' }).getByRole('button').focus()
  await page.keyboard.down('Space')
  await expect(panel.locator('[data-now=BRAKE]')).toHaveText('100%')
  await page.keyboard.up('Space')
  await expect(panel.locator('[data-now=BRAKE]')).toHaveText('풀림')
})

test('3D를 쓸 수 없는 환경에서도 평면 계기로 비행한다', async ({ page }) => {
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      return type.startsWith('webgl') ? null : (real as (...a: unknown[]) => unknown).call(this, type, ...rest)
    } as typeof real
  })
  await trial(page, '입문', 'failed')
  await expect(page.getByRole('region', { name: '평면 계기' })).toBeVisible()
  await expect.poll(() => numberIn(page, 'airspeed'), { timeout: 15_000 }).toBeGreaterThan(20)
})

test('작은 화면에서는 평면 계기로 시작하고 넘치지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 640 })
  await trial(page)
  const panel = page.getByRole('region', { name: '평면 계기' })
  await expect(panel).toBeVisible()
  const box = (await panel.boundingBox())!
  expect(box.y).toBeGreaterThan(200)
  expect(Math.round(box.y + box.height)).toBeLessThanOrEqual(640)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await panel.getByRole('button', { name: '유지', exact: true }).first().click()
  await expect(panel.locator('[data-now=HDG]')).toContainText('작동 중')
  // 버튼을 마우스로 누른 뒤에도 Space는 그 버튼이 아니라 제동이다.
  await page.keyboard.down('Space')
  await expect(panel.locator('[data-now=BRAKE]')).toHaveText('100%')
  await expect(panel.locator('[data-now=HDG]')).toContainText('작동 중')
  await page.keyboard.up('Space')
  // 그림으로 그린 계기의 값은 화면 낭독기가 읽을 글자로도 남는다.
  await expect(page.getByRole('group', { name: '비행 정보' })).toContainText('대기속도')
  // 창을 더 줄여도 위쪽 정보와 버튼이 겹치지 않는다.
  await page.keyboard.press('KeyP')
  await button(page, '입문 보조에 조종 맡기기').click()
  await page.setViewportSize({ width: 800, height: 640 })
  await expect(button(page, '조종 인수 (H)')).toBeVisible()
  const [info, tools] = await Promise.all(['.sim-top', '.sim-tools'].map(async s => (await page.locator(s).boundingBox())!))
  expect(info.x + info.width <= tools.x || info.y + info.height <= tools.y || tools.y + tools.height <= info.y).toBe(true)
})

test('추락과 정지가 겹쳐도 끝난 이유를 보여 주고, 누르고 있던 제동 키가 버튼을 누르지 않는다', async ({ page }) => {
  // 끝났다는 응답이 도착하기 직전에 정지 키가 눌린 상황을 만든다.
  await page.addInitScript(() => {
    const Real = Worker
    let raced = false
    window.Worker = class extends Real {
      set onmessage(f: (e: MessageEvent) => void) { super.onmessage = e => { if (e.data.done && !raced) raced = dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP' })); f(e) } }
    } as typeof Worker
  })
  await trial(page, '직접 조종')
  await page.keyboard.down('KeyW')
  await expect(read(page, 'power')).toHaveText('100%', { timeout: 10_000 })
  await page.keyboard.up('KeyW')
  await fast(page)
  await expect.poll(() => numberIn(page, 'airspeed'), { timeout: 20_000, intervals: [50] }).toBeGreaterThan(170)
  // 급하게 당겨 꼬리가 활주로에 닿게 한다.
  await page.keyboard.down('Space')
  await page.keyboard.down('ArrowDown')
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('기체가 지면에 닿았습니다', { timeout: 20_000 })
  const time = await read(page, 'time').textContent()
  await page.keyboard.down('Space')
  await page.keyboard.up('Space')
  await page.waitForTimeout(300)
  await expect(dialog).toContainText('기체가 지면에 닿았습니다')
  await expect(read(page, 'time')).toHaveText(time!)
  await page.keyboard.up('ArrowDown')
  await page.keyboard.press('Space')
  await expect(dialog).toBeHidden()
})

test('첫 상태를 받기 전에 멈추고 재생을 눌러도 오류 없이 기다린다', async ({ page }) => {
  const errors: Error[] = []
  page.on('pageerror', e => errors.push(e))
  await page.addInitScript(() => {
    const Real = Worker
    window.Worker = class extends Real { set onmessage(_: Worker['onmessage']) { super.onmessage = null } } as typeof Worker
  })
  await trial(page, '입문')
  await page.keyboard.press('KeyP')
  await button(page, '처음부터 기록 재생').click()
  await expect(page.locator('.sim-note')).toContainText('준비')
  await button(page, '입문 보조에 조종 맡기기').click({ timeout: 1000 }).catch(() => {})
  await expect(page.getByRole('dialog')).toContainText('비행을 멈췄습니다')
  expect(errors).toEqual([])
})

test('기체의 외부 모델이 없으면 외부 시점에서 알린다', async ({ page }) => {
  await page.route('**/models/hani12-exterior.glb', r => r.abort())
  await trial(page)
  await page.keyboard.press('KeyC')
  await expect(page.locator('.sim-note')).toContainText('외부 모델을 불러오지 못했습니다')
})

test('게임패드로 같은 명령을 보내고, 연결이 끊기면 입력을 놓고 멈춘다', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { pad: { axes: number[]; buttons: number[] } | null }
    w.pad = null
    navigator.getGamepads = () => [w.pad && { connected: true, mapping: 'standard', axes: w.pad.axes, buttons: w.pad.buttons.map(value => ({ value, pressed: value > 0.5, touched: value > 0 })) } as unknown as Gamepad]
  })
  const pad = (buttons: Record<number, number>) => page.evaluate(b => {
    (window as unknown as { pad: unknown }).pad = { axes: [0, 0, 0, 0], buttons: Array.from({ length: 16 }, (_, i) => (b as Record<number, number>)[i] ?? 0) }
  }, buttons)
  await trial(page)
  await pad({ 2: 1 })
  await expect(read(page, 'flap')).toHaveText('50%', { timeout: 5000 })
  await pad({ 7: 1 })
  await expect.poll(() => numberIn(page, 'power')).toBeGreaterThan(20)
  await page.evaluate(() => { (window as unknown as { pad: null }).pad = null })
  await expect(page.getByRole('dialog')).toContainText('비행을 멈췄습니다')
  await expect(page.getByRole('alert').filter({ hasText: '게임패드' })).toContainText('키보드로 계속할 수 있습니다')
  const power = await settledPower(page)
  await button(page, '계속 비행').click()
  await page.waitForTimeout(700)
  await samePower(page, power)
})

test('소유한 하늬 12의 자유비행은 기체 기록을 바꾸지 않고, 다른 창이 끝내면 잠긴다', async ({ page, context }) => {
  await page.goto('/')
  await button(page, '저장 관리').click()
  await page.getByLabel('파일 가져오기').setInputFiles(LEGACY)
  await expect(credits(page)).toHaveText('1,000 CR')
  await page.keyboard.press('Escape')
  await button(page, '격납고').click()
  const facts = await page.locator('.detail .facts').textContent()
  await button(page, '자유비행').click()
  await button(page, '비행 시작').click()
  await expect(read(page, 'mode')).toContainText('입문 보조')
  await button(page, '정지 (P)').click()
  await button(page, '격납고로 복귀').click()
  await expect(page.locator('.detail .facts')).toHaveText(facts!)
  await expect(credits(page)).toHaveText('1,000 CR')

  await button(page, '자유비행').click()
  await button(page, '비행 시작').click()
  await expect(read(page, 'mode')).toContainText('입문 보조')
  const other = await context.newPage()
  await other.goto('/')
  await button(other, '자유비행 끝내기').click()
  await expect(page.getByRole('dialog')).toContainText('다른 창에서 조종하고 있습니다')
  await button(page, '격납고로 복귀').click()
  await expect(page.locator('.detail .facts')).toHaveText(facts!)
})
