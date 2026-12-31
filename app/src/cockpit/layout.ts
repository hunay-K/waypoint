import type { AircraftId, V3 } from '../domain/types'

/**
 * 기종별 조종석의 배치. 모델 제작 도구, 카메라, 클릭 판정이 이 파일 하나를 쓴다.
 * 좌표는 기체 축(전방, 우측, 하방) m이다. 화면 비율로 정한 자리를 시선 기준점에서 거리만큼 내보내 3D 위치를 얻는다.
 */
export interface View { yawRad: number; pitchRad: number; zoom: number }
/** 고개를 조금 숙여 지평선이 화면 위쪽 30% 근처에 오는 기본 시선 */
export const HOME_VIEW: View = { yawRad: 0, pitchRad: -0.171, zoom: 1 }
export const ZOOM = { min: 0.8, max: 3 }

const WIDE = 16 / 9
const TAN_X = Math.tan(37.5 * Math.PI / 180)

/** 16대9보다 좁으면 좌우를, 넓으면 위아래를 지켜 계기판이 잘리지 않게 한다. */
export function lens(aspect: number, zoom: number) {
  const x = aspect > WIDE ? TAN_X / WIDE * aspect : TAN_X
  return { tanX: x / zoom, tanY: x / aspect / zoom }
}

export interface Basis { forward: V3; right: V3; down: V3 }
export function basisOf({ yawRad, pitchRad }: Pick<View, 'yawRad' | 'pitchRad'>): Basis {
  const [cy, sy, cp, sp] = [Math.cos(yawRad), Math.sin(yawRad), Math.cos(pitchRad), Math.sin(pitchRad)]
  return { forward: [cp * cy, cp * sy, -sp], right: [-sy, cy, 0], down: [sp * cy, sp * sy, cp] }
}
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const HOME = basisOf(HOME_VIEW)
const HOME_LENS = lens(WIDE, 1)

export const PANEL_DEPTH = 0.8
export const CONSOLE_DEPTH = 0.68

/** 하늬 12 명세의 계기 칸 너비 */
export const REGIONS = { primary: [0, 0.4], map: [0.4, 0.75], engine: [0.75, 1] } as const

type Main = 'PRIMARY' | 'MAP' | 'ENGINE'
export type ScreenId = Main | 'MODE' | 'MISSION'
export type ControlId = 'POWER' | 'GEAR' | 'FLAP' | 'TRIM' | 'HDG' | 'ALT' | 'LIGHT' | 'MAP' | 'ASSIST' | 'BRAKE'
interface Pixels { x: number; y: number; w: number; h: number }
/** 한 장으로 모은 텍스처 안의 자리. 그림의 크기는 모든 기종이 같다. */
export const ATLAS = { w: 1540, h: 660 }
export const SCREEN_PX: Record<ScreenId, Pixels> = {
  PRIMARY: { x: 0, y: 0, w: 818, h: 330 }, MAP: { x: 818, y: 0, w: 722, h: 330 }, ENGINE: { x: 0, y: 330, w: 494, h: 330 },
  MODE: { x: 494, y: 330, w: 1000, h: 98 }, MISSION: { x: 494, y: 556, w: 1000, h: 98 },
}
type Labelled = Exclude<ControlId, 'MAP'>
/** 조종석 텍스처에 한 번만 그리는 이름표. 조작면마다 하나씩 놓는다. */
export const LABEL_PX = Object.fromEntries((['ASSIST', 'HDG', 'ALT', 'TRIM', 'POWER', 'FLAP', 'BRAKE', 'GEAR', 'LIGHT'] satisfies Labelled[])
  .map((id, n) => [id, { x: 500 + n % 5 * 200, y: 440 + Math.floor(n / 5) * 60, w: 190, h: 44 }])) as Record<Labelled, Pixels>

/** 보조 모드 표시 안에서 고른 방향과 고도가 놓이는 자리 */
export const HOLD_PX = { HDG: { x: 330, w: 208 }, ALT: { x: 560, w: 208 } } as const

