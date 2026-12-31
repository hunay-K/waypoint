import type { SimFrame } from '../sim/frame'
import type { MissionView } from '../sim/state'
import { withKeys } from '../input/keys'
import { HELP } from './bindings'
import { HOLD_PX, LABEL_PX, SCREEN_PX, type ScreenId } from './layout'
import { nextPoint, type Readout, type Value } from './readout'

export interface Reading { frame: SimFrame; text: Readout; late: boolean; light: boolean; mapZoom: number }
export const MAP_ZOOM = { min: 0.5, max: 8 }

type Ctx = CanvasRenderingContext2D
const FACE = '"Bahnschrift", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif'
const INK = '#f1f6f8', DIM = '#8fa6b3', GLASS = '#0b1820', LINE = '#2c4554', ACTIVE = '#ff9d5c', ALERT = '#ffd166'

function text(c: Ctx, value: string, x: number, y: number, size: number, color = INK, align: CanvasTextAlign = 'left', weight = 600) {
  c.font = `${weight} ${size}px ${FACE}`
  c.textAlign = align
  c.fillStyle = color
  c.fillText(value, x, y)
}
/** 라벨, 값, 단위를 세로로 쌓은 숫자 표시 */
function number(c: Ctx, v: Value, x: number, y: number, size: number, align: CanvasTextAlign = 'left') {
  text(c, v.unit ? `${v.label} ${v.unit}` : v.label, x, y, 19, DIM, align, 500)
  text(c, v.value, x, y + size * 0.98, /^[-+\d]/.test(v.value) ? size : 26, INK, align)
}
/** 켜짐은 채운 표지, 꺼짐은 빈 테두리로 그려 색 없이도 구분한다. */
function badge(c: Ctx, label: string, on: boolean, x: number, y: number, w: number, h: number) {
  c.lineWidth = 2
  c.strokeStyle = on ? ACTIVE : LINE
  c.fillStyle = ACTIVE
  if (on) c.fillRect(x, y, w, h)
  c.strokeRect(x + 1, y + 1, w - 2, h - 2)
  text(c, label, x + w / 2, y + h * 0.7, 21, on ? '#1b120b' : DIM, 'center')
}

function primary(c: Ctx, w: number, _h: number, { frame: f, text: t }: Reading) {
  const box = { x: 224, y: 12, w: 366, h: 240 }
  const [cx, cy, px] = [box.x + box.w / 2, box.y + box.h / 2, 6]
  c.save()
  c.beginPath(); c.rect(box.x, box.y, box.w, box.h); c.clip()
  c.translate(cx, cy)
  c.rotate(-f.rollRad)
  const pitch = f.pitchRad * 180 / Math.PI * px
  c.fillStyle = '#3f86b8'; c.fillRect(-600, pitch - 1200, 1200, 1200)
  c.fillStyle = '#6d5a3f'; c.fillRect(-600, pitch, 1200, 1200)
  c.fillStyle = INK; c.fillRect(-600, pitch - 1.5, 1200, 3)
  for (let deg = -60; deg <= 60; deg += 5) {
    const y = pitch - deg * px
    if (!deg || Math.abs(y) > 160) continue
    const half = deg % 10 ? 22 : 46
    c.fillRect(-half, y - 1, half * 2, 2)
    if (deg % 10 === 0) { text(c, `${Math.abs(deg)}`, half + 8, y + 6, 17); text(c, `${Math.abs(deg)}`, -half - 8, y + 6, 17, INK, 'right') }
  }
  c.restore()
  // 기체 표시와 기울기 눈금은 화면에 고정한다.
  c.fillStyle = ACTIVE
  for (const s of [-1, 1]) c.fillRect(cx + (s > 0 ? 34 : -104), cy - 3, 70, 6)
  c.fillRect(cx - 4, cy - 4, 8, 8)
  c.save()
  c.translate(cx, cy)
  c.strokeStyle = INK; c.lineWidth = 2
  for (const deg of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) {
    const a = deg * Math.PI / 180 - Math.PI / 2
    c.beginPath(); c.moveTo(Math.cos(a) * 112, Math.sin(a) * 112); c.lineTo(Math.cos(a) * (deg % 30 ? 104 : 98), Math.sin(a) * (deg % 30 ? 104 : 98)); c.stroke()
  }
  c.rotate(-f.rollRad)
  c.fillStyle = ACTIVE
  c.beginPath(); c.moveTo(0, -97); c.lineTo(-9, -82); c.lineTo(9, -82); c.fill()
  c.restore()

  number(c, t.airspeed, 20, 38, 68)
  number(c, t.groundSpeed, 20, 156, 40)
  text(c, t.time, 20, 312, 24, DIM)
  number(c, t.altitude, w - 20, 38, 68, 'right')
  number(c, t.height, w - 20, 138, 40, 'right')
  number(c, t.climb, w - 20, 216, 40, 'right')
  text(c, `방향 ${t.heading}`, cx, 290, 34, INK, 'center')
  text(c, `기수 ${t.pitch}   기울기 ${t.roll}`, cx, 318, 19, DIM, 'center', 500)
}

