import { useRef, useState, useSyncExternalStore } from 'react'
import { bind, boundName, KEY_ACTIONS, keyName, swap, type KeyAction } from '../input/keys'
import { changeSettings, DEFAULTS, onSettings, RANGES, settings, type Settings } from '../settings'
import { Modal } from './parts'

export const useSettings = () => useSyncExternalStore(onSettings, settings)

const QUALITY = [
  ['low', '낮음', '기본 지형과 단순한 구름'], ['medium', '중간', '공항 건물과 그림자를 더합니다.'], ['high', '높음', '먼 공항의 건물과 세밀한 구름까지 그립니다.'],
] as const
const nameOf = (action: KeyAction) => KEY_ACTIONS.find(([id]) => id === action)![1]

/** 바꾸는 즉시 적용하고 이 브라우저에 저장한다. 경력과 비행 판정에는 영향을 주지 않는다. */
export function SettingsPanel({ onClose }: { onClose(): void }) {
  const s = useSettings()
  type Switch = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings]
  const check = (id: Switch, label: string, hint?: string) => (
    <label className="check"><input type="checkbox" checked={s[id]} onChange={e => changeSettings({ [id]: e.target.checked })} /><span>{label}{hint && <small>{hint}</small>}</span></label>)
  const slider = (id: keyof typeof RANGES, label: string, step: number, shown: string) => (
    <label className="slider"><span>{label}<b>{shown}</b></span>
      <input type="range" min={RANGES[id][0]} max={RANGES[id][1]} step={step} value={s[id]} aria-valuetext={shown} onChange={e => changeSettings({ [id]: +e.target.value })} /></label>)
  const pick = <K extends 'quality' | 'units' | 'scale'>(id: K, legend: string, rows: readonly (readonly [Settings[K], string, string?])[]) => (
    <fieldset><legend>{legend}</legend>
      {rows.map(([value, name, hint]) => (
        <label key={value} className="check"><input type="radio" name={id} checked={s[id] === value} onChange={() => changeSettings({ [id]: value })} /><span>{name}{hint && <small>{hint}</small>}</span></label>))}
    </fieldset>)
  return (
    <Modal title="설정" onClose={onClose}>
      <div className="settings">
        <h3>화면</h3>
        {pick('quality', '화면 품질', QUALITY)}
        {check('adapt', '느려지면 자동으로 낮추기', '여유가 생기면 고른 품질로 되돌립니다.')}
        {check('lowData', '데이터 적게 쓰기', '먼 공항과 가장 자세한 위성 영상을 받지 않습니다. 다음 비행부터 적용합니다.')}
        {check('showPerf', '비행 중 성능 표시')}
        <p className="hint">품질이 달라도 비행 계산, 착륙 판정과 보수는 같습니다.</p>
        {pick('scale', '글자와 버튼 크기', [[100, '보통'], [125, '크게 (125%)']])}
        {pick('units', '계기 단위', [['metric', '미터법 (km/h, m)'], ['aviation', '항공 단위 (kt, ft)']])}

        <h3>소리와 진동</h3>
        {slider('volume', '전체 소리', 0.05, s.volume ? `${Math.round(s.volume * 100)}%` : '끔')}
        {check('clicks', '조작음')}
        {check('vibration', '게임패드 진동')}

        <h3>조종</h3>
        {slider('sensitivity', '감도', 0.1, `${s.sensitivity.toFixed(1)}배`)}
        {slider('deadZone', '스틱 중앙 무반응 구간', 0.02, `${Math.round(s.deadZone * 100)}%`)}
        <fieldset><legend>게임패드 축 반전</legend>
          {check('invertPitch', '기수')}{check('invertRoll', '기울기')}{check('invertYaw', '방향타')}
        </fieldset>
        <p className="hint">감도와 게임패드는 단축 운항에 쓰지 않습니다. 지정한 키는 모든 비행에서 씁니다.</p>
        <KeyTable />
      </div>
      <div className="actions">
        <button className="primary" onClick={onClose}>닫기</button>
        <button onClick={() => changeSettings(DEFAULTS)}>모두 기본값으로</button>
      </div>
      <p className="hint">WAYPOINT {__BUILD__}</p>
    </Modal>
  )
}

function KeyTable() {
  const { keys } = useSettings()
  const [waiting, setWaiting] = useState<KeyAction | null>(null)
  const [clash, setClash] = useState<{ action: KeyAction; taken: KeyAction } | null>(null)
  const [note, setNote] = useState('')
  /** 방금 지정한 키를 떼는 것이 그 버튼을 다시 누르지 않게 한다. */
  const justSet = useRef('')
  /** 겹침을 정하는 버튼은 누르면 사라지므로 바꾸던 키의 버튼으로 초점을 돌려준다. */
  const origin = useRef<HTMLButtonElement>(null)
  const settle = () => { setClash(null); origin.current?.focus() }
  function capture(e: React.KeyboardEvent<HTMLButtonElement>, action: KeyAction) {
    if (waiting !== action && !e.repeat) justSet.current = ''
    if (waiting !== action || e.code === 'Tab') return
    origin.current = e.currentTarget
    e.preventDefault()
    e.stopPropagation()
    if (e.repeat) return
    justSet.current = e.code
    if (e.code === 'Escape') return setWaiting(null)
    const result = bind(keys, action, e.code)
    if ('reserved' in result) return setNote(`${keyName(e.code) || '그'} 키는 창을 조작하거나 브라우저가 쓰는 키라 지정할 수 없습니다. 다른 키를 누르세요.`)
    setWaiting(null)
    if ('taken' in result) { setNote(''); return setClash({ action, taken: result.taken }) }
    changeSettings({ keys: result.keys })
    setClash(null)
    setNote(`${nameOf(action)}: ${keyName(e.code)}`)
  }
  return (
    <details><summary>키 지정</summary>
      <p className="hint">바꿀 동작의 버튼을 누른 뒤 새 키를 누르세요. Esc를 누르면 그만둡니다.</p>
      <p role="status">{note}</p>
      {clash && (
        <div className="callout" role="alert">
          <p>{boundName(clash.taken)} 키는 이미 ‘{nameOf(clash.taken)}’에 쓰고 있습니다.</p>
          <div className="actions">
            <button autoFocus onClick={() => { changeSettings({ keys: swap(keys, clash.action, clash.taken) }); setNote(`맞바꿨습니다: ${nameOf(clash.action)}, ${nameOf(clash.taken)}`); settle() }}>두 키 맞바꾸기</button>
            <button onClick={settle}>그대로 두기</button>
          </div>
        </div>)}
      <div className="keys">
        {KEY_ACTIONS.map(([id, name]) => (
          <div key={id}><span>{name}</span>
            <button aria-label={waiting === id ? `${name}: 새 키를 누르세요` : `${name}: ${boundName(id)}`} aria-pressed={waiting === id} onBlur={() => setWaiting(null)} onKeyDown={e => capture(e, id)}
              onKeyUp={e => { if (e.code === justSet.current) { e.preventDefault(); justSet.current = '' } }}
              onClick={() => { setClash(null); setNote(''); setWaiting(id) }}>{waiting === id ? '새 키를 누르세요' : boundName(id)}</button>
          </div>))}
      </div>
    </details>
  )
}