/** 조작면의 반너비와 반높이(m) */
const HALF: Record<Labelled, readonly [number, number]> = {
  ASSIST: [0.03, 0.02], HDG: [0.026, 0.024], ALT: [0.026, 0.024], TRIM: [0.036, 0.036], POWER: [0.036, 0.042], FLAP: [0.036, 0.042], BRAKE: [0.036, 0.036], GEAR: [0.036, 0.042], LIGHT: [0.03, 0.036],
}
const WIDTH: Record<Main, number> = { PRIMARY: 0.37, MAP: 0.326, ENGINE: 0.223 }
type Row = 'TRIM' | 'POWER' | 'FLAP' | 'BRAKE' | 'GEAR' | 'LIGHT'

interface Plan {
  eyeM: V3
  /** 계기판에서 왼쪽부터 놓는 화면의 차례 */
  panel: readonly [Main, Main, Main]
  /** 보조 모드 표시의 왼쪽 끝과 그 옆의 세 조작면 */
  mode: { left: number; ASSIST: number; HDG: number; ALT: number }
  /** 임무 표시의 왼쪽 끝. 정면을 비우려고 한쪽에 놓는다. */
  mission?: number
  /** 아래 판에서 왼쪽부터 놓는 조작면의 차례 */
  row: readonly [Row, Row, Row, Row, Row, Row]
  /** center면 조종간이 가운데에 서고 조작면이 양쪽으로 갈라진다. */
  stick: 'side' | 'center'
}
const MIDDLE = { left: 0.3, ASSIST: 0.06, HDG: 0.2, ALT: 0.74 }, RIGHT = { left: 0.58, ASSIST: 0.06, HDG: 0.2, ALT: 0.34 }, LEFT = { left: 0.02, ASSIST: 0.5, HDG: 0.66, ALT: 0.82 }
const PLANS: Record<AircraftId, Plan> = {
  hani12: { eyeM: [3.6, -0.42, -0.62], panel: ['PRIMARY', 'MAP', 'ENGINE'], mode: MIDDLE, row: ['TRIM', 'POWER', 'FLAP', 'BRAKE', 'GEAR', 'LIGHT'], stick: 'side' },
  maru40: { eyeM: [7, -0.55, -0.7], panel: ['PRIMARY', 'ENGINE', 'MAP'], mode: LEFT, mission: 0.58, row: ['POWER', 'TRIM', 'FLAP', 'GEAR', 'BRAKE', 'LIGHT'], stick: 'side' },
  lumenS: { eyeM: [3.2, 0, -0.55], panel: ['MAP', 'PRIMARY', 'ENGINE'], mode: RIGHT, mission: 0.02, row: ['POWER', 'FLAP', 'TRIM', 'BRAKE', 'GEAR', 'LIGHT'], stick: 'side' },
  vectorF: { eyeM: [3.9, 0, -0.7], panel: ['ENGINE', 'PRIMARY', 'MAP'], mode: MIDDLE, mission: 0.58, row: ['POWER', 'FLAP', 'TRIM', 'GEAR', 'BRAKE', 'LIGHT'], stick: 'center' },
  atlasB: { eyeM: [8.6, -0.6, -0.8], panel: ['PRIMARY', 'MAP', 'ENGINE'], mode: RIGHT, mission: 0.58, row: ['TRIM', 'FLAP', 'POWER', 'BRAKE', 'LIGHT', 'GEAR'], stick: 'side' },
  griffinC: { eyeM: [4.1, 0, -0.75], panel: ['MAP', 'PRIMARY', 'ENGINE'], mode: LEFT, mission: 0.02, row: ['GEAR', 'FLAP', 'POWER', 'TRIM', 'BRAKE', 'LIGHT'], stick: 'center' },
}
const COLUMNS = { side: [0.3, 0.43, 0.55, 0.67, 0.8, 0.92], center: [0.06, 0.18, 0.3, 0.7, 0.82, 0.94] } as const

export interface ScreenPlace {
  /** 기본 시선의 화면 비율 */
  rect: { u0: number; u1: number; v0: number; v1: number }
  corners: readonly [V3, V3, V3, V3]
}
export interface ControlPlace {
  centerM: V3
  /** 모델 노드의 원점. 회전과 이동의 기준이다. */
  pivotM: V3
  /** 클릭 영역의 반너비와 반높이(m). 두께는 앞뒤 3cm다. */
  halfM: readonly [right: number, down: number]
}
/** 레버 손잡이가 위아래로 움직이는 전체 거리 */
export const TRAVEL_M = 0.04
const THICK_M = 0.03
const milli = (v: number) => Math.round(v * 1000) / 1000

