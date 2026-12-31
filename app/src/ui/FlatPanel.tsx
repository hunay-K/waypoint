import { useEffect, type ReactNode, type RefObject } from 'react'
import { HELP } from '../cockpit/bindings'
import { SCREEN_PX, type ControlId, type ScreenId } from '../cockpit/layout'

const SHOWN: ScreenId[] = ['PRIMARY', 'MAP', 'ENGINE']
const SCREEN_NAMES: Record<string, string> = { PRIMARY: '주 비행 계기', MAP: '경로와 바람', ENGINE: '엔진과 장치' }

/**
 * 초점을 받을 수 있는 평면 계기 화면. 3D 조종석과 같은 그림과 명령을 쓴다.
 * 낮은 해상도이거나 조종석을 불러오지 못했을 때 기본으로 열린다.
 */
export function FlatPanel({ root, mark = [], onCommand, onNudge, onBrake, onWheelMap }: {
  root: RefObject<HTMLElement | null>
  /** 수업에서 볼 곳으로 표시할 화면과 조작 */
  mark?: readonly (ControlId | ScreenId)[]
  onCommand(id: ControlId, value?: number): void
  onNudge(id: 'HDG' | 'ALT' | 'TRIM' | 'POWER', by: number): void
  onBrake(down: boolean): void
  onWheelMap(deltaY: number): void
}) {
  // 제동을 누르고 있는데 계기가 닫히면 손을 떼는 신호를 받을 버튼이 없다.
  useEffect(() => () => onBrake(false), [])
  // 계기의 높이는 화면 폭과 글자 크기에 따라 다르다. 위에 뜨는 안내가 덮지 않게 알려 준다.
  useEffect(() => {
    const el = root.current!, sim = el.parentElement!, watch = new ResizeObserver(() => sim.style.setProperty('--flat', `${el.offsetHeight}px`))
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  /** 값은 비행 화면이 계기를 그릴 때 data-now에 채운다. */
  const control = (id: ControlId, buttons: ReactNode) => (
    <div className="flat-control" data-marked={mark.includes(id)} role="group" aria-label={HELP[id].name}>
      <span>{HELP[id].name}<b data-now={id} /></span>
      <div>{buttons}</div>
    </div>
  )
  const step = (id: 'HDG' | 'ALT' | 'TRIM' | 'POWER', by: number, label: string) =>
    <button aria-label={`${HELP[id].name} ${label}`} onClick={() => onNudge(id, by)}>{by > 0 ? '+' : '−'}</button>
  return (
    // 마우스로 누른 버튼이 초점을 가져가면 Space 제동이 그 버튼을 다시 누른다.
    <section ref={root} className="flat" aria-label="평면 계기" onMouseDown={e => e.preventDefault()}>
      <div className="flat-screens">
        {SHOWN.map(id => (
          <canvas key={id} data-screen={id} data-marked={mark.includes(id)} role="img" aria-label={SCREEN_NAMES[id]} width={SCREEN_PX[id].w} height={SCREEN_PX[id].h}
            style={{ flexGrow: SCREEN_PX[id].w }} onWheel={id === 'MAP' ? e => onWheelMap(e.deltaY) : undefined} />
        ))}
      </div>
      <div className="flat-controls">
        {control('POWER', <>{step('POWER', -0.05, '줄이기')}{step('POWER', 0.05, '늘리기')}</>)}
        {control('FLAP', <button onClick={() => onCommand('FLAP')}>다음 단계</button>)}
        {control('GEAR', <button onClick={() => onCommand('GEAR')}>전환</button>)}
        {control('TRIM', <>{step('TRIM', -0.02, '기수 내림')}{step('TRIM', 0.02, '기수 올림')}</>)}
        {control('BRAKE', <button onPointerDown={() => onBrake(true)} onPointerUp={() => onBrake(false)} onPointerLeave={() => onBrake(false)}
          onKeyDown={e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); onBrake(true) } }} onKeyUp={e => { if (e.key === ' ' || e.key === 'Enter') onBrake(false) }} onBlur={() => onBrake(false)}>누르고 있기</button>)}
        {control('HDG', <>{step('HDG', -5, '줄이기')}{step('HDG', 5, '늘리기')}<button onClick={() => onCommand('HDG')}>유지</button></>)}
        {control('ALT', <>{step('ALT', -50, '줄이기')}{step('ALT', 50, '늘리기')}<button onClick={() => onCommand('ALT')}>유지</button></>)}
        {control('ASSIST', <button onClick={() => onCommand('ASSIST')}>전환</button>)}
        {control('LIGHT', <button onClick={() => onCommand('LIGHT')}>전환</button>)}
      </div>
    </section>
  )
}
