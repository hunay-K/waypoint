// OpenStreetMap의 공항 원본을 공항 도구가 읽는 모양으로 줄인다. 결과는 tools/sources/osm-<id>.json이다(ODbL 1.0).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { AGENT, cached } from './geo.mjs'

const file = id => new URL(`sources/osm-${id}.json`, import.meta.url)
/** 받아 둔 파일이 있으면 그대로 쓴다. box는 [남, 서, 북, 동]이다. */
export async function osmAirport(id, box) {
  if (existsSync(file(id))) return JSON.parse(readFileSync(file(id), 'utf8'))
  const area = box.join(','), query = `[out:json][timeout:60];(way["aeroway"](${area});relation["aeroway"](${area});node["aeroway"~"parking_position|holding_position|gate"](${area}););out geom;`
  const raw = JSON.parse(new TextDecoder().decode(await cached(`overpass-${id}.json`, Uint8Array, async () => {
    const r = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: 'data=' + encodeURIComponent(query), headers: { 'content-type': 'application/x-www-form-urlencoded', ...AGENT } })
    if (!r.ok) throw new Error(`Overpass ${r.status}`)
    return new Uint8Array(await r.arrayBuffer())
  })))
  const kinds = { runway: 'runway', taxiway: 'taxiway', taxilane: 'taxiway', parking_position: 'parking_position', apron: 'apron', terminal: 'terminal', hangar: 'hangar' }
  const points = g => g.map(p => [p.lon, p.lat])
  const elements = raw.elements.flatMap(e => {
    const kind = kinds[e.tags.aeroway], { name, width } = e.tags
    // 활주로 이름은 작은 번호를 앞에 적는다.
    const ref = kind === 'runway' ? e.tags.ref?.split('/').sort().join('/') : e.tags.ref
    // 이름 없는 활주로 조각은 끝의 안전 구역이다.
    if (!kind || (kind === 'runway' && (!/^\d\d[LRC]?\/\d\d[LRC]?$/.test(ref ?? '') || e.type !== 'way'))) return []
    const line = e.type === 'node' ? [[e.lon, e.lat]] : e.type === 'way' ? points(e.geometry) : ring((e.members ?? []).filter(m => m.role === 'outer' && m.geometry).map(m => points(m.geometry)))
    if (!line) return []
    return [{ id: `${e.type}/${e.id}`, kind, ...(ref ? { ref } : {}), ...(name && kind === 'terminal' ? { name } : {}), ...(kind === 'terminal' && +e.tags['building:levels'] ? { levels: +e.tags['building:levels'] } : {}), ...(kind === 'runway' ? { widthM: parseFloat(width) || 45 } : {}), line }]
  })
  const source = { source: 'OpenStreetMap (Overpass API)', timestamp: raw.osm3s.timestamp_osm_base, license: 'ODbL 1.0, © OpenStreetMap contributors, https://www.openstreetmap.org/copyright', elements: joinRunways(elements) }
  writeFileSync(file(id), JSON.stringify({ ...source, elements: 0 }, null, 1).replace(' "elements": 0', ` "elements": [\n${source.elements.map(e => '  ' + JSON.stringify(e)).join(',\n')}\n ]`) + '\n')
  return source
}

/** 같은 이름의 활주로 조각을 한 줄로 잇는다. */
function joinRunways(elements) {
  const parts = Map.groupBy(elements.filter(e => e.kind === 'runway'), e => e.ref)
  const joined = [...parts.values()].map(list => {
    const all = list.flatMap(e => e.line), gap = (p, q) => Math.hypot((p[0] - q[0]) * Math.cos(p[1] * Math.PI / 180), p[1] - q[1])
    let ends = [all[0], all[0]]
    for (const p of all) for (const q of all) if (gap(p, q) > gap(...ends)) ends = [p, q]
    return { ...list.reduce((a, b) => a.line.length > b.line.length ? a : b), line: all.sort((p, q) => gap(ends[0], p) - gap(ends[0], q)) }
  })
  return [...joined, ...elements.filter(e => e.kind !== 'runway')]
}
/** 끝이 맞닿는 선들을 이어 둘레 하나로 만든다. */
function ring(lines) {
  if (!lines.length) return null
  const same = (p, q) => p[0] === q[0] && p[1] === q[1], rest = lines.slice(1), out = [...lines[0]]
  while (rest.length && !same(out[0], out.at(-1))) {
    const i = rest.findIndex(l => same(l[0], out.at(-1)) || same(l.at(-1), out.at(-1)))
    if (i < 0) return null
    const [l] = rest.splice(i, 1)
    out.push(...(same(l[0], out.at(-1)) ? l : l.toReversed()).slice(1))
  }
  return same(out[0], out.at(-1)) ? out : null
}
