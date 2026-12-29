/** 루트 src/의 V1 시제품. vite.config.ts가 원본 파일을 그대로 감싸 제공한다. */
declare module 'virtual:v1' {
  export interface V1Flight {
    i: number; r: number; free: boolean; dist: number; x: number; y: number; z: number
    speed: number; roll: number; pitch: number; yaw: number; throttle: number; gear: boolean; flap: boolean
    time: number; air: boolean; aid: boolean; done: boolean; ok?: boolean; reason?: string
    index: number; smooth: boolean; gates: { x: number; y: number; z: number }[]; hint: string
  }
  export interface V1Pilot { xp: number; rep: number; owned: number[] }
  export const jets: [name: string, role: string, price: number, top: number, response: number, color: string][]
  export const regions: [name: string, from: string, to: string, biome: number][]
  export const jobs: [string, number, number, number, number, number, string, string, [number, number][]][]
  export function newPilot(): V1Pilot
  export function launch(p: V1Pilot, i: number, r: number, free?: boolean): V1Flight | null
  export function tick(f: V1Flight, keys: Set<string>, dt: number): void
  export function mountV1View(canvas: HTMLCanvasElement): {
    resize(): void
    scenery(f: { yaw: number; x: number }, biome: number, menu: boolean): void
    plane(i: number, x: number, y: number, size: number, angle: number, roll: number, pitch: number, gear: boolean): void
    size(): { w: number; h: number }
  }
}
