import { readFileSync, readdirSync } from 'node:fs'
import { expect, test } from 'vitest'
import { MADE_HERE, SHORT_CREDIT, SOURCES } from '../src/world/sources'

const dir = new URL('../src/world/', import.meta.url), json = (f: string) => JSON.parse(readFileSync(new URL(f, dir), 'utf8'))
const heights = readdirSync(dir).filter(f => f.endsWith('.json') && !f.endsWith('-imagery.json') && f !== 'geoid.json')

test('앱에 실린 지형과 영상의 공급자가 모두 출처 목록에 있다', () => {
  expect(heights).toHaveLength(10)
  const listed = (text: string) => text.startsWith('절차 생성한 가상의 섬') ? MADE_HERE.includes('가상의 섬') : SOURCES.some(s => text.includes(s.name) || text.includes(s.credit))
  for (const f of heights) expect(listed(json(f).source), f).toBe(true)
  for (const f of heights.filter(f => f !== 'earth.json')) expect(listed(json(f.replace('.json', '-imagery.json')).credit), f).toBe(true)
  // CesiumJS에 든 바탕 영상은 더 쓰지 않는다.
  expect(SOURCES.map(s => s.name)).not.toContain('Natural Earth II')
})
test('늘 보이는 표기에 지형, 영상, 공항 자료의 이름이 들어 있다', () => {
  for (const name of ['Copernicus', 'Sentinel', 'ETOPO', 'Blue Marble', 'OpenStreetMap']) expect(SHORT_CREDIT).toContain(name)
})
