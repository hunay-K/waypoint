import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { parseSaveFile } from '../src/storage/saveFile'
import { duration } from '../src/ui/text'
import { buyFirstAircraft, flyLeg, newCareer } from './helpers'

const legacy = JSON.parse(readFileSync(new URL('../../spec/legacy-save.json', import.meta.url), 'utf8'))
const parse = (value: unknown) => parseSaveFile(JSON.stringify(value))

describe('시제품 저장 검사', () => {
  test('예시 저장을 받아들인다', () => {
    expect(parse(legacy)).toMatchObject({ version: 1, value: { credits: 1000, base: 0, owned: [0] } })
  })

  test.each<[string, object]>([
    ['버전', { version: 3 }],
    ['음수 잔액', { credits: -1 }],
    ['소수 잔액', { credits: 0.5 }],
    ['안전 범위를 넘는 잔액', { credits: 2 ** 60 }],
    ['문자열 XP', { xp: '220' }],
    ['없는 거점', { base: 9 }],
    ['없는 기체', { owned: [6] }],
    ['중복 기체', { owned: [0, 0] }],
    ['보관 한도 초과', { owned: [0, 1, 2, 3] }],
    ['거점 없는 기체', { base: null }],
    ['깨진 일지', { log: [{ id: 1, i: 99 }] }],
  ])('%s 오류를 거부한다', (_name, patch) => {
    expect(() => parse({ ...legacy, ...patch })).toThrow()
  })

  test('허용하지 않은 필드는 복사하지 않는다', () => {
    const { value } = parse({ ...legacy, admin: true, log: [{ ...legacy.log[0], html: '<b>' }] })
    expect(JSON.stringify(value)).not.toMatch(/admin|html/)
  })
})

describe('본편 저장 검사', () => {
  const good = async () => {
    const { career, id } = await newCareer()
    await buyFirstAircraft(career, id)
    return JSON.parse(await career.exportSave(id))
  }

  test('정상 파일을 받아들이고 모르는 필드는 버린다', async () => {
    const file = await good()
    file.pilot.admin = true
    file.contracts[0].legs[0].script = 'x'
    const parsed = parse(file)
    expect(parsed.version).toBe(2)
    expect(JSON.stringify(parsed.value)).not.toMatch(/admin|script/)
  })

  test.each<[string, (file: any) => void]>([
    ['음수 잔액', f => { f.pilot.credits = -5 }],
    ['없는 공항', f => { f.pilot.airportId = 'atlantis' }],
    ['다른 사람의 기체', f => { f.airframes[0].pilotId = 'other' }],
    ['연료 용량 초과', f => { f.airframes[0].fuelKg = 601 }],
    ['중복 영수증', f => { f.receipts.push(f.receipts[0]) }],
    ['계약 없는 영수증', f => { f.receipts[0].key[1] = 'ghost' }],
    ['중복 기종', f => { f.airframes.push({ ...f.airframes[0], id: 'copy' }) }],
    ['없는 진행 계약', f => { f.pilot.activeContractId = 'ghost' }],
    ['종료된 계약을 진행 중으로 표시', f => { f.pilot.activeContractId = f.contracts[0].id }],
    ['격납고 없이 기체만 있음', f => { f.hangar = null; f.pilot.hangarId = null }],
  ])('%s 오류를 거부한다', async (_name, damage) => {
    const file = await good()
    damage(file)
    expect(() => parse(file)).toThrow()
  })

  test.each<[string, (file: any) => void]>([
    ['이미 지급한 구간이 정산 대기', f => { f.receipts.push({ ...f.receipts[0], key: [f.pilot.id, 'live', 'leg-1'] }) }],
    ['영수증 없이 지나간 구간', f => { f.contracts.find((c: any) => c.id !== 'live').status = 'settled'; f.receipts.shift() }],
    ['실제 지역 의뢰의 오로라 도착', f => { f.contracts.find((c: any) => c.id === 'live').legs[0].to = 'aurora' }],
    ['용량을 넘는 도착 연료', f => { f.contracts.find((c: any) => c.id === 'live').evidence.fuelKg = 601 }],
    ['실제 지역의 훈련 의뢰', f => { const c = f.contracts.find((c: any) => c.id === 'live'); Object.assign(c, { kind: 'light', aircraft: 'atlasB' }); c.legs[0].goalIds.push('goal-3') }],
    ['오로라의 여객 의뢰', f => { const c = f.contracts.find((c: any) => c.id === 'live'); c.world = 'aurora'; Object.assign(c.legs[0], { from: 'aurora', to: 'aurora' }) }],
    ['의뢰와 다른 기종', f => { f.contracts.find((c: any) => c.id === 'live').aircraft = 'vectorF' }],
    ['다른 지역으로 가는 노선', f => { f.contracts.find((c: any) => c.id === 'live').legs[0].to = 'nice' }],
    ['제자리로 돌아오는 구간', f => { f.contracts.find((c: any) => c.id === 'live').legs[0].to = 'gimpo' }],
    ['이어지지 않는 구간', f => { const { legs } = f.contracts.find((c: any) => c.id === 'live'); legs.push({ ...legs[0], id: 'leg-2' }) }],
    ['의뢰와 다른 목표 수', f => { f.contracts.find((c: any) => c.id === 'live').legs[0].goalIds.pop() }],
  ])('진행 중 저장에서 %s 상태를 거부한다', async (_name, damage) => {
    const { career, id } = await newCareer()
    await buyFirstAircraft(career, id)
    await career.accept(id, 'live', 'pax:gimpo>jeju', { kind: 'rental' })
    await flyLeg(career, id)
    const file = JSON.parse(await career.exportSave(id))
    expect(parse(file).version).toBe(2)
    damage(file)
    expect(() => parse(file)).toThrow()
  })
})

test('시간 표시는 60초를 분으로 올린다', () => {
  expect([59.4, 59.6, 119.6, 79].map(duration)).toEqual(['59초', '1분 0초', '2분 0초', '1분 19초'])
})
