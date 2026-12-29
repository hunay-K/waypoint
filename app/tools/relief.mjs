// 구호 거점이 있는 가상의 섬. 실제 장소의 지형, 영상, 시설 자료를 쓰지 않고 식으로만 만든다.
import { AIRPORTS } from './airports.mjs'

const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t) }
const mix = (a, b, t) => a + (b - a) * t
const hash = (x, y, seed) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1274126177) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296 }
const noise = (x, y, seed) => { const [i, j] = [Math.floor(x), Math.floor(y)], [s, t] = [x - i, y - j].map(v => v * v * (3 - 2 * v)); return mix(mix(hash(i, j, seed), hash(i + 1, j, seed), s), mix(hash(i, j + 1, seed), hash(i + 1, j + 1, seed), s), t) }
const fbm = (x, y, seed, octaves = 5) => { let [sum, k, all] = [0, 1, 0]; for (let i = 0; i < octaves; i++) { sum += k * noise(x * 2 ** i, y * 2 ** i, seed + i); all += k; k /= 2 } return sum / all }

/** 섬마다 다른 씨앗, 크기(km), 높이와 땅의 색 [평지, 밭, 산, 바위, 해안] */
const ISLANDS = {
  'relief-ua': { seed: 11, center: [-18, 46], size: [66, 44], topM: 780, colors: [[96, 116, 62], [168, 152, 84], [58, 84, 48], [128, 124, 112], [178, 170, 138]] },
  'relief-sd': { seed: 23, center: [-7, -2.1], size: [80, 48], topM: 620, colors: [[158, 134, 88], [122, 124, 70], [136, 108, 72], [150, 122, 92], [204, 184, 140]] },
  'relief-gaza': { seed: 37, center: [-23.8, 30.4], size: [74, 46], topM: 700, colors: [[140, 132, 90], [104, 118, 66], [112, 108, 76], [156, 146, 124], [212, 198, 158]] },
}
export const isRelief = id => id in ISLANDS

export function island(id) {
  const { seed, center, size, topM, colors } = ISLANDS[id], k = 111.32 * Math.cos(center[1] * Math.PI / 180)
  const km = (lon, lat) => [(lon - center[0]) * k, (lat - center[1]) * 111]
  const bases = AIRPORTS.filter(a => a.region === id).map((a, i) => ({ at: km(...a.at), heightM: 34 + i * 21 }))
  /** 0보다 크면 땅이고, 클수록 안쪽이다. */
  const inland = (x, y) => {
    const near = Math.min(...bases.map(b => Math.hypot(x - b.at[0], y - b.at[1])))
    return Math.max(1 - (x / size[0]) ** 2 - (y / size[1]) ** 2 + 1.1 * (fbm(x / 26, y / 26, seed) - 0.5) - 0.12, 0.22 * (1 - near / 13))
  }
  const heightAt = (lon, lat) => {
    const [x, y] = km(lon, lat), m = inland(x, y)
    if (m <= 0) return 0
    const hills = fbm(x / 14, y / 14, seed + 40), ridge = 1 - Math.abs(2 * fbm(x / 22, y / 22, seed + 70, 4) - 1)
    let h = 2 + 34 * smooth(0, 0.12, m) + topM * smooth(0.1, 0.75, m) * (0.25 * hills + 0.75 * ridge ** 3)
    // 활주로 둘레는 평평한 들이다.
    for (const b of bases) h = mix(b.heightM * smooth(0, 0.03, m) + 1 + 5 * (hills - 0.5), h, smooth(3.5, 13, Math.hypot(x - b.at[0], y - b.at[1])))
    return Math.max(0.6, h)
  }
  const paint = ([west, south, east, north], w, h) => {
    const out = Buffer.alloc(w * h * 4), kmPerPixel = (north - south) * 111 / h
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const lon = mix(west, east, (i + 0.5) / w), lat = mix(north, south, (j + 0.5) / h), [x, y] = km(lon, lat), m = inland(x, y), at = (j * w + i) * 4
      if (m <= -0.05) continue
      if (m <= 0) { const t = 1 + m / 0.05; out.set([mix(20, 74, t), mix(66, 146, t), mix(92, 150, t), 255 * smooth(0, 0.5, t)], at); continue }
      const high = heightAt(lon, lat) / topM, rough = fbm(x * 2.2, y * 2.2, seed + 90, 6)
      // 들은 기울어진 네모 밭으로 나뉜다. 화소가 밭보다 크면 평균색만 남긴다.
      const [u, v] = [(x * 0.94 + y * 0.34) / 0.42, (y * 0.94 - x * 0.34) / 0.29], plot = kmPerPixel > 0.25 ? 0.5 : hash(Math.floor(u), Math.floor(v), seed + 7)
      const farm = smooth(0.42, 0.62, fbm(x / 7, y / 7, seed + 55)) * (1 - smooth(0.12, 0.3, high))
      let c = colors[0].map((a, n) => mix(a, colors[1][n], farm * plot))
      c = c.map((a, n) => mix(a, colors[2][n], smooth(0.12, 0.34, high)))
      c = c.map((a, n) => mix(a, colors[3][n], smooth(0.5, 0.85, high + (rough - 0.5) * 0.4)))
      c = c.map((a, n) => mix(colors[4][n], a, smooth(0.004, 0.03, m)))
      const shade = 0.78 + 0.44 * rough
      out.set([...c.map(a => Math.min(255, a * shade * 0.8)), 255], at)
    }
    return out
  }
  return { heightAt, paint, bounds: [center[0] - size[0] * 1.45 / k, center[1] - size[1] * 1.55 / 111, center[0] + size[0] * 1.45 / k, center[1] + size[1] * 1.55 / 111].map(v => Math.round(v * 20) / 20) }
}

