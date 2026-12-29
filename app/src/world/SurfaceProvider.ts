/** 단계별 타일 목록. rows의 글자는 1 파일, s 전부 바다, 0 없음이다. */
export interface LevelIndex { level: number; x0: number; y0: number; rows: readonly string[]; scaleM: number }
export interface RegionIndex {
  id: string; version: string; datum: string; source: string
  /** [서, 남, 동, 북] 도 */
  bounds: Bounds
  levels: readonly LevelIndex[]
  /** 접촉 판정에 쓰는 가장 성긴 단계. 없으면 10이다. */
  contactLevel?: number
  /** 가장 성긴 비행용 단계의 칸마다 그 안에서 가장 높은 지면 */
  peaksM: readonly (readonly number[])[]
}
export type Bounds = readonly [westDeg: number, southDeg: number, eastDeg: number, northDeg: number]
export interface HeightTile {
  id: string; version: string; datum: string; source: string
  heightsM: Float32Array
  /** 점마다 0 육지, 1 물, 255 자료 없음 */
  kinds: Uint8Array
}
export type Sample = { tileId: string; altitudeM: number; water: boolean } | { missing: string }

export const POSTS = 65
const RETRY_MS = [1000, 2000, 4000, 8000]
export const tileSizeDeg = (level: number) => 180 / 2 ** level

export const codeAt = (index: Pick<LevelIndex, 'x0' | 'y0' | 'rows'>, x: number, y: number) => index.rows[y - index.y0]?.[x - index.x0] ?? '0'

/** 압축을 풀고 크기를 확인한다. 깨진 파일은 오류로 알린다. */
export async function decodeTile(id: string, data: ArrayBuffer, index: RegionIndex, scaleM: number): Promise<HeightTile> {
  const raw = await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  if (raw.byteLength !== POSTS * POSTS * 3) throw new Error(`높이 타일 ${id}의 크기가 다릅니다.`)
  return {
    id, version: index.version, datum: index.datum, source: index.source,
    heightsM: Float32Array.from(new Int16Array(raw, 0, POSTS * POSTS), v => v * scaleM), kinds: new Uint8Array(raw, POSTS * POSTS * 2),
  }
}

/**
 * 접촉 판정에 쓰는 고정 지면. 화면의 지형 해상도와 관계없이 위치마다 정해진 단계의 타일만 쓴다.
 * 자료가 없으면 0m로 바꾸지 않고 없는 타일의 ID를 돌려준다.
 */
export function createSurfaceProvider(index: RegionIndex, options: { load(id: string, signal: AbortSignal): Promise<ArrayBuffer> }) {
  const tiles = new Map<string, HeightTile>()
  const levels = index.levels.filter(l => l.level >= (index.contactLevel ?? 10)).sort((a, b) => b.level - a.level)
  const jobs = new Map<string, { tries: number; timer?: ReturnType<typeof setTimeout>; abort: AbortController; epoch: number; start(): void }>()
  let epochNow = 0, cancelled = 0

  function find(lonDeg: number, latDeg: number) {
    for (const l of levels) {
      const d = tileSizeDeg(l.level), u = (lonDeg + 180) / d, v = (90 - latDeg) / d, [x, y] = [Math.floor(u), Math.floor(v)]
      const code = codeAt(l, x, y)
      if (code !== '0') return { id: `${l.level}/${x}/${y}`, sea: code === 's', u: u - x, v: v - y }
    }
    return null
  }
  function fetchTile(id: string, scaleM: number, epoch: number) {
    if (tiles.has(id) || jobs.has(id)) return
    const job = { tries: 0, abort: new AbortController(), epoch, timer: undefined as ReturnType<typeof setTimeout> | undefined, start }
    async function start() {
      clearTimeout(job.timer)
      job.timer = undefined
      try {
        const tile = await decodeTile(id, await options.load(id, job.abort.signal), index, scaleM)
        if (jobs.get(id) !== job) return
        tiles.set(id, tile)
        jobs.delete(id)
      } catch {
        if (jobs.get(id) !== job) return
        job.timer = setTimeout(start, RETRY_MS[Math.min(job.tries++, RETRY_MS.length - 1)])
      }
    }
    jobs.set(id, job)
    void start()
  }

  return {
    index,
    tile: (id: string) => tiles.get(id),
    get waiting() { return jobs.size },
    get failures() { return Math.max(0, ...[...jobs.values()].map(j => j.tries)) },
    /** 이 위치의 지면이 닿을 수 있는 가장 높은 곳. 범위 밖이면 null이다. */
    peakM(lonDeg: number, latDeg: number) {
      const l = levels.at(-1)!, d = tileSizeDeg(l.level)
      return index.peaksM[Math.floor((90 - latDeg) / d) - l.y0]?.[Math.floor((lonDeg + 180) / d) - l.x0] ?? null
    },
    sample(lonDeg: number, latDeg: number): Sample {
      const at = find(lonDeg, latDeg)
      if (!at) return { missing: 'outside' }
      if (at.sea) return { tileId: at.id, altitudeM: 0, water: true }
      const tile = tiles.get(at.id)
      if (!tile) return { missing: at.id }
      const [x, y] = [at.u * (POSTS - 1), at.v * (POSTS - 1)], i = Math.min(POSTS - 2, Math.floor(x)), j = Math.min(POSTS - 2, Math.floor(y))
      const k = j * POSTS + i, corners = [k, k + 1, k + POSTS, k + POSTS + 1], [s, t] = [x - i, y - j], h = tile.heightsM
      if (corners.some(c => tile.kinds[c] === 255)) return { missing: at.id }
      return {
        tileId: at.id, water: corners.every(c => tile.kinds[c] === 1),
        altitudeM: (h[k] * (1 - s) + h[k + 1] * s) * (1 - t) + (h[k + POSTS] * (1 - s) + h[k + POSTS + 1] * s) * t,
      }
    },
    /** 범위에 쓰일 타일을 받기 시작한다. epoch는 목적지가 바뀔 때마다 커지는 순번이다. */
    request([west, south, east, north]: Bounds, epoch: number) {
      if (epoch <= cancelled || epoch < epochNow) return
      epochNow = epoch
      for (const l of levels) {
        const d = tileSizeDeg(l.level)
        for (let y = Math.floor((90 - north) / d); y <= Math.floor((90 - south) / d); y++) for (let x = Math.floor((west + 180) / d); x <= Math.floor((east + 180) / d); x++) {
          if (codeAt(l, x, y) === '1') fetchTile(`${l.level}/${x}/${y}`, l.scaleM, epoch)
        }
      }
    },
    cancel(epoch: number) {
      cancelled = Math.max(cancelled, epoch)
      for (const [id, job] of jobs) if (job.epoch <= epoch) { clearTimeout(job.timer); job.abort.abort(); jobs.delete(id) }
    },
    /** 기다리는 간격을 건너뛰고 바로 다시 받는다. */
    retry() { for (const job of jobs.values()) if (job.timer) job.start() },
  }
}
export type SurfaceProvider = ReturnType<typeof createSurfaceProvider>
