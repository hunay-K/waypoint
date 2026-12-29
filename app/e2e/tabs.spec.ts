import { expect, test } from '@playwright/test'
import { acceptOffer, button, credits, departShort, fly, inherit, open, PILOTS, setFastest } from './helpers'

for (const who of PILOTS) test(`Q02 실시간으로 비행한 뒤 두 탭에서 동시에 정산해도 한 번만 지급한다 (${who})`, async ({ context, page: a }) => {
  const moved = who === '이관한 조종사', balance = moved ? '4,000 CR' : '6,000 CR'
  if (moved) await inherit(a)
  else await a.goto('/')
  await acceptOffer(a, /여객 운송 편도/)
  await departShort(a)
  await setFastest(a)
  await expect(button(a, '운임 받기')).toBeVisible({ timeout: 60_000 })
  const b = await context.newPage()
  // 탭 사이 알림이 실패한 상황. 화면이 낡아도 DB의 유일 키가 중복 지급을 막아야 한다.
  await b.addInitScript(() => { BroadcastChannel.prototype.addEventListener = () => {} })
  await b.goto('/')
  await expect(button(b, '운임 받기')).toBeVisible()
  const at = Date.now() + 700
  await Promise.all([a, b].map(p => p.evaluate(at => {
    const pay = [...document.querySelectorAll('button')].find(x => x.textContent === '운임 받기')!
    setTimeout(() => pay.click(), at - Date.now())
  }, at)))
  for (const p of [a, b]) await expect(credits(p)).toHaveText(balance)
  const headings = await Promise.all([a, b].map(p => p.locator('h1').textContent()))
  expect(headings).toContain('3,000 CR을 받았습니다')
  for (const p of [a, b]) {
    await p.reload()
    await expect(credits(p)).toHaveText(balance)
    await button(p, '비행 일지').click()
    await expect(p.locator('tbody tr')).toHaveCount(moved ? 5 : 1)
  }
})

test('다른 탭이 비행을 이어받으면 먼저 비행하던 탭의 조종을 잠근다', async ({ context, page: a }) => {
  await open(a)
  await acceptOffer(a, /여객 운송 편도/)
  await departShort(a)
  await expect(a.locator('[data-hud=rate]')).toHaveText('1배속')
  const b = await context.newPage()
  await b.goto('/')
  await expect(b.getByText('그 창의 조종은 잠깁니다')).toBeVisible()
  await button(b, '이어서 비행').click()
  await expect(b.locator('[data-hud=rate]')).toHaveText('1배속')
  await expect(a.getByRole('heading', { name: '다른 창에서 조종하고 있습니다' })).toBeVisible()
  await button(a, '게시판으로').click()
  await expect(button(a, '이어서 비행')).toBeVisible()
})

test('비행 중 다른 탭에서 새 조종사를 만들어도 이 탭의 운임을 받을 수 있다', async ({ context, page: a }) => {
  await open(a)
  await acceptOffer(a, /여객 운송 편도/)
  await departShort(a)
  await expect(a.locator('[data-hud=rate]')).toHaveText('1배속')
  const b = await context.newPage()
  await b.goto('/')
  await button(b, '저장 관리').click()
  await button(b, '새 조종사로 시작').click()
  await expect(button(b, '의뢰 수락')).toBeVisible()
  await button(b, '저장 관리').click()
  await expect(b.getByRole('dialog')).toContainText('운항 진행 중')
  await fly(a)
  await button(a, '운임 받기').click()
  await expect(credits(a)).toHaveText('6,000 CR')
  await expect(credits(b)).toHaveText('3,000 CR')

  // 결과 화면에서 조종사를 바꾸면 이전 조종사의 결과를 남기지 않는다.
  await button(a, '저장 관리').click()
  await button(a, '새 조종사로 시작').click()
  await expect(a.getByRole('heading', { name: '운항 의뢰' })).toBeVisible()
  await expect(credits(a)).toHaveText('3,000 CR')
})
