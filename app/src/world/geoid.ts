import source from './geoid.json' with { type: 'json' }

const grids = source.grids.map(g => ({ ...g, east: g.west + (g.valuesM[0].length - 1) * g.stepDeg, south: g.north - (g.valuesM.length - 1) * g.stepDeg }))
type Grid = (typeof grids)[number]
/** 상세 격자의 가장자리에서 성긴 격자로 옮겨 가는 폭 */
const EDGE_DEG = 0.25

function read({ west, north, stepDeg, valuesM }: Grid, lonDeg: number, latDeg: number) {
  const clampTo = (v: number, count: number) => Math.min(count - 1.000001, Math.max(0, v))
  const x = clampTo((lonDeg - west) / stepDeg, valuesM[0].length), y = clampTo((north - latDeg) / stepDeg, valuesM.length)
  const [i, j] = [Math.floor(x), Math.floor(y)], [s, t] = [x - i, y - j], [a, b] = [valuesM[j], valuesM[j + 1]]
  return (a[i] + (a[i + 1] - a[i]) * s) * (1 - t) + (b[i] + (b[i + 1] - b[i]) * s) * t
}
/** 지오이드고 N(m). 타원체고 h = 정표고 H + N. 상세 구역 밖에서는 성긴 전 지구 격자를 쓴다. */
export function geoidAt(lonDeg: number, latDeg: number) {
  const world = grids.at(-1)!
  for (const g of grids.slice(0, -1)) {
    const inside = Math.min(lonDeg - g.west, g.east - lonDeg, latDeg - g.south, g.north - latDeg)
    if (inside < 0) continue
    const value = read(g, lonDeg, latDeg)
    return inside >= EDGE_DEG ? value : value * inside / EDGE_DEG + read(world, lonDeg, latDeg) * (1 - inside / EDGE_DEG)
  }
  return read(world, lonDeg, latDeg)
}
