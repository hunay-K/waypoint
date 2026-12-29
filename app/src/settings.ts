import { bind, clashes, isAction, setBindings, type KeyBindings } from './input/keys'

/** 이 브라우저에만 두는 화면과 조작 설정. 경력 저장과 비행 판정에는 쓰지 않는다. */
export interface Settings {
  quality: 'low' | 'medium' | 'high'
  /** 느려지면 화면 품질을 자동으로 낮췄다가 되돌린다. */
  adapt: boolean
  lowData: boolean
  /** 글자와 버튼의 크기(%) */
  scale: 100 | 125
  units: 'metric' | 'aviation'
  showPerf: boolean
  /** 0이면 끈다. */
  volume: number
  clicks: boolean
  vibration: boolean
  /** 키와 스틱이 끝까지 가는 빠르기 */
  sensitivity: number
  /** 게임패드 스틱의 중앙 무반응 구간 */
  deadZone: number
  invertPitch: boolean
  invertRoll: boolean
  invertYaw: boolean
  keys: KeyBindings
}
export const DEFAULTS: Settings = {
  quality: 'medium', adapt: true, lowData: false, scale: 100, units: 'metric', showPerf: false, volume: 0.5, clicks: true, vibration: true,
  sensitivity: 1, deadZone: 0.12, invertPitch: false, invertRoll: false, invertYaw: false, keys: {},
}
export const RANGES = { volume: [0, 1], sensitivity: [0.5, 2], deadZone: [0.02, 0.4] } as const
const CHOICES: { [K in keyof Settings]?: readonly unknown[] } = { quality: ['low', 'medium', 'high'], scale: [100, 125], units: ['metric', 'aviation'] }

function readKeys(value: unknown): KeyBindings {
  if (!value || typeof value !== 'object') return {}
  const keys = Object.fromEntries(Object.entries(value).filter(([id, code]) => isAction(id) && typeof code === 'string' && !('reserved' in bind({}, id, code)))) as KeyBindings
  return clashes(keys) ? {} : keys
}
/** 저장된 글을 그대로 믿지 않고 항목마다 확인한다. 읽을 수 없는 항목만 기본값이 된다. */
export function parseSettings(text: string | null): Settings {
  let raw: Record<string, unknown>
  try { raw = Object(JSON.parse(text ?? '')) } catch { return DEFAULTS }
  const good = (id: keyof Settings, v: unknown) => {
    const range = RANGES[id as keyof typeof RANGES]
    return range ? typeof v === 'number' && v >= range[0] && v <= range[1] : CHOICES[id]?.includes(v) ?? typeof v === 'boolean'
  }
  return Object.fromEntries((Object.keys(DEFAULTS) as (keyof Settings)[]).map(id => [id, id === 'keys' ? readKeys(raw.keys) : good(id, raw[id]) ? raw[id] : DEFAULTS[id]])) as unknown as Settings
}

const KEY = 'waypoint.settings'
/** M4까지는 계기 단위만 따로 저장했다. */
const OLD_UNITS = 'waypoint.units'
const listeners = new Set<() => void>()
function read() {
  try {
    const text = localStorage.getItem(KEY)
    return text === null && localStorage.getItem(OLD_UNITS) === 'aviation' ? { ...DEFAULTS, units: 'aviation' as const } : parseSettings(text)
  } catch { return DEFAULTS }
}
let now = DEFAULTS
function apply(next: Settings) {
  now = next
  setBindings(next.keys)
  if (typeof document !== 'undefined') document.documentElement.style.fontSize = `${next.scale}%`
  listeners.forEach(f => f())
}
apply(read())
if (typeof addEventListener === 'function') addEventListener('storage', e => { if (e.key === KEY) apply(read()) })

export const settings = () => now
export function changeSettings(patch: Partial<Settings>) {
  apply({ ...now, ...patch })
  try { localStorage.setItem(KEY, JSON.stringify(now)) } catch { /* 저장이 막혀도 창을 닫을 때까지는 적용한다. */ }
}
export const onSettings = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }
