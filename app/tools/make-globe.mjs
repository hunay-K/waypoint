// 지구 전체의 저해상도 높이와 영상을 만든다. 상세 구역 밖을 나는 자유비행과 지도 화면이 쓴다.
// 실행: npm run globe [heights|imagery]   인자가 없으면 모두 만든다.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import sharp from 'sharp'
import { AGENT, cached, each, mix } from './geo.mjs'

const OUT = new URL('../public/world/earth/', import.meta.url)
const stages = process.argv.slice(2), wanted = name => !stages.length || stages.includes(name)
const write = (path, data) => { const url = new URL(path, OUT); mkdirSync(new URL('./', url), { recursive: true }); writeFileSync(url, data) }
/** 비행 계산이 쓰는 단계. 점 간격은 적도에서 약 4.9km다. */
const CONTACT = 6

if (wanted('heights')) {
  // ETOPO 2022의 15초 격자를 열 칸마다 하나씩 읽는다. 값은 평균 해면 기준의 지표 높이(m)이고 바다는 음수다.
  const W = 8640, H = 4320, STEP = 360 / W, BANDS = 8, all = new Float32Array(W * H)
  await each(Array.from({ length: BANDS }), 3, async (_, band) => {
    const rows = H / BANDS, first = band * rows
    const part = await cached(`etopo-${W}-${band}.f32`, Float32Array, async () => {
      const r = await fetch(`https://coastwatch.pfeg.noaa.gov/erddap/griddap/ETOPO_2022_v1_15s.dods?z%5B${first * 10}:10:${(first + rows - 1) * 10}%5D%5B0:10:${(W - 1) * 10}%5D`, { headers: AGENT })
      if (!r.ok) throw new Error(`ETOPO ${r.status}`)
      const b = Buffer.from(await r.arrayBuffer()), at = b.indexOf('\nData:\n') + 7 + 8
      return Float32Array.from({ length: W * rows }, (_, i) => b.readFloatBE(at + i * 4))
    })
    all.set(part, first * W)
  })
  const at = (i, j) => all[Math.min(H - 1, Math.max(0, j)) * W + (i % W + W) % W]
  const height = (lon, lat) => {
    const x = (lon + 180) / STEP - 0.05, y = (lat + 90) / STEP - 0.05, [i, j] = [Math.floor(x), Math.floor(y)]
    return mix(mix(at(i, j), at(i + 1, j), x - i), mix(at(i, j + 1), at(i + 1, j + 1), x - i), y - j)
  }
  rmSync(new URL('height/', OUT), { recursive: true, force: true })
  const levels = [], peaksM = []
  let bytes = 0, count = 0
  for (let level = 0; level <= CONTACT; level++) {
    const cell = 180 / 2 ** level / 64, rows = []
    for (let y = 0; y < 2 ** level; y++) {
      let row = ''
      const peaks = []
      for (let x = 0; x < 2 ** (level + 1); x++) {
        const heights = new Int16Array(65 * 65), kinds = new Uint8Array(65 * 65)
        let peak = 0
        for (let j = 0; j < 65; j++) for (let i = 0; i < 65; i++) {
          // shortcut: 해면보다 낮은 땅(사해, 카스피해 둘레)은 바다로 친다. 그곳에 상세 구역을 만들면 물 자료를 따로 쓴다.
          const h = height((x * 64 + i) * cell - 180, 90 - (y * 64 + j) * cell), k = j * 65 + i
          kinds[k] = Number(h <= 0); heights[k] = Math.max(0, Math.round(h)); peak = Math.max(peak, heights[k])
        }
        const sea = kinds.every(k => k === 1)
        row += sea ? 's' : '1'
        peaks.push(peak)
        if (sea) continue
        const file = gzipSync(Buffer.concat([Buffer.from(heights.buffer), Buffer.from(kinds.buffer)]), { level: 9 })
        bytes += file.length; count++
        write(`height/${level}/${x}/${y}.bin`, file)
      }
      rows.push(row)
      if (level === CONTACT) peaksM.push(peaks)
    }
    levels.push({ level, x0: 0, y0: 0, rows, scaleM: 1 })
  }
  const index = { id: 'earth', version: '1', datum: 'MSL', bounds: [-180, -90, 180, 90], source: 'NOAA ETOPO 2022 (doi 10.25921/fd45-gt74)', contactLevel: CONTACT, levels, peaksM }
  writeFileSync(new URL('../src/world/earth.json', import.meta.url), JSON.stringify(index).replace(/("rows":\[|\],)/g, '$1\n') + '\n')
  console.log(`지구 높이 타일 ${count}개, ${(bytes / 1e6).toFixed(1)} MB, 가장 높은 곳 ${Math.max(...peaksM.flat())}m`)
}

if (wanted('imagery')) {
  const SIZE = 2048, blocks = Array.from({ length: 32 }, (_, k) => ({ x: k % 8, y: Math.floor(k / 8) }))
  const image = await each(blocks, 4, async ({ x, y }) => Buffer.from(await cached(`bluemarble-${x}-${y}.jpg`, Uint8Array, async () => {
    const [w, n] = [x * 45 - 180, 90 - y * 45]
    const r = await fetch(`https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.1.1&LAYERS=BlueMarble_NextGeneration&STYLES=&SRS=EPSG:4326&BBOX=${w},${n - 45},${w + 45},${n}&WIDTH=${SIZE}&HEIGHT=${SIZE}&FORMAT=image/jpeg`, { headers: AGENT })
    if (!r.ok || !r.headers.get('content-type')?.includes('jpeg')) throw new Error(`Blue Marble ${r.status}`)
    return new Uint8Array(await r.arrayBuffer())
  })))
  rmSync(new URL('image/', OUT), { recursive: true, force: true })
  let bytes = 0
  const full = await sharp({ create: { width: SIZE * 8, height: SIZE * 4, channels: 3, background: '#000' }, limitInputPixels: false })
    .composite(blocks.map(({ x, y }, k) => ({ input: image[k], left: x * SIZE, top: y * SIZE }))).removeAlpha()
    // 원본의 바다는 거의 검다. 구역의 위성 영상과 이어 보이게 어두운 곳을 조금 푸르게 올린다.
    .linear([0.96, 0.92, 0.87], [8, 22, 36]).raw().toBuffer()
  const raw = { width: SIZE * 8, height: SIZE * 4, channels: 3 }
  for (let level = 5; level >= 0; level--) {
    const w = 512 << level, source = level === 5 ? { data: full, info: raw } : await sharp(full, { raw, limitInputPixels: false }).resize(w, w / 2).raw().toBuffer({ resolveWithObject: true })
    await each(Array.from({ length: 2 * 4 ** level }), 8, async (_, k) => {
      const [x, y] = [k % (2 << level), Math.floor(k / (2 << level))]
      const file = await sharp(source.data, { raw: { width: w, height: w / 2, channels: 3 }, limitInputPixels: false }).extract({ left: x * 256, top: y * 256, width: 256, height: 256 }).webp({ quality: 68 }).toBuffer()
      bytes += file.length
      write(`image/${level}/${x}/${y}.webp`, file)
    })
  }
  const map = await sharp(full, { raw, limitInputPixels: false }).resize(4096, 2048).webp({ quality: 74 }).toBuffer()
  write('map.webp', map)
  console.log(`지구 영상 ${(bytes / 1e6).toFixed(1)} MB, 지도 ${(map.length / 1e6).toFixed(2)} MB`)
}
