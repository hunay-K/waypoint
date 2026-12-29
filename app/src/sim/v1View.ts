import { jets, mountV1View, regions } from 'virtual:v1'
import type { FlightRenderer } from './FlightModel'
import type { createV1Flight } from './v1Flight'

const SPAN = [11, 12, 15, 8, 13, 9]
const TRAINING_BIOME = 1

export const paintColor = (aircraftIndex: number) => jets[aircraftIndex][5]

export function createV1Renderer(canvas: HTMLCanvasElement, { state: { f } }: ReturnType<typeof createV1Flight>): FlightRenderer {
  const view = mountV1View(canvas)
  view.resize()
  return {
    resize: view.resize,
    draw() {
      const { w, h } = view.size()
      view.scenery(f, f.i < 2 ? regions[f.r][3] : TRAINING_BIOME, false)
      view.plane(f.i, w / 2, h * 0.665, Math.min(w * 0.019, h * 0.03) * 11 / SPAN[f.i], 0, f.roll, f.pitch, f.gear)
    },
  }
}
