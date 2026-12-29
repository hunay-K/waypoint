import type { Settings } from '../settings'

/** 그리기에만 쓰는 값. 접촉 판정, 계산 간격, 목표와 가시거리는 여기에 없다. */
export interface Quality {
  shadows: boolean
  fineClouds: boolean
  /** 이 안에 있는 공항의 건물을 그린다. */
  buildingsKm: number
  resolution: number
  /** 지형을 이만큼의 픽셀 오차까지 성기게 그린다. */
  terrainPx: number
  samples: number
}
const NEAR_KM = 12
export const PRESETS: Record<Settings['quality'], Quality> = {
  low: { shadows: false, fineClouds: false, buildingsKm: 0, resolution: 1, terrainPx: 4, samples: 1 },
  medium: { shadows: true, fineClouds: false, buildingsKm: NEAR_KM, resolution: 1, terrainPx: 2, samples: 4 },
  high: { shadows: true, fineClouds: true, buildingsKm: 60, resolution: 1, terrainPx: 1.5, samples: 4 },
}
/** 느려질 때 줄이는 순서. 앞의 것이 이미 꺼져 있으면 건너뛴다. */
const CUTS: ((q: Quality) => Partial<Quality>)[] = [
  () => ({ shadows: false }), () => ({ fineClouds: false }), q => ({ buildingsKm: Math.min(q.buildingsKm, NEAR_KM) }), () => ({ resolution: 0.75 }), () => ({ resolution: 0.5 }),
]
/** 고른 품질에서 시작해 한 칸씩 낮아지는 단계 */
export const ladder = (preset: Settings['quality']) => CUTS.reduce<Quality[]>((steps, cut) => {
  const before = steps.at(-1)!, next = { ...before, ...cut(before) }
  return JSON.stringify(next) === JSON.stringify(before) ? steps : [...steps, next]
}, [PRESETS[preset]])

/** 목표는 30 FPS다. 화면 자체가 30 FPS로 제한되면 간격이 33.3 ms를 조금 넘나들므로 여유를 둔다. */
const SLOW_MS = 35
/** 이보다 빨라야 한 단계 올려도 목표를 지킬 여유가 있다고 본다. */
const ROOM_MS = 22
const DOWN_SEC = 5, UP_SEC = 30
/** 되돌린 뒤 이 안에 다시 느려지면 그 단계는 이 PC에 무리라고 본다. */
const HOLD_SEC = 60
/** 멈췄거나 자료를 읽던 간격은 그리기 성능이 아니다. */
const PAUSE_MS = 1000

/** 1초마다 평균 간격을 보고, 5초 이어서 느리면 낮추고 30초 이어서 넉넉하면 되돌린다. */
export function createGovernor(steps: number) {
  let step = 0, best = 0, sum = 0, count = 0, slow = 0, quick = 0, raisedAt = -Infinity, seconds = 0
  return {
    get step() { return step },
    frame(ms: number) {
      if (ms > PAUSE_MS) return
      sum += ms; count++
      if (sum < 1000) return
      const mean = sum / count
      sum = count = 0
      seconds++
      slow = mean > SLOW_MS ? slow + 1 : 0
      quick = mean < ROOM_MS ? quick + 1 : 0
      if (slow >= DOWN_SEC && step < steps - 1) {
        // 되돌린 단계를 버티지 못했으면 이번 비행에서는 더 올리지 않는다.
        if (seconds - raisedAt <= HOLD_SEC) best = step + 1
        step++
        slow = quick = 0
      } else if (quick >= UP_SEC && step > best) { step--; raisedAt = seconds; slow = quick = 0 }
    },
  }
}