function map(c: Ctx, w: number, h: number, { frame: f, text: t, mapZoom }: Reading) {
  const mapW = w - 232
  const [e0, n0] = f.localM
  const { chart } = f
  const scale = h / chart.spanM * mapZoom
  c.save()
  c.beginPath(); c.rect(0, 0, mapW, h); c.clip()
  c.translate(mapW / 2, h * 0.62)
  c.rotate(-f.headingRad)
  const at = (p: readonly number[]) => [(p[0] - e0) * scale, -(p[1] - n0) * scale] as const
  c.strokeStyle = LINE; c.lineWidth = 1
  const ringM = [100, 200, 500, 1000, 2000, 5000, 10_000].find(r => r * scale > 60) ?? 20_000
  for (const k of [1, 2, 3]) { c.beginPath(); c.arc(0, 0, ringM * k * scale, 0, 7); c.stroke() }
  const goal = nextPoint(f)
  c.strokeStyle = DIM; c.setLineDash([6, 6]); c.beginPath()
  chart.route.forEach((g, i) => { const [x, y] = at(g.centerM); if (i) c.lineTo(x, y); else c.moveTo(x, y) })
  c.stroke(); c.setLineDash([])
  c.strokeStyle = ACTIVE; c.lineWidth = 3
  c.beginPath(); c.moveTo(0, 0); c.lineTo(...at(goal.centerM)); c.stroke()
  c.strokeStyle = INK
  for (const r of chart.runways) { c.lineWidth = Math.max(4, r.widthM * scale); c.beginPath(); c.moveTo(...at(r.from)); c.lineTo(...at(r.to)); c.stroke() }
  if (chart.taxi.length) { c.strokeStyle = ACTIVE; c.lineWidth = 3; c.beginPath(); for (const p of chart.taxi) c.lineTo(...at(p)); c.stroke() }
  for (const g of chart.route) {
    const [x, y] = at(g.centerM)
    c.save(); c.translate(x, y); c.rotate(f.headingRad)
    c.beginPath(); c.moveTo(0, -9); c.lineTo(9, 0); c.lineTo(0, 9); c.lineTo(-9, 0); c.closePath()
    c.fillStyle = g === goal ? ACTIVE : GLASS; c.fill(); c.strokeStyle = g === goal ? ACTIVE : INK; c.lineWidth = 2; c.stroke()
    c.restore()
  }
  c.rotate(f.headingRad)
  c.fillStyle = INK
  c.beginPath(); c.moveTo(0, -15); c.lineTo(10, 12); c.lineTo(0, 6); c.lineTo(-10, 12); c.fill()
  c.restore()
  text(c, `고리 간격 ${ringM / 1000} km`, 12, h - 14, 18, DIM, 'left', 500)
  c.fillStyle = LINE; c.fillRect(mapW, 0, 2, h)
  const x = mapW + 18
  text(c, '다음 목적지', x, 36, 19, DIM, 'left', 500)
  text(c, t.next.name, x, 68, 27)
  text(c, '남은 거리', x, 112, 19, DIM, 'left', 500)
  text(c, t.next.distance, x, 146, 32)
  text(c, '도착까지', x, 188, 19, DIM, 'left', 500)
  text(c, t.next.eta, x, 220, 28)
  text(c, '바람', x, 264, 19, DIM, 'left', 500)
  text(c, t.wind, x, 294, 23)
}

