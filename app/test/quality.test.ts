import { describe, expect, it } from 'vitest'
import { createGovernor, ladder } from '../src/render/quality'
import { createLagWatch, createTickClock } from '../src/sim/clock'

describe('화면 품질 단계', () => {
  it('그림자, 구름, 먼 건물, 해상도 순서로 줄인다', () => {
    const high = ladder('high')
    expect(high[0]).toMatchObject({ shadows: true, fineClouds: true, resolution: 1 })
    const change = high.slice(1).map((q, i) => Object.keys(q).filter(k => q[k as keyof typeof q] !== high[i][k as keyof typeof q]))
    expect(change).toEqual([['shadows'], ['fineClouds'], ['buildingsKm'], ['resolution'], ['resolution']])
    expect(high.at(-1)!.resolution).toBe(0.5)
  })
  it('낮은 품질은 줄일 것이 해상도뿐이고, 중간은 그림자와 해상도다', () => {
    expect(ladder('low').length).toBe(3)
    expect(ladder('medium').length).toBe(4)
    expect(ladder('low')[0]).toMatchObject({ shadows: false, fineClouds: false, buildingsKm: 0 })
    expect(ladder('medium')[0]).toMatchObject({ shadows: true, fineClouds: false })
    expect(ladder('medium')[0].buildingsKm).toBeGreaterThan(0)
    expect(ladder('high')[0].buildingsKm).toBeGreaterThan(ladder('medium')[0].buildingsKm)
  })
})

describe('자동 품질 조절', () => {
  /** seconds초 동안 같은 간격으로 그린다. */
  const run = (g: ReturnType<typeof createGovernor>, frameMs: number, seconds: number) => { for (let t = 0; t < seconds * 1000; t += frameMs) g.frame(frameMs) }

  it('5초 동안 목표에 못 미치면 한 단계 낮추고, 4초로는 낮추지 않는다', () => {
    const g = createGovernor(4)
    run(g, 40, 4)
    expect(g.step).toBe(0)
    run(g, 40, 1.2)
    expect(g.step).toBe(1)
    run(g, 40, 5.2)
    expect(g.step).toBe(2)
  })
  it('느린 초가 이어지지 않으면 낮추지 않는다', () => {
    const g = createGovernor(4)
    for (let i = 0; i < 10; i++) { run(g, 40, 3); run(g, 20, 1.1) }
    expect(g.step).toBe(0)
  })
  it('30초 동안 넉넉하면 한 단계 되돌리고, 목표만 겨우 맞추면 그대로 둔다', () => {
    const g = createGovernor(4)
    run(g, 40, 5.2)
    run(g, 30, 60)
    expect(g.step).toBe(1)
    run(g, 16.7, 29)
    expect(g.step).toBe(1)
    run(g, 16.7, 2)
    expect(g.step).toBe(0)
  })
  it('되돌리자마자 다시 느려지면 그 단계에 머물러 화면이 오르내리지 않는다', () => {
    const g = createGovernor(4)
    run(g, 40, 5.2)
    run(g, 16.7, 31)
    expect(g.step).toBe(0)
    // 빠른 간격이 섞인 1초를 지난 뒤부터 센다.
    run(g, 40, 6.2)
    expect(g.step).toBe(1)
    run(g, 16.7, 120)
    expect(g.step).toBe(1)
  })
  it('화면이 30 FPS로 제한된 PC에서는 목표를 채운 것으로 보고 낮추지 않는다', () => {
    const g = createGovernor(4)
    run(g, 33.4, 60)
    expect(g.step).toBe(0)
  })
  it('되돌린 뒤 1분 안에 다시 느려져도 오르내림을 되풀이하지 않는다', () => {
    const g = createGovernor(4)
    run(g, 40, 5.2)
    let raised = 0
    for (let i = 0; i < 6; i++) { run(g, 16.7, 40); raised += Number(g.step === 0); run(g, 40, 6.2) }
    expect(raised).toBe(1)
  })
  it('마지막 단계보다 낮추지 않고, 화면이 멈췄던 긴 간격은 세지 않는다', () => {
    const g = createGovernor(2)
    run(g, 40, 60)
    expect(g.step).toBe(1)
    const calm = createGovernor(2)
    for (let i = 0; i < 20; i++) { run(calm, 16.7, 0.5); calm.frame(3000) }
    expect(calm.step).toBe(0)
  })
})

describe('밀린 계산', () => {
  it('시계는 버린 시간을 알린다', () => {
    const clock = createTickClock()
    clock.advance(16.7, 4)
    expect(clock.lost).toBe(0)
    clock.advance(500, 1)
    // 30틱 가운데 한 묶음의 한도와 다음으로 넘기는 한 틱을 뺀 만큼을 버렸다.
    expect(Math.round(clock.lost)).toBe(21)
  })
  it('2초 이어서 10% 넘게 버리면 밀렸다고 하고, 한 번의 멈춤은 넘긴다', () => {
    const steady = createLagWatch()
    let behind = false
    for (let t = 0; t <= 5000; t += 100) behind ||= steady.note(24, t === 1000 ? 20 : 0, t)
    expect(behind).toBe(false)
    const slow = createLagWatch(), at: number[] = []
    for (let t = 0; t <= 5000; t += 100) if (slow.note(24, 6, t)) at.push(t)
    expect(at[0]).toBeGreaterThanOrEqual(2000)
    expect(at[0]).toBeLessThan(2300)
    // 알린 뒤에는 처음부터 다시 잰다.
    expect(at[1] - at[0]).toBeGreaterThanOrEqual(2000)
  })
})
