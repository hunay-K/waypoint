import { useEffect, useRef, useState } from 'react'
import { Rejection } from '../domain/pilot'
import type { ContractRecord, FlightEvent, Save } from '../domain/types'
import { specOf } from '../aircraft/specs'
import { FLIGHT_KEYS, sampleControls } from '../input/controls'
import { actionOf, boundName, withKeys } from '../input/keys'
import { settings } from '../settings'
import { createTickClock } from '../sim/clock'
import type { Reading } from '../sim/FlightModel'
import { createV1Flight, type V1Setup } from '../sim/v1Flight'
import { createV1Renderer } from '../sim/v1View'
import type { Arrival, Career, Snapshot } from '../storage/career'
import type { LessonId } from '../tutorial/lessons'
import { onOtherTab } from './channel'
import { Cancelling, Lost, SaveFailed } from './flightModals'
import { Keys } from './Operation'
import { Modal } from './parts'
import { SettingsPanel, useSettings } from './SettingsPanel'
import { createSound, levels } from './sound'

export interface FlightPlan { title: string; setup: V1Setup; snapshot: Snapshot | null; save: Save }
export type FlightExit = { to: 'board'; failed?: ContractRecord } | { to: 'hangar' } | { to: 'learn'; next?: LessonId }

const SNAPSHOT_TICKS = 30 * 60
const RATES = [1, 2, 4]

type Phase =
  | { name: 'running' | 'paused' | 'cancelling' | 'settings' | 'saving' | 'lost' }
  | { name: 'save-failed'; retry(): void; unsaved?: Arrival; ended: boolean }