function engine(c: Ctx, w: number, _h: number, { frame: f, text: t }: Reading) {
  const bar = (label: string, value: number, shown: string, y: number, fill: boolean) => {
    text(c, label, 18, y, 19, DIM, 'left', 500)
    text(c, shown, w - 18, y, 28, INK, 'right')
    c.strokeStyle = LINE; c.lineWidth = 2; c.strokeRect(18, y + 10, w - 36, 16)
    c.fillStyle = fill ? ACTIVE : INK
    if (fill) c.fillRect(20, y + 12, (w - 40) * value, 12)
    else c.fillRect(18 + (w - 42) * value, y + 5, 6, 26)
  }
  bar('출력 명령', f.throttle01, t.power, 38, false)
  bar('실제 추력', f.thrust01, t.thrust, 100, true)
  const row = (label: string, value: string, y: number, color = INK) => { text(c, label, 18, y, 19, DIM, 'left', 500); text(c, value, w - 18, y, 24, color, 'right') }
  row('연료', `${t.fuel.value} ${t.fuel.unit}`, 172, t.alerts.includes('연료 부족') ? ALERT : INK)
  row('착륙 장치', t.gear, 208)
  row('플랩', t.flap, 244)
  row('트림', t.trim, 280)
  row('제동', t.brake, 316)
}

function mode(c: Ctx, w: number, h: number, { text: t }: Reading) {
  text(c, '조종', 18, 34, 18, DIM, 'left', 500)
  text(c, t.mode, 18, 72, 30)
  const hold = (label: string, v: { selected: string; on: boolean }, x: number) => {
    text(c, `${label} 선택`, x, 34, 18, DIM, 'left', 500)
    text(c, v.selected, x, 72, 30)
    badge(c, v.on ? '유지 중' : '꺼짐', v.on, x + 124, 42, 84, 36)
  }
  hold('방향', t.hdg, HOLD_PX.HDG.x)
  hold('고도', t.alt, HOLD_PX.ALT.x)
  if (t.alerts.length) {
    c.fillStyle = ALERT; c.fillRect(790, 12, w - 802, h - 24)
    text(c, t.alerts[0], 790 + (w - 802) / 2, h / 2 + 11, 28, '#241a05', 'center', 700)
  }
}