function build({ eyeM: EYE, panel, mode, mission, row, stick }: Plan) {
  /** 기본 시선의 화면 자리(u, v)를 거리 depth에 놓는다. */
  const at = (u: number, v: number, depth: number): V3 => {
    const [r, d] = [(u - 0.5) * 2 * HOME_LENS.tanX * depth, (v - 0.5) * 2 * HOME_LENS.tanY * depth]
    return [0, 1, 2].map(i => EYE[i] + HOME.forward[i] * depth + HOME.right[i] * r + HOME.down[i] * d) as unknown as V3
  }
  const screen = (u0: number, w: number, v0: number, v1: number): ScreenPlace => {
    const u1 = milli(u0 + w)
    return { rect: { u0, u1, v0, v1 }, corners: [at(u0, v0, PANEL_DEPTH), at(u1, v0, PANEL_DEPTH), at(u1, v1, PANEL_DEPTH), at(u0, v1, PANEL_DEPTH)] }
  }
  let left = 0.015
  const lefts = Object.fromEntries(panel.map((id, i) => { const u = left; left = milli(left + WIDTH[id] + (i ? 0.024 : 0.027)); return [id, u] })) as Record<Main, number>
  const main = (id: Main) => screen(lefts[id], WIDTH[id], 0.575, 0.84)
  const SCREENS: Record<Main | 'MODE', ScreenPlace> & { MISSION?: ScreenPlace } = {
    PRIMARY: main('PRIMARY'), MAP: main('MAP'), ENGINE: main('ENGINE'), MODE: screen(mode.left, 0.4, 0.485, 0.555),
    ...(mission === undefined ? {} : { MISSION: screen(mission, 0.4, 0.382, 0.452) }),
  }

  const LABELS = {} as Record<Labelled, { corners: readonly V3[] }>
  const control = (id: Labelled, u: number, v: number, depth: number): ControlPlace => {
    const centerM = at(u, v, depth), halfM = HALF[id]
    // 아래 줄은 조작면 위에, 보조 모드 줄은 오른쪽에 이름을 둔다. 글자 비율은 화면 비율에 맞춘다.
    const h = 0.025, w = h * LABEL_PX[id].w / LABEL_PX[id].h * HOME_LENS.tanY / HOME_LENS.tanX
    const [cu, cv] = depth === CONSOLE_DEPTH ? [u, 0.8655] : [u + halfM[0] / (2 * HOME_LENS.tanX * depth) + w / 2, v]
    LABELS[id] = { corners: [at(cu - w / 2, cv - h / 2, depth), at(cu + w / 2, cv - h / 2, depth), at(cu + w / 2, cv + h / 2, depth), at(cu - w / 2, cv + h / 2, depth)] }
    return { centerM, pivotM: centerM, halfM }
  }
  const above = (id: 'ASSIST' | 'HDG' | 'ALT') => control(id, mode[id], 0.52, PANEL_DEPTH), column = (id: Row) => COLUMNS[stick][row.indexOf(id)], below = (id: Row) => control(id, column(id), 0.927, CONSOLE_DEPTH)
  const { rect: m } = SCREENS.MAP, mapAt = at((m.u0 + m.u1) / 2, (m.v0 + m.v1) / 2, PANEL_DEPTH)
  const CONTROLS: Record<ControlId, ControlPlace> = {
    MAP: { centerM: mapAt, pivotM: mapAt, halfM: [(m.u1 - m.u0) * HOME_LENS.tanX * PANEL_DEPTH, (m.v1 - m.v0) * HOME_LENS.tanY * PANEL_DEPTH] },
    ASSIST: above('ASSIST'), HDG: above('HDG'), ALT: above('ALT'),
    TRIM: below('TRIM'), POWER: below('POWER'), FLAP: below('FLAP'), BRAKE: below('BRAKE'), GEAR: below('GEAR'), LIGHT: below('LIGHT'),
  }

  type Box = readonly [ControlId, Pick<ControlPlace, 'centerM' | 'halfM'>]
  const boxOf = (id: ControlId, [a, b, c]: readonly V3[]): Box => [id, { centerM: [0, 1, 2].map(i => (a[i] + c[i]) / 2) as unknown as V3, halfM: [Math.hypot(...a.map((v, i) => b[i] - v)) / 2, Math.hypot(...b.map((v, i) => c[i] - v)) / 2] }]
  const controls = Object.entries(CONTROLS) as [ControlId, ControlPlace][]
  const chosen = (id: 'HDG' | 'ALT') => screen(mode.left + 0.4 * HOLD_PX[id].x / SCREEN_PX.MODE.w, 0.4 * HOLD_PX[id].w / SCREEN_PX.MODE.w, 0.485, 0.555).corners
  const wheels: Box[] = [...controls, ...(['HDG', 'ALT'] as const).flatMap(id => [boxOf(id, LABELS[id].corners), boxOf(id, chosen(id))])]
  /** 카메라가 항상 시선 기준점에 있으므로 원점에서 나가는 광선과 상자의 교차만 본다. */
  const hit = (boxes: readonly Box[]) => (x: number, y: number, view: View, aspect: number): ControlId | null => {
    const { forward, right, down } = basisOf(view)
    const { tanX, tanY } = lens(aspect, view.zoom)
    const [r, d] = [(x - 0.5) * 2 * tanX, (y - 0.5) * 2 * tanY]
    const ray = [0, 1, 2].map(i => forward[i] + right[i] * r + down[i] * d) as unknown as V3
    let found: ControlId | null = null
    let nearest = Infinity
    for (const [id, c] of boxes) {
      const offset: V3 = [c.centerM[0] - EYE[0], c.centerM[1] - EYE[1], c.centerM[2] - EYE[2]]
      let [enter, leave] = [0, Infinity]
      for (const [axis, half] of [[HOME.forward, THICK_M], [HOME.right, c.halfM[0]], [HOME.down, c.halfM[1]]] as const) {
        const [center, speed] = [dot(offset, axis), dot(ray, axis)]
        if (Math.abs(speed) < 1e-9) { if (Math.abs(center) > half) enter = Infinity; continue }
        const [a, b] = [(center - half) / speed, (center + half) / speed]
        enter = Math.max(enter, Math.min(a, b))
        leave = Math.min(leave, Math.max(a, b))
      }
      if (enter <= leave && enter < nearest) { nearest = enter; found = id }
    }
    return found
  }

  return {
    EYE, SCREENS, LABELS, CONTROLS, stick, column,
    /** 기체 좌표의 점이 화면에서 놓이는 자리. 왼쪽 위가 (0, 0), 오른쪽 아래가 (1, 1)이다. 뒤에 있으면 null. */
    placeOnScreen(p: V3, view: View, aspect: number) {
      const { forward, right, down } = basisOf(view)
      const d: V3 = [p[0] - EYE[0], p[1] - EYE[1], p[2] - EYE[2]]
      const depth = dot(d, forward)
      if (depth < 0.01) return null
      const { tanX, tanY } = lens(aspect, view.zoom)
      return { x: 0.5 + dot(d, right) / depth / tanX / 2, y: 0.5 + dot(d, down) / depth / tanY / 2 }
    },
    /** 화면이나 조작면을 두르는 네 모서리 */
    outlineOf(id: ControlId | ScreenId): readonly V3[] {
      if (id !== 'MAP' && id in SCREENS) return SCREENS[id as Main | 'MODE'].corners
      const { centerM, halfM: [w, h] } = CONTROLS[id as ControlId]
      return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([r, d]) => [0, 1, 2].map(i => centerM[i] + HOME.right[i] * w * r + HOME.down[i] * h * d) as unknown as V3)
    },
    /** 화면 자리에서 시선이 가장 먼저 만나는 조작면. 유리와 장식은 목록에 없으므로 가리지 않는다. */
    controlAt: hit(controls),
    /** 휠이 돌릴 조작면. 방향과 고도 다이얼은 손잡이가 작아 이름표와 선택값 위에서도 돌아간다. */
    wheelAt: hit(wheels),
  }
}
export type Cockpit = ReturnType<typeof build>

const COCKPITS = Object.fromEntries(Object.entries(PLANS).map(([id, plan]) => [id, build(plan)])) as Record<AircraftId, Cockpit>
export const cockpitOf = (id: AircraftId) => COCKPITS[id]