/** 활주로 하나와 나란한 유도로, 주기장 여덟 곳, 건물이 있는 거점. OSM 자료와 같은 모양으로 돌려준다. */
export function reliefAirport({ at: [lon, lat], main }) {
  const deg = +main.slice(0, 2) * 10 * Math.PI / 180, L = 2400, k = 111320 * Math.cos(lat * Math.PI / 180)
  // 활주로 가운데에서 앞으로 a, 오른쪽으로 r 떨어진 점
  const p = (a, r) => { const e = Math.sin(deg) * a + Math.cos(deg) * r, n = Math.cos(deg) * a - Math.sin(deg) * r; return [+(lon + e / k).toFixed(7), +(lat + n / 110950).toFixed(7)] }
  let n = 0
  const make = (kind, line, extra = {}) => ({ id: `made/${++n}`, kind, ...extra, line })
  const cross = [-L / 2 + 20, -600, 0, 600, L / 2 - 20], stands = Array.from({ length: 8 }, (_, i) => -280 + i * 80), way = 190
  return {
    source: '절차 생성 (가상 거점)', timestamp: 'synthetic', license: '이 프로젝트에서 만든 가상의 배치',
    elements: [
      make('runway', [p(-L / 2, 0), ...cross.map(a => p(a, 0)), p(L / 2, 0)], { ref: main, widthM: 45 }),
      make('taxiway', [...new Set([...cross, ...stands])].sort((a, b) => a - b).map(a => p(a, way))),
      ...cross.map(a => make('taxiway', [p(a, 0), p(a, 30), p(a, way - 30), p(a, way)])),
      ...stands.map((a, i) => make('parking_position', [p(a, way + 95), p(a, way + 40), p(a, way)], { ref: `${i + 1}` })),
      make('apron', [[-340, way + 30], [340, way + 30], [340, way + 125], [-340, way + 125], [-340, way + 30]].map(q => p(...q))),
      make('terminal', [[-90, way + 150], [90, way + 150], [90, way + 185], [-90, way + 185], [-90, way + 150]].map(q => p(...q)), { levels: 1 }),
      ...[-300, -200, 170, 270].map(a => make('hangar', [[a, way + 150], [a + 60, way + 150], [a + 60, way + 190], [a, way + 190], [a, way + 150]].map(q => p(...q)))),
    ],
  }
}