/** 화면에 채워 그리는 신호의 모양. 색만으로 구분하지 않는다. */
function sign(c: Ctx, { shape, color }: NonNullable<MissionView['sign']>, x: number, y: number, r: number) {
  c.fillStyle = color
  c.beginPath()
  if (shape === 'circle') c.arc(x, y, r, 0, 7)
  else for (const [a, b] of { triangle: [[0, -1.15], [1, 0.75], [-1, 0.75]], square: [[-0.85, -0.85], [0.85, -0.85], [0.85, 0.85], [-0.85, 0.85]], diamond: [[0, -1.15], [1, 0], [0, 1.15], [-1, 0]] }[shape]) c.lineTo(x + a * r, y + b * r)
  c.fill()
}
/** 기종의 임무에 맞춘 표시. 임무가 없으면 화물의 무게와 상태를 보인다. */
function mission(c: Ctx, w: number, h: number, { frame: { chart }, text: t }: Reading) {
  const m = chart.mission
  if (!m) {
    text(c, '화물', 18, 34, 18, DIM, 'left', 500)
    text(c, t.cargo.weight, 18, 74, 34)
    text(c, '상태', 330, 34, 18, DIM, 'left', 500)
    text(c, t.cargo.state, 330, 74, 34)
    return
  }
  const left = m.sign ? 92 : 18, box = (i: number) => w - 18 - (m.total - i) * 58
  if (m.sign) sign(c, m.sign, 50, h / 2 + 2, 30)
  text(c, MISSION_NAMES[m.kind] ?? '', left, 34, 18, DIM, 'left', 500)
  text(c, m.target, left, 74, 32)
  // 이룬 목표는 채우고 지금 목표는 굵은 테두리로 둘러 차례를 보인다.
  for (let i = 0; i < m.total; i++) {
    c.fillStyle = ACTIVE; c.lineWidth = i === m.done ? 5 : 2; c.strokeStyle = i <= m.done ? ACTIVE : LINE
    if (i < m.done) c.fillRect(box(i), 26, 46, 46)
    c.strokeRect(box(i) + 2, 28, 42, 42)
    text(c, `${i + 1}`, box(i) + 23, 58, 26, i < m.done ? '#1b120b' : INK, 'center')
  }
  const x = 380
  if (m.kind === 'survey') {
    text(c, `자료 ${Math.round(m.progress01 * 100)}%`, x, 34, 18, DIM, 'left', 500)
    c.strokeStyle = LINE; c.lineWidth = 2; c.strokeRect(x, 48, 180, 26)
    c.fillStyle = ACTIVE; c.fillRect(x + 2, 50, 176 * m.progress01, 22)
    badge(c, m.steady ? '안정' : '흔들림', m.steady, x + 196, 42, 96, 38)
  } else if (m.score) {
    text(c, '먼저 차지한 수', x, 34, 18, DIM, 'left', 500)
    text(c, `나 ${m.score.mine}  상대 ${m.score.rival}`, x, 74, 32)
  } else if (m.done < m.total) badge(c, m.action ? withKeys('{KeyE} 응답') : m.misses ? `${m.misses}회 놓침` : '접근 중', m.action, x + 60, 30, 170, 42)
}
const MISSION_NAMES: Partial<Record<MissionView['kind'], string>> = { survey: '관측 지점', control: '점령 고리', light: '현재 목표', assist: '호출 순서' }

const DRAW: Record<ScreenId, (c: Ctx, w: number, h: number, r: Reading) => void> = { PRIMARY: primary, MAP: map, ENGINE: engine, MODE: mode, MISSION: mission }

/** 계기 하나를 (0, 0)에서 지정한 크기로 그린다. 3D 텍스처와 평면 계기가 함께 쓴다. */
export function drawInstrument(c: Ctx, id: ScreenId, r: Reading) {
  const { w, h } = SCREEN_PX[id]
  c.save()
  c.beginPath(); c.rect(0, 0, w, h); c.clip()
  c.fillStyle = GLASS
  c.fillRect(0, 0, w, h)
  DRAW[id](c, w, h, r)
  if (r.late) {
    c.fillStyle = '#0b1820b0'; c.fillRect(0, 0, w, h)
    text(c, '자료 지연', w / 2, h / 2 + 12, 34, ALERT, 'center', 700)
  }
  if (!r.light) { c.fillStyle = '#0008'; c.fillRect(0, 0, w, h) }
  c.restore()
}

/** 계기와 이름표를 한 장에 모아 그린다. */
export function drawAtlas(c: Ctx, r: Reading) {
  for (const [id, { x, y }] of Object.entries(SCREEN_PX) as [ScreenId, { x: number; y: number }][]) {
    c.save(); c.translate(x, y); drawInstrument(c, id, r); c.restore()
  }
  for (const [id, p] of Object.entries(LABEL_PX) as [keyof typeof LABEL_PX, typeof LABEL_PX.HDG][]) {
    // 판에 붙인 어두운 이름표
    c.fillStyle = '#141b20'
    c.fillRect(p.x, p.y, p.w, p.h)
    c.strokeStyle = r.light ? '#5c6b75' : '#2b363d'
    c.lineWidth = 2
    c.strokeRect(p.x + 3, p.y + 3, p.w - 6, p.h - 6)
    text(c, HELP[id].name, p.x + p.w / 2, p.y + 32, 28, r.light ? '#e9f0f3' : '#8d9aa2', 'center')
  }
}