export function Flight({ career, plan, onExit }: { career: Career; plan: FlightPlan; onExit(exit: FlightExit): void }) {
  const { setup, save } = plan
  const pilotId = save.pilot.id
  const [phase, setPhase] = useState<Phase>({ name: 'running' })
  const canvas = useRef<HTMLCanvasElement>(null)
  const hud = useRef<HTMLDivElement>(null)
  const phaseRef = useRef<Phase>(phase)
  const live = useRef<ReturnType<typeof start>>(null)
  useSettings()

  const go = (next: Phase) => { phaseRef.current = next; setPhase(next) }

  /** 저장을 시도한다. 조종 권한을 잃었으면 잠그고, 저장 장애면 멈춰서 선택을 받는다. */
  async function persist<T>(task: () => Promise<T>, options: { unsaved?: Arrival; ended?: boolean } = {}): Promise<T | undefined> {
    try { return await task() } catch (e) {
      if (e instanceof Rejection) go({ name: 'lost' })
      else go({ name: 'save-failed', unsaved: options.unsaved, ended: !!options.ended, retry: () => { void live.current?.retry() } })
    }
  }

  function start() {
    const model = createV1Flight(setup, plan.snapshot?.state)
    const view = createV1Renderer(canvas.current!, model)
    const clock = createTickClock(), sound = createSound(), { maxMassKg } = specOf(setup.aircraft)
    const held = new Set<string>()
    let pressed: string[] = []
    let goals: string[] = [...setup.goalIds.slice(0, model.read().goalsDone)]
    let rate = 1, last = performance.now(), raf = 0
    let retry: () => Promise<void> = async () => {}
    const field = (name: string) => hud.current!.querySelector<HTMLElement>(`[data-hud=${name}]`)!
    const fields = Object.fromEntries(['goal', 'prompt', 'speed', 'throttle', 'altitude', 'climb', 'heading', 'gear', 'flap', 'aid', 'rate'].map(n => [n, field(n)]))

    function show(r: Reading) {
      const signal = r.slow
      const text: Record<string, string> = {
        goal: r.goalsDone < setup.goalIds.length
          ? `목표 ${r.goalsDone + 1}/${setup.goalIds.length}까지 ${Math.round(r.distanceM)}m` : `착륙까지 ${Math.round(r.distanceM)}m`,
        prompt: withKeys(r.respond ? '{KeyE} 키를 눌러 신호에 응답하세요' : !r.aid && !r.airborne ? '{KeyW} 키로 출력을 올리고 {ArrowDown} 키로 기수를 드세요' : ''),
        speed: `${Math.round(r.speedMps)}`, throttle: `출력 ${Math.round(r.throttle01 * 100)}%`,
        altitude: `${Math.round(r.altitudeM)}`, climb: `상승률 ${r.climbMps.toFixed(1)} m/s`,
        heading: `방향 ${((Math.round(r.headingRad * 180 / Math.PI) % 360) + 360) % 360}°`,
        gear: `착륙 장치 ${r.gearDown ? '내림' : '올림'}`, flap: `플랩 ${r.flap01 >= 0.5 ? '내림' : '올림'}`,
        aid: r.aid ? '보조 조종 켜짐' : '직접 조종',
        rate: signal ? '1배속 (응답 구간)' : `${rate}배속`,
      }
      for (const [name, value] of Object.entries(text)) if (fields[name].textContent !== value) fields[name].textContent = value
    }

    const snapshot = (): Snapshot => ({ tick: model.read().tick, state: model.snapshot() })
    const store = (release = false) => {
      const point = snapshot()
      return persist(async () => { await career.saveSnapshot(pilotId, setup.sessionId, point, release); return true as const })
    }

    async function finish(event: Extract<FlightEvent, { type: 'arrived' | 'failed' }>) {
      go({ name: 'saving' })
      retry = () => finish(event)
      if (event.type === 'arrived') {
        const unsaved = { sessionId: setup.sessionId, event, goals }
        if (await persist(() => career.arrive(pilotId, setup.sessionId, event, goals), { unsaved, ended: true })) onExit({ to: 'board' })
      } else {
        const after = await persist(() => career.fail(pilotId, setup.sessionId, event), { ended: true })
        if (after) onExit({ to: 'board', failed: after.contract! })
      }
    }

    function frame(now: number) {
      if (phaseRef.current.name !== 'running') return
      const ticks = clock.advance(now - last, model.read().slow ? 1 : rate)
      last = now
      for (let i = 0; i < ticks; i++) {
        const events = model.step(sampleControls(held, pressed, model.read(), setup.sessionId))
        pressed = []
        for (const e of events) {
          if (e.type === 'goal') goals = [...goals, e.goalId]
          if (e.type === 'arrived' || e.type === 'failed') { view.draw(); show(model.read()); return void finish(e) }
        }
        if (model.read().tick % SNAPSHOT_TICKS === 0) { retry = async () => { if (await store()) resume() }; void store() }
      }
      view.draw()
      show(model.read())
      const { throttle01, speedMps } = model.read()
      sound?.update(levels({ thrust01: throttle01, airspeedMps: speedMps }, maxMassKg), false, settings().volume)
      raf = requestAnimationFrame(frame)
    }

    function pause() {
      if (phaseRef.current.name !== 'running') return
      cancelAnimationFrame(raf)
      held.clear()
      pressed = []
      go({ name: 'paused' })
      retry = async () => { if (await store()) go({ name: 'paused' }) }
      void store()
    }
    function resume() {
      cancelAnimationFrame(raf)
      go({ name: 'running' })
      last = performance.now()
      sound?.play()
      raf = requestAnimationFrame(frame)
    }
    async function leave() {
      retry = leave
      if (await store(true)) onExit({ to: 'board' })
    }
    async function abandon() {
      retry = abandon
      if (await persist(() => career.cancel(pilotId, save.contract!.id))) onExit({ to: 'board' })
    }

    const down = (e: KeyboardEvent) => {
      const { name } = phaseRef.current, code = actionOf(e.code)
      // 정지 창에서 Space는 초점이 있는 버튼의 것이다.
      if (code === 'KeyP' && !e.repeat && !(name === 'paused' && e.code === 'Space' && e.target instanceof HTMLButtonElement)) {
        if (name === 'running') pause()
        else if (name === 'paused') resume()
        return
      }
      if (name !== 'running' || !code) return
      if (FLIGHT_KEYS.has(code)) e.preventDefault()
      if (e.repeat) return
      if (code === 'KeyT') rate = RATES[(RATES.indexOf(rate) + 1) % RATES.length]
      held.add(code)
      pressed.push(code)
    }
    const up = (e: KeyboardEvent) => { const code = actionOf(e.code); if (code) held.delete(code) }
    const hidden = () => { if (document.hidden) pause() }
    const resized = () => { view.resize(); view.draw() }
    addEventListener('keydown', down)
    addEventListener('keyup', up)
    addEventListener('blur', pause)
    addEventListener('resize', resized)
    document.addEventListener('visibilitychange', hidden)
    const stopListening = onOtherTab(async () => {
      const { name } = phaseRef.current
      if (name === 'saving' || name === 'lost') return
      const owner = await career.sessionOf(pilotId).catch(() => setup.sessionId)
      if (owner !== setup.sessionId && phaseRef.current.name !== 'saving') { cancelAnimationFrame(raf); go({ name: 'lost' }) }
    })
    ;(document.activeElement as HTMLElement | null)?.blur()
    void store()
    retry = async () => { if (await store()) resume() }
    raf = requestAnimationFrame(frame)

    return {
      pause, resume, leave, abandon, retry: () => retry(), hush: () => sound?.hush(),
      dispose() {
        cancelAnimationFrame(raf)
        removeEventListener('keydown', down)
        removeEventListener('keyup', up)
        removeEventListener('blur', pause)
        removeEventListener('resize', resized)
        document.removeEventListener('visibilitychange', hidden)
        stopListening()
        sound?.dispose()
      },
    }
  }

  useEffect(() => {
    const flight = live.current = start()
    return flight.dispose
    // 비행 한 번에 한 번만 시작한다. App이 세션 ID를 key로 주어 새 비행이면 다시 마운트한다.
  }, [])

  useEffect(() => { if (phase.name !== 'running') live.current?.hush() }, [phase.name])

  return (
    <main className="flight">
      <canvas ref={canvas} aria-label="비행 화면" />
      <div ref={hud} className="hud">
        <div className="hud-top"><b>{plan.title}</b><span data-hud="goal" /></div>
        <div className="hud-prompt" role="status" data-hud="prompt" />
        <div className="hud-left"><small>속도 m/s</small><b data-hud="speed" /><span data-hud="throttle" /></div>
        <div className="hud-right"><small>고도 m</small><b data-hud="altitude" /><span data-hud="climb" /><span data-hud="heading" /></div>
        <div className="hud-bottom"><span data-hud="gear" /><span data-hud="flap" /><span data-hud="aid" /><span data-hud="rate" /></div>
        {/* 초점을 받으면 Space 제동이 이 버튼을 누를 수 있다. */}
        <button onMouseDown={e => e.preventDefault()} onClick={() => live.current?.pause()}>정지 ({boundName('KeyP')})</button>
      </div>

      {phase.name === 'paused' && (
        <Modal title="비행을 멈췄습니다" onClose={() => live.current?.resume()}>
          <p>{plan.title} 비행 중입니다. 지금 지점을 저장했습니다.</p>
          <div className="actions column">
            <button className="primary" onClick={() => live.current?.resume()}>계속 비행</button>
            <button onClick={() => go({ name: 'settings' })}>설정</button>
            <p>현재 목표: {hud.current?.querySelector('[data-hud=goal]')?.textContent}</p>
            <button onClick={() => live.current?.leave()}>저장 후 나가기</button>
            <button onClick={() => go({ name: 'cancelling' })}>운항 중단</button>
          </div>
          <Keys />
        </Modal>
      )}
      {phase.name === 'settings' && <SettingsPanel onClose={() => go({ name: 'paused' })} />}
      {phase.name === 'cancelling' && <Cancelling save={save} onClose={() => go({ name: 'paused' })} onConfirm={() => live.current?.abandon()} />}
      {phase.name === 'save-failed' && (
        <SaveFailed career={career} pilotId={pilotId} ended={phase.ended} unsaved={phase.unsaved} onRetry={phase.retry} onContinue={() => live.current?.resume()} />)}
      {phase.name === 'lost' && <Lost onExit={() => onExit({ to: 'board' })} />}
    </main>
  )
}
