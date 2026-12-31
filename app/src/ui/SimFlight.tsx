import { useEffect, useRef, useState } from 'react'
import { specOf } from '../aircraft/specs'
import { HELP } from '../cockpit/bindings'
import { createDialWheel, isDial } from '../cockpit/dial'
import { drawAtlas, drawInstrument, MAP_ZOOM, type Reading } from '../cockpit/instruments'
import { ATLAS, cockpitOf, HOME_VIEW, ZOOM, type ControlId, type ScreenId, type View } from '../cockpit/layout'
import { readout, type Readout } from '../cockpit/readout'
import { Rejection } from '../domain/pilot'
import type { AircraftId, FlightEvent } from '../domain/types'
import { actionOf, boundName, withKeys } from '../input/keys'
import { createPilotInput, PILOT_KEYS, readGamepad, rumble, type UiAction } from '../input/pilotInput'
import type { FlightScene } from '../render/flightScene'
import { createGovernor, ladder } from '../render/quality'
import { onSettings, settings } from '../settings'
import { createHost, worldOf, type FlightConfig, type Recording } from '../sim/host'
import { toFrame, type SimFrame } from '../sim/frame'
import { createLink, spawnWorker, type Link, type WorkerReply } from '../sim/link'
import { clamp, length, sub } from '../sim/math'
import type { AssistMode, MissionView, SimState } from '../sim/state'
import type { Arrival, Career } from '../storage/career'
import { createCoach, lessonConfig, lessonOf, nextLesson, type LessonId, type LessonView, type Sight } from '../tutorial/lessons'
import { changeProgress, progress } from '../tutorial/progress'
import { nextTip, TIPS, type TipId } from '../tutorial/tips'
import { createWeatherFeed, loadWeather } from '../weather/openMeteo'
import { portOf } from '../world/airport/port'
import { createEarthGround } from '../world/ground'
import { packOf } from '../world/packs'
import { regionOf } from '../world/regions'
import { nearEdge } from '../world/routeWorld'
import { geodetic } from '../world/GeoFrame'
import { MADE_HERE, SHORT_CREDIT, SOURCES } from '../world/sources'
import type { FlightExit } from './Flight'
import { onOtherTab } from './channel'
import { FlatPanel } from './FlatPanel'
import { Cancelling, Lost, SaveFailed } from './flightModals'
import { FreePanel, freeView, type FreeView } from './FreePanel'
import { LessonPanel } from './LessonPanel'
import { MissionPanel } from './MissionPanel'
import { OpsPanel, opsView, type OpsView } from './OpsPanel'
import { Facts, Modal } from './parts'
import { summarize } from './perf'
import { AssistPick } from './Preflight'
import { SettingsPanel, useSettings } from './SettingsPanel'
import { createSound, levels } from './sound'
import { PASSENGERS_KG, powerHeld, rateReason, windBlock, type RouteSnapshot, type Voyage } from './voyage'

/** owner가 없으면 경력과 무관한 하늬 12 시험 비행이다. 저장소를 읽거나 쓰지 않는다. voyage는 의뢰를 수행하는 실지형 비행이나 훈련, free는 자유비행의 출발 조건, lesson은 저장소를 쓰지 않는 비행 교습이다. */
export interface SimPlan { sessionId: string; title: string; aircraft: AircraftId; owner: { pilotId: string } | null; voyage?: Voyage; free?: FlightConfig; lesson?: LessonId }

const SNAPSHOT_TICKS = 30 * 60
/** 이만큼 이어서 기다리면 자료를 기다린다는 창을 띄운다. 짧은 대기는 알리지 않는다. */
const BLOCKED_MS = 1200
const RATES = [1, 2, 4]
const PAINT_MS = 66
const HINT_MS = 400
const NOTE_MS = 4000
const SCENE_LOST = '3D 화면을 되살리지 못했습니다. 나갔다가 이어서 비행하거나 평면 계기로 계속할 수 있습니다.'
const NOT_READY = '비행 계산을 준비하고 있습니다. 잠시 뒤 다시 눌러 주세요.'
/** 화면을 다시 만든 지 이만큼 안에 또 잃으면 되살리기를 그만둔다. */
const REBUILD_GAP_MS = 60_000
const PERF_MS = 1000, PERF_FRAMES = 300
const OUTSIDE_VIEW: View = { yawRad: 0, pitchRad: 0, zoom: 1 }
const isSmall = () => innerWidth < 1024 || innerHeight < 600

const WINDS = {
  calm: { name: '무풍', windEnuMps: [0, 0, 0], gustMps: 0 },
  cross: { name: '서풍 5 m/s와 약한 돌풍', windEnuMps: [5, 0, 0], gustMps: 1.5 },
} as const

type Phase =
  | { name: 'brief' | 'running' | 'saving' | 'lost' | 'broken' | 'cancelling' | 'sources' | 'settings' | 'taught' }
  | { name: 'paused'; note?: string }
  | { name: 'ended'; reason: string }
  | { name: 'replayed'; differenceM: number; same: boolean; seconds: number }
  | { name: 'save-failed'; retry(): void; ended: boolean; unsaved?: Arrival }

interface Hint { id: ControlId; x: number; y: number; dragging?: string }

export function SimFlight({ career, plan, onExit }: { career: Career; plan: SimPlan; onExit(exit: FlightExit): void }) {
  const voyage = plan.voyage ?? null, route = voyage?.config.route, lesson = plan.lesson ? lessonOf(plan.lesson) : null, trial = !voyage && !plan.free && !lesson
  const where = route || plan.free ? 'earth' : voyage ? 'aurora' : 'field'
  const [phase, setPhase] = useState<Phase>({ name: trial || lesson ? 'brief' : 'running' })
  const [mission, setMission] = useState<MissionView | null>(null)
  const [area, setArea] = useState<FreeView | null>(null)
  const [ops, setOps] = useState<OpsView | null>(null)
  const [tip, setTip] = useState<TipId | null>(null)
  const [task, setTask] = useState<Omit<LessonView, 'now'> | null>(null)
  const [blocked, setBlocked] = useState<{ failures: number } | null>(null)
  const [slow, setSlow] = useState<string | null>(null)
  const [assist, setAssist] = useState<AssistMode>('auto')
  const [wind, setWind] = useState<keyof typeof WINDS>('calm')
  const { units, showPerf } = useSettings()
  const [mode, setMode] = useState<AssistMode>('auto')
  const [replaying, setReplaying] = useState(false)
  const [place, setPlace] = useState<'cockpit' | 'outside'>('cockpit')
  const [panel, setPanel] = useState(isSmall)
  const [scenery, setScenery] = useState<'loading' | 'ready' | 'no-cockpit' | 'failed'>('loading')
  const [rate, setRate] = useState(1)
  const [note, setNote] = useState('')
  const [hint, setHint] = useState<Hint | null>(null)
  const stage = useRef<HTMLDivElement>(null)
  const hud = useRef<HTMLDivElement>(null)
  const flat = useRef<HTMLElement>(null)
  const marks = useRef<SVGSVGElement>(null)
  const live = useRef<ReturnType<typeof start>>(null)
  /** 화면 반복문이 읽는 최신 값. 매 프레임 다시 그리지 않으려고 React 상태와 따로 둔다. */
  const now = useRef({ phase, units, place, panel, scenery, replaying })
  now.current = { phase, units, place, panel, scenery, replaying }

  function start() {
    const canvas = document.createElement('canvas')
    canvas.width = ATLAS.w; canvas.height = ATLAS.h
    const atlas = canvas.getContext('2d', { willReadFrequently: true })!
    let scene: FlightScene | null = null
    let link: Link | null = null
    let input: ReturnType<typeof createPilotInput> | null = null
    let config: FlightConfig | null = null
    /** 기록을 재생하는 동안 보관하는 원래 비행 */
    let original: { state: SimState; frame: SimFrame; recording: Recording; ended: string | null } | null = null
    let disposed = false, raf = 0, last = performance.now(), paintedAt = 0
    let speed = 1, light = true, mapZoom = 1
    /** 배속을 쓸 수 없는 이유 */
    let limited: string | null = null
    let blockedAt = 0, shownOps = '', shownMission = '', shownArea = '', warnedEdge = false
    const spec = specOf(plan.aircraft), { controlAt, wheelAt, placeOnScreen, outlineOf } = cockpitOf(plan.aircraft)
    const calm: FlightConfig = voyage?.config ?? plan.free ?? (lesson && lessonConfig(lesson.id, plan.sessionId, 0, Date.now())) ?? { sessionId: plan.sessionId, wind: WINDS.calm, start: { place: 'runway', assist: 'auto', payloadKg: PASSENGERS_KG, fuelKg: spec.fuelCapacityKg, seed: 0 } }
    // 공중에서 시작하는 높이는 지면의 봉우리로 정하므로 Worker와 같은 자료를 본다.
    const wide = plan.free ? createEarthGround() : null
    const first = voyage?.resume ?? createHost(calm, null, null, wide).state
    const parked = toFrame(first, plan.sessionId, worldOf(calm, wide).env(first), spec)
    const looks = { cockpit: { ...HOME_VIEW }, outside: { ...OUTSIDE_VIEW } }
    let shownMode: AssistMode | null = null
    let steps = ladder(settings().quality), governor = createGovernor(steps.length), step = 0, toldSlow = false
    let sound: ReturnType<typeof createSound> = null, heard = '', wasDown = true
    /** 잃기 전에 보던 시점. 화면을 되살리면 돌아간다. */
    let restore: { place: 'cockpit' | 'outside'; panel: boolean } | null = null, rebuiltAt = -Infinity
    const frameMs: number[] = [], tickMs: number[] = [], keep = (list: number[], v: number) => { list.push(v); if (list.length > PERF_FRAMES) list.shift() }
    let perfAt = 0, perf = ''
    let noteTimer = 0, hintTimer = 0
    let coach: ReturnType<typeof createCoach> | null = null, shownTask = '', taskNow = '', tipNow: TipId | null = null
    let drag: { id: ControlId | null; x: number; y: number; from: number; moved: boolean; look?: View } | null = null

    const go = (next: Phase) => { now.current.phase = next; setPhase(next); if (next.name !== 'running') sound?.hush() }
    const say = (text: string) => { setNote(withKeys(text)); clearTimeout(noteTimer); noteTimer = window.setTimeout(() => setNote(''), NOTE_MS) }

    function open(options: { replay?: Recording; resume?: { state: SimState; inputs: Recording['inputs'] } } = {}) {
      link?.dispose()
      link = createLink({ config: config!, record: trial, ...options, spawn: spawnWorker, onNotice, onBatch })
      input = null
    }
    function onNotice(notice: 'reconnected' | 'broken') {
      dropDrag()
      if (notice === 'broken') return go({ name: 'broken' })
      if (link?.frame) input?.release(link.frame)
      feed?.hold(true)
      if (now.current.phase.name === 'running') go({ name: 'paused', note: now.current.replaying ? '비행 계산이 응답하지 않아 재생을 처음부터 다시 준비했습니다.' : '비행 계산이 응답하지 않아 마지막 정상 시점에서 다시 연결했습니다.' })
    }
    let refusedSeq = 0
    function onBatch(reply: WorkerReply) {
      if (reply.tickMs !== undefined) keep(tickMs, reply.tickMs)
      if (reply.behind && speed > 1 && !limited && now.current.phase.name === 'running') {
        speed /= 2
        setRate(speed)
        link!.run(speed)
        say(`계산이 밀려 ${speed}배속으로 낮췄습니다. 목표 판정과 계산은 건너뛰지 않습니다.`)
      }
      const refused = reply.state.rejection
      if (refused && refused.seq !== refusedSeq) { refusedSeq = refused.seq; say(refused.reason) }
      if (voyage) return onVoyage(reply)
      // 끝난 응답이 정지 직후에 도착할 수 있다. 버리면 계속하기가 되지 않는다.
      if (!reply.done || !['running', 'paused'].includes(now.current.phase.name)) return
      if (original) return finishReplay()
      const failed = reply.events.find(e => e.type === 'failed')
      dropDrag()
      go({ name: 'ended', reason: failed?.type === 'failed' ? failed.reason : '비행이 끝났습니다.' })
    }

    // ── 의뢰를 수행하는 비행. 지점을 저장하고 도착과 실패를 한 번만 기록한다.
    let goals: string[] = [...(route ?? voyage?.config.training)?.goalIds.slice(0, first.goalIndex) ?? []]
    let storedTick = first.tick, storedStage = first.ops?.stage, retry: () => void = () => {}
    /** 저장을 시도한다. 조종 권한을 잃었으면 잠그고, 저장 장애면 멈춰서 선택을 받는다. */
    async function persist<T>(task: () => Promise<T>, options: { unsaved?: Arrival; ended?: boolean } = {}): Promise<T | undefined> {
      try { return await task() } catch (e) {
        stop()
        go(e instanceof Rejection ? { name: 'lost' } : { name: 'save-failed', ended: !!options.ended, unsaved: options.unsaved, retry: () => retry() })
      }
    }
    const store = (release = false) => persist(async () => {
      const state = link?.state ?? first
      storedTick = state.tick
      storedStage = state.ops?.stage
      await career.saveSnapshot(plan.owner!.pilotId, plan.sessionId, { tick: state.tick, state: { kind: 'route', config: voyage!.config, state, online: voyage!.online } satisfies RouteSnapshot }, release)
      return true as const
    })
    function onVoyage(reply: WorkerReply) {
      // 저장하고 나가는 중에 늦게 온 응답은 버린다. 이어서 비행하면 같은 자리에서 다시 계산한다.
      if (['saving', 'lost'].includes(now.current.phase.name)) return
      for (const e of reply.events) if (e.type === 'goal') goals = [...goals, e.goalId]
      const end = reply.events.find(e => e.type === 'arrived' || e.type === 'failed')
      if (end) return void finish(end, reply.state.fuelKg)
      if (now.current.phase.name === 'running' && (reply.state.tick - storedTick >= SNAPSHOT_TICKS || reply.state.ops?.stage !== storedStage)) {
        retry = async () => { if (await store()) run() }
        void store()
      }
    }
    async function finish(event: Extract<FlightEvent, { type: 'arrived' | 'failed' }>, fuelKg: number) {
      stop()
      go({ name: 'saving' })
      retry = () => void finish(event, fuelKg)
      const { pilotId } = plan.owner!
      if (event.type === 'arrived') {
        const unsaved = { sessionId: plan.sessionId, event, goals, fuelKg }
        if (await persist(() => career.arrive(pilotId, plan.sessionId, event, goals, fuelKg), { unsaved, ended: true })) onExit({ to: 'board' })
      } else {
        const after = await persist(() => career.fail(pilotId, plan.sessionId, event), { ended: true })
        if (after) onExit({ to: 'board', failed: after.contract! })
      }
    }
    async function abandon() {
      retry = () => void abandon()
      if (await persist(() => career.cancel(plan.owner!.pilotId, voyage!.save.contract!.id))) onExit({ to: 'board' })
    }
    const order = (edge: string) => { if (now.current.phase.name === 'running') input ? input.order(edge) : say(NOT_READY) }
    const leg = route && { from: route.fromId, to: route.toId }, weather = route?.weather
    let validUtcMs = first.weather?.now.from.validUtcMs ?? weather?.from.validUtcMs ?? 0
    const feed = voyage?.online ? createWeatherFeed({
      load: () => loadWeather([leg!.from, leg!.to].map(id => portOf(id)!.data.reference), weather!.from.seed, AbortSignal.timeout(10_000)),
      onWeather: w => {
        const reason = windBlock(w, leg!, plan.aircraft)
        if (reason) return say(`새로 받은 날씨의 ${reason} 이전 날씨를 그대로 씁니다.`)
        validUtcMs = w.from.validUtcMs; order(`weather:${JSON.stringify(w)}`)
      },
      onError: () => say(`날씨를 새로 받지 못했습니다. ${new Date(validUtcMs).toISOString().slice(11, 16)} UTC 자료를 그대로 씁니다.`),
    }) : null
    feed?.start()

    function begin(chosen: AssistMode, windId: keyof typeof WINDS) {
      const { windEnuMps, gustMps } = WINDS[windId]
      config = {
        sessionId: plan.sessionId, wind: { windEnuMps, gustMps },
        start: { ...calm.start, assist: chosen, seed: crypto.getRandomValues(new Uint32Array(1))[0], startUtcMs: Date.now() },
      }
      original = null
      setReplaying(false)
      open()
      run()
    }
    /** 수업을 처음부터 시작한다. 배속과 시선도 처음으로 돌려야 이미 한 일로 넘어가지 않는다. */
    function teach() {
      config = lessonConfig(lesson!.id, plan.sessionId, crypto.getRandomValues(new Uint32Array(1))[0], Date.now())
      coach = createCoach(lesson!)
      speed = mapZoom = 1
      setRate(1)
      Object.assign(looks.cockpit, HOME_VIEW)
      Object.assign(looks.outside, OUTSIDE_VIEW)
      if (scene?.cockpit === 'ready' && !now.current.panel) show('cockpit')
      restart()
    }
    /** 해낸 단계를 넘기고, 바뀐 안내만 화면에 올린다. */
    function guideLesson(frame: SimFrame, dt: number) {
      if (!coach || now.current.scenery === 'loading') return
      const sight: Sight = { frame, place: now.current.place, cockpit: scene?.cockpit === 'ready', look: looks.cockpit, rate: speed, mapZoom, units: now.current.units }
      const finished = coach.update(sight, dt), view = coach.view(sight)
      if (view) {
        const { now: value, ...shown } = view, text = JSON.stringify(shown)
        taskNow = value
        if (text !== shownTask) { shownTask = text; setTask(shown); paintedAt = 0 }
      }
      if (!finished) return
      changeProgress({ passed: [...new Set([...progress().passed, lesson!.id])] })
      stop()
      go({ name: 'taught' })
    }
    /** 만질 조작면과 볼 화면을 조종석 위에 두른다. */
    function drawMarks() {
      const lines = marks.current?.children
      if (!lines?.length) return
      const { width, height } = area(), look = looks.cockpit
      for (const line of lines) {
        const at = inCockpit() ? outlineOf(line.getAttribute('data-mark') as ControlId | ScreenId).map(p => placeOnScreen(p, look, width / height)) : [null]
        line.setAttribute('points', at.every(p => p !== null) ? at.map(p => `${(p!.x * width).toFixed(1)},${(p!.y * height).toFixed(1)}`).join(' ') : '')
      }
    }
    /** 자유비행을 고른 곳에서 다시 시작한다. */
    function restart() {
      open()
      run()
    }
    function run() {
      ;(document.activeElement as HTMLElement | null)?.blur()
      last = performance.now()
      go({ name: 'running' })
      feed?.hold(false)
      sound ??= createSound()
      sound?.play()
      link!.run(limited ? 1 : speed)
    }
    /** 계산만 멈춘다. 창은 부르는 쪽이 정한다. */
    function stop() {
      dropDrag()
      feed?.hold(true)
      if (link?.frame && input) {
        input.release(link.frame)
        const c = input.sample(link.frame, 0)
        if (c) link.send(c)
      }
      link?.hold()
    }
    function pause(text?: string) {
      if (now.current.phase.name !== 'running' || !link) return
      stop()
      go({ name: 'paused', note: text })
      if (!voyage) return
      retry = async () => { if (await store()) go({ name: 'paused' }) }
      void store()
    }
    function replay() {
      if (!original && !link?.frame) return say(NOT_READY)
      if (!original) {
        const { phase } = now.current
        original = { state: link!.state!, frame: link!.frame!, recording: link!.recording(), ended: phase.name === 'ended' ? phase.reason : null }
      }
      setReplaying(true)
      now.current.replaying = true
      open({ replay: original.recording })
      run()
    }
    function finishReplay() {
      const { frame, recording } = original!
      const again = link!.frame!
      const same = JSON.stringify(readout(frame, 'metric')) === JSON.stringify(readout(again, 'metric')) && again.tick === frame.tick
      go({ name: 'replayed', same, differenceM: length(sub(frame.localM, again.localM)), seconds: Math.floor(recording.endTick / 60) })
    }
    /** 재생을 끝내고 원래 비행의 멈춘 자리로 돌아간다. */
    function backToFlight() {
      const { state, recording, ended } = original!
      original = null
      setReplaying(false)
      open({ resume: { state, inputs: recording.inputs } })
      go(ended ? { name: 'ended', reason: ended } : { name: 'paused' })
    }
    async function leave() {
      retry = () => void leave()
      if (voyage) {
        stop()
        go({ name: 'saving' })
        if (await store(true)) onExit({ to: 'board' })
        return
      }
      if (!plan.owner) return onExit({ to: lesson ? 'learn' : 'hangar' })
      go({ name: 'saving' })
      if (await persist(() => career.endFree(plan.owner!.pilotId, plan.sessionId))) onExit({ to: 'hangar' })
    }

    // ── 시점과 화면 명령
    const inCockpit = () => now.current.place === 'cockpit' && scene?.cockpit === 'ready'
    const show = (next: 'cockpit' | 'outside') => { now.current.place = next; setPlace(next); setHint(null); tellMissing() }
    const tellMissing = () => { if (now.current.place === 'outside' && scene?.outside === 'failed') say('기체나 비행장의 외부 모델을 불러오지 못했습니다. 계기를 보고 비행하세요.') }
    const setFlat = (next: boolean) => { now.current.panel = next; setPanel(next) }
    function ui(action: UiAction) {
      switch (action) {
        case 'pause': return pause()
        case 'unplugged': return pause('게임패드 연결이 끊겨 조종 입력을 놓았습니다. 다시 연결하거나 키보드로 계속할 수 있습니다.')
        case 'view': {
          if (now.current.place === 'cockpit') return show('outside')
          if (scene?.cockpit !== 'ready') return say(now.current.scenery === 'loading' ? '조종석을 불러오는 중입니다.' : '조종석을 불러오지 못해 외부 시점과 평면 계기를 사용합니다.')
          show('cockpit')
          return setFlat(false)
        }
        case 'home': return void Object.assign(looks[now.current.place], now.current.place === 'cockpit' ? HOME_VIEW : OUTSIDE_VIEW)
        case 'panel':
          if (!now.current.panel) show('outside')
          return setFlat(!now.current.panel)
        case 'light': light = !light; return
        case 'rate':
          speed = RATES[(RATES.indexOf(speed) + 1) % RATES.length]
          setRate(speed)
          if (now.current.phase.name === 'running') link?.run(limited ? 1 : speed)
      }
    }
    function command(id: ControlId, value?: number) {
      if (now.current.phase.name !== 'running') return
      if (now.current.replaying && id !== 'LIGHT') return say('기록을 재생하는 동안에는 조종할 수 없습니다.')
      const refused = id === 'LIGHT' ? ui('light') : input?.command(id, value)
      if (refused) say(refused)
    }
    function nudge(id: 'HDG' | 'ALT' | 'TRIM' | 'POWER', by: number) {
      if (!input) return
      command(id, { HDG: input.want.hdgDeg, ALT: input.want.altM, TRIM: input.want.trim, POWER: input.want.throttle01 }[id] + by)
    }
    function brake(down: boolean) {
      if (!input || now.current.phase.name !== 'running') return
      const refused = down ? input.grab('BRAKE') : input.drop()
      if (refused) say(refused)
    }
    const zoomMap = (deltaY: number) => { mapZoom = clamp(mapZoom * Math.exp(-deltaY * 0.0015), MAP_ZOOM.min, MAP_ZOOM.max) }

    // ── 마우스. 왼쪽은 조작면, 오른쪽은 둘러보기에만 쓴다.
    const area = () => stage.current!.getBoundingClientRect()
    const under = (e: MouseEvent, at = controlAt) => { const r = area(); return inCockpit() ? at((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, looks.cockpit, r.width / r.height) : null }
    function dropDrag() {
      clearTimeout(hintTimer)
      setHint(null)
      if (!drag) return
      drag = null
      input?.drop()
    }
    function pointerDown(e: PointerEvent) {
      if (now.current.phase.name !== 'running' || drag) return
      setHint(null)
      clearTimeout(hintTimer)
      if (e.button === 2) {
        drag = { id: null, x: e.clientX, y: e.clientY, from: 0, moved: false, look: { ...looks[now.current.place] } }
      } else if (e.button === 0) {
        const id = under(e)
        if (!id || id === 'MAP' || !input) return
        if (now.current.replaying && id !== 'LIGHT') return say('기록을 재생하는 동안에는 조종할 수 없습니다.')
        const refused = input.grab(id)
        if (refused) return say(refused)
        drag = { id, x: e.clientX, y: e.clientY, from: HELP[id].drag?.start(input.want) ?? 0, moved: false }
      } else return
      e.preventDefault()
      stage.current!.setPointerCapture(e.pointerId)
    }
    function pointerMove(e: PointerEvent) {
      if (!drag) {
        clearTimeout(hintTimer)
        setHint(null)
        const id = now.current.phase.name === 'running' ? under(e) : null
        stage.current!.style.cursor = id ? 'pointer' : ''
        if (id) { const { left, top } = area(); hintTimer = window.setTimeout(() => setHint({ id, x: e.clientX - left, y: e.clientY - top }), HINT_MS) }
        return
      }
      const { height, left, top } = area()
      const [dx, dy] = [(e.clientX - drag.x) / height, (e.clientY - drag.y) / height]
      drag.moved ||= Math.hypot(dx, dy) * height > 4
      if (drag.look) {
        const look = looks[now.current.place]
        look.yawRad = clamp(drag.look.yawRad + dx * 1.6, -2.6, 2.6)
        look.pitchRad = clamp(drag.look.pitchRad - dy * 1.2, -1.2, 1.2)
        return
      }
      const binding = HELP[drag.id!]
      if (!binding.drag || !drag.moved || !input) return
      const value = binding.drag.to(drag.from, dx, dy)
      if (value !== binding.drag.start(input.want)) command(drag.id!, value)
      setHint({ id: drag.id!, x: e.clientX - left, y: e.clientY - top, dragging: binding.drag.unit(value, now.current.units) })
    }
    function pointerUp(e: PointerEvent) {
      if (!drag) return
      const { id, moved } = drag
      dropDrag()
      if (id && !moved && HELP[id].press && e.type === 'pointerup') command(id)
    }
    const turned = createDialWheel()
    function wheel(e: WheelEvent) {
      e.preventDefault()
      if (now.current.phase.name !== 'running') return
      const id = under(e, wheelAt)
      if (id === 'MAP') return zoomMap(e.deltaY)
      if (isDial(id)) {
        const value = input && turned(id, HELP[id].drag!.start(input.want), e.deltaY, e.timeStamp)
        if (value !== null) command(id, value)
        return
      }
      const look = looks[now.current.place]
      look.zoom = clamp(look.zoom * Math.exp(-e.deltaY * 0.001), ZOOM.min, ZOOM.max)
    }

    // ── 키보드
    function keyDown(e: KeyboardEvent) {
      const { name } = now.current.phase, code = actionOf(e.code)
      const onButton = e.target instanceof HTMLButtonElement && (e.code === 'Space' || e.code === 'Enter')
      if (code === 'KeyP' && !e.repeat && !onButton) {
        if (name === 'running') pause()
        else if (name === 'paused') run()
        return
      }
      if (name !== 'running' || e.ctrlKey || e.altKey || e.metaKey) return
      // 평면 계기의 버튼에 초점이 있으면 Space와 Enter는 그 버튼의 것이다.
      if (onButton) return
      if (coach && code === 'KeyE' && !e.repeat) coach.confirm()
      const key = code && PILOT_KEYS[code]
      if (!key) return
      e.preventDefault()
      // 시점과 배속은 재생 중이거나 첫 상태를 받기 전에도 바꿀 수 있다.
      if ('ui' in key) { if (!e.repeat) ui(key.ui) } else input?.key(code, true, e.repeat)
    }
    const keyUp = (e: KeyboardEvent) => { const code = actionOf(e.code); if (code) input?.key(code, false) }
    const hidden = () => { if (document.hidden) pause() }
    const blurred = () => pause()

    // ── 화면 반복
    function paint(frame: SimFrame, text: Readout) {
      const reading: Reading = { frame, text, late: !!link?.late, light, mapZoom }
      if (inCockpit()) {
        drawAtlas(atlas, reading)
        scene!.paint(atlas.getImageData(0, 0, ATLAS.w, ATLAS.h))
      }
      for (const c of flat.current?.querySelectorAll('canvas') ?? []) drawInstrument(c.getContext('2d')!, c.dataset.screen as ScreenId, reading)
      const put = (el: Element, value: string) => { if (el.textContent !== value) el.textContent = value }
      for (const el of flat.current?.querySelectorAll<HTMLElement>('[data-now]') ?? []) put(el, HELP[el.dataset.now as ControlId].now(text, light))
      const plain: Record<string, string> = {
        airspeed: `${text.airspeed.value} ${text.airspeed.unit}`, groundspeed: `${text.groundSpeed.value} ${text.groundSpeed.unit}`,
        altitude: `${text.altitude.value} ${text.altitude.unit}`, height: `${text.height.value} ${text.height.unit}`, climb: `${text.climb.value} ${text.climb.unit}`,
        heading: text.heading, mode: text.mode, gear: text.gear, flap: text.flap, power: text.power, next: `${text.next.name} ${text.next.distance}`,
        time: text.time, alert: link?.late ? '자료 지연' : text.alerts.join(', '), light: light ? '밝게' : '어둡게', brake: text.brake, trim: text.trim,
        hdg: `${text.hdg.selected} ${text.hdg.on ? '유지 중' : '꺼짐'}`, alt: `${text.alt.selected} ${text.alt.on ? '유지 중' : '꺼짐'}`, map: mapZoom.toFixed(2),
        look: `${looks[now.current.place].yawRad.toFixed(2)} ${looks[now.current.place].pitchRad.toFixed(2)} ${looks[now.current.place].zoom.toFixed(2)}`,
        perf, lesson: taskNow, quality: `${settings().quality} ${step}`,
      }
      for (const el of hud.current?.querySelectorAll<HTMLElement>('[data-read]') ?? []) put(el, plain[el.dataset.read!] ?? '')
    }
    function loop(time: number) {
      raf = requestAnimationFrame(loop)
      const gapMs = time - last, dt = clamp(gapMs / 1000, 0, 0.1)
      last = time
      link?.check(performance.now())
      const latest = link?.frame
      if (latest && !input && !original) input = createPilotInput(plan.sessionId, latest, { pad: readGamepad, onUi: ui, onRefused: say, tune: settings, powerHeld: () => powerHeld(link?.state ?? null) })
      if (latest && input && !original && now.current.phase.name === 'running') {
        const c = input.sample(latest, dt)
        if (c) link!.send(c)
      }
      if (voyage || plan.free) watch(time, latest ?? null)
      if (latest && now.current.phase.name === 'running') { measure(time, gapMs); listen(latest); guideLesson(latest, dt) }
      drawMarks()
      if (latest && latest.assist.mode !== shownMode) { shownMode = latest.assist.mode; setMode(shownMode) }
      if (scene && now.current.scenery === 'loading' && scene.cockpit !== 'loading') {
        const next = scene.cockpit === 'ready' ? 'ready' : 'no-cockpit'
        now.current.scenery = next
        setScenery(next)
        if (restore && next === 'ready') { show(restore.place); setFlat(restore.panel); tell('3D 화면을 다시 만들었습니다.', say) }
        restore = null
        tellMissing()
        if (next === 'no-cockpit') { show('outside'); setFlat(true); say('조종석을 불러오지 못해 외부 시점과 평면 계기로 바꿨습니다.') }
      }
      // 출발 전에는 활주로에 선 기체를 보여 주며 모델을 준비한다.
      const shown = link?.view(performance.now()) ?? parked
      const state = link?.state, weather = link?.weather
      try { scene?.draw(shown, { place: now.current.place, look: looks[now.current.place], covered: now.current.panel }, light, now.current.phase.name === 'running' ? dt : 0, state && weather ? { state, weather, others: link!.others } : null) } catch (e) { console.error('3D 화면을 그리지 못했습니다.', e); rebuildScene() }
      if (time - paintedAt > PAINT_MS) { paintedAt = time; const f = latest ?? parked; paint(f, readout(f, now.current.units)) }
    }
    /** 화면 간격을 모아 품질을 조절하고, 켜 두었으면 1초마다 요약을 보인다. */
    function measure(time: number, gapMs: number) {
      keep(frameMs, gapMs)
      if (settings().adapt && scene && now.current.scenery === 'ready') governor.frame(gapMs)
      if (governor.step !== step) {
        if (governor.step > step && !toldSlow) { toldSlow = true; say('화면이 느려 품질을 한 단계 낮췄습니다. 여유가 생기면 되돌립니다.') }
        step = governor.step
        scene?.setQuality(steps[step])
      }
      if (time - perfAt < PERF_MS) return
      perfAt = time
      const frames = summarize(frameMs), ticks = summarize(tickMs), ms = (v: number | null) => v === null ? '-' : `${v.toFixed(1)} ms`
      perf = `화면 ${ms(frames.medianMs)}, 느린 5% ${ms(frames.p95Ms)}. 계산의 느린 5% ${ms(ticks.p95Ms)}. 품질 ${{ low: '낮음', medium: '중간', high: '높음' }[settings().quality]}${step ? `에서 ${step}단계 낮춤` : ''}. ${__BUILD__}`
    }
    /** 어떤 방법으로 조작했든 비행 계산이 확인한 변화에만 소리와 진동을 낸다. */
    function listen(f: SimFrame) {
      const { volume, clicks, vibration } = settings(), down = f.onGround
      sound?.update(levels(f, spec.maxMassKg), f.stall, volume)
      const next = JSON.stringify([f.gearDown, f.flapTarget, f.assist.mode, f.assist.hdgOn, f.assist.altOn, light, f.rejection?.seq])
      if (heard && next !== heard) { if (clicks) sound?.click(); if (vibration) rumble(0.25, 30) }
      heard = next
      if (down && !wasDown) { const hard = clamp(-f.climbMps / 3, 0.2, 1); sound?.thump(hard); if (vibration) rumble(hard, 180) }
      wasDown = down
    }
    function useQuality() {
      const next = ladder(settings().quality)
      if (next[0] === steps[0] && settings().adapt) return
      steps = next
      governor = createGovernor(steps.length)
      step = 0
      scene?.setQuality(steps[0])
    }
    /** 시험장 밖의 비행에서 화면 주기마다 확인하는 것: 배속 제한, 자료 대기, 구역 경계, 옆 창의 내용 */
    function watch(time: number, latest: SimFrame | null) {
      const state = link?.state
      if (!state || !latest || !link) return
      const reason = rateReason(state, latest.chart)
      if (reason !== limited) {
        if (now.current.phase.name === 'running' && !!reason !== !!limited) link.run(reason ? 1 : speed)
        limited = reason
        setSlow(reason)
      }
      blockedAt = link.ground.blocked && now.current.phase.name === 'running' ? blockedAt || time : 0
      const waiting = blockedAt > 0 && time - blockedAt > BLOCKED_MS
      setBlocked(old => !waiting ? null : old?.failures === link!.ground.failures ? old : { failures: link!.ground.failures })
      const task = latest.chart.mission
      if (task) {
        const shown = { ...task, progress01: Math.round(task.progress01 * 100) / 100 }, text = JSON.stringify(shown)
        if (text !== shownMission) { shownMission = text; setMission(shown) }
      }
      if (plan.free) {
        const view = freeView(latest), text = JSON.stringify(view)
        if (text !== shownArea) { shownArea = text; setArea(view) }
      }
      if (!route) return
      if (latest.position.world === 'earth') {
        const { lonDeg, latDeg } = geodetic(latest.position.ecefM), edge = nearEdge(packOf(regionOf(route.fromId)!.id)!.index.bounds, lonDeg, latDeg)
        if (edge && !warnedEdge) say('준비된 지형 구역의 끝에 가까워졌습니다. 벗어나면 비행이 끝나니 항로로 돌아가세요.')
        warnedEdge = edge
      }
      const view = opsView(state, link.weather, route), text = JSON.stringify(view)
      if (text !== shownOps) { shownOps = text; setOps(view) }
      if (now.current.phase.name !== 'running') return
      const seen = progress().tips, next = nextTip(tipNow, seen, { stage: view.stage, asking: view.messages.some(m => m.action), auto: latest.assist.mode === 'auto', limited: !!reason, rate: speed })
      if (next.seen !== seen) changeProgress({ tips: next.seen })
      if (next.now !== tipNow) setTip(tipNow = next.now)
    }
    function dropScene() {
      try { scene?.dispose() } catch { /* 이미 잃은 장치라 정리할 것이 없다. */ }
      scene = null
      stage.current?.replaceChildren()
    }
    /** 이미 멈춰 있으면 정지 창의 안내만 바꾼다. */
    const tell = (text: string, flying: (text: string) => void) => now.current.phase.name === 'paused' ? go({ name: 'paused', note: text }) : flying(text)
    /** 그래픽 장치가 초기화되거나 그리다 실패하면 비행을 멈춰 저장하고, 마지막 상태로 장면을 다시 만든다. 거듭 잃으면 그만둔다. */
    function rebuildScene() {
      if (disposed || !scene) return
      const again = performance.now() - rebuiltAt > REBUILD_GAP_MS
      restore ??= { place: now.current.place, panel: now.current.panel }
      if (!again) {
        loseScene()
        return tell(SCENE_LOST, pause)
      }
      rebuiltAt = performance.now()
      dropScene()
      now.current.scenery = 'loading'
      setScenery('loading')
      now.current.place = 'outside'
      setPlace('outside')
      setHint(null)
      setFlat(true)
      tell('그래픽 장치가 초기화되어 비행을 멈추고 3D 화면을 다시 만들고 있습니다. 준비되면 계속하세요.', pause)
      openScene()
    }
    /** 3D를 쓸 수 없으면 비행은 두고 평면 계기로 바꾼다. */
    function loseScene() {
      dropScene()
      restore = null
      if (disposed) return
      now.current.scenery = 'failed'
      setScenery('failed')
      show('outside')
      setFlat(true)
      say('3D 화면을 표시할 수 없어 평면 계기로 바꿨습니다.')
    }

    const openScene = () => void import('../render/flightScene').then(m => disposed ? null : m.createFlightScene(stage.current!, where, plan.aircraft, settings().lowData)).then(made => {
      if (!made) return
      if (disposed) return made.dispose()
      scene = made
      made.setQuality(steps[step])
      made.onLost(() => { if (scene === made) rebuildScene() })
    }).catch(e => {
      console.error('3D 화면을 만들지 못했습니다.', e)
      const rebuilding = !!restore
      loseScene()
      if (rebuilding && now.current.phase.name === 'paused') go({ name: 'paused', note: SCENE_LOST })
    })
    openScene()
    const stopSettings = onSettings(useQuality)

    if (isSmall()) show('outside')
    const surface = stage.current!
    const menu = (e: Event) => e.preventDefault()
    const stopListening = plan.owner ? onOtherTab(async () => {
      if (['saving', 'lost'].includes(now.current.phase.name)) return
      const owner = await career.sessionOf(plan.owner!.pilotId).catch(() => plan.sessionId)
      if (owner !== plan.sessionId && now.current.phase.name !== 'saving') { stop(); go({ name: 'lost' }) }
    }) : () => {}
    addEventListener('keydown', keyDown)
    addEventListener('keyup', keyUp)
    addEventListener('blur', blurred)
    document.addEventListener('visibilitychange', hidden)
    surface.addEventListener('pointerdown', pointerDown)
    surface.addEventListener('pointermove', pointerMove)
    surface.addEventListener('pointerup', pointerUp)
    surface.addEventListener('pointercancel', pointerUp)
    surface.addEventListener('wheel', wheel, { passive: false })
    surface.addEventListener('contextmenu', menu)
    raf = requestAnimationFrame(loop)
    if (voyage) {
      config = voyage.config
      open(voyage.resume ? { resume: { state: voyage.resume, inputs: [] } } : {})
      retry = async () => { if (await store()) run() }
      if (voyage.resume) { feed?.hold(true); go({ name: 'paused', note: '저장한 지점에서 이어집니다. 준비되면 계속하세요.' }) } else run()
      // 첫 상태를 받기 전에 창이 닫혀도 고른 조건으로 이어지게 한다.
      void store()
    } else if (plan.free) {
      config = plan.free
      restart()
    }

    return {
      order, restart, abandon, back: () => go({ name: 'paused' }), ask: (name: 'cancelling' | 'sources' | 'settings') => { if (now.current.phase.name === 'running') pause(); go({ name }) }, retryGround: () => link?.retryGround(), retry: () => retry(),
      begin, teach, confirmStep: () => coach?.confirm(), skipStep: () => coach?.skip(),
      closeTip() { if (tipNow) changeProgress({ tips: [...progress().tips, tipNow] }); setTip(tipNow = null) },
      run, pause, replay, backToFlight, leave, ui, command, nudge, brake, zoomMap,
      engageAuto() {
        if (!input) return say(NOT_READY)
        input.engageAuto()
        run()
      },
      dispose() {
        disposed = true
        cancelAnimationFrame(raf)
        clearTimeout(noteTimer); clearTimeout(hintTimer)
        link?.dispose()
        feed?.dispose()
        try { scene?.dispose() } catch { /* 그래픽 장치를 이미 잃었다. */ }
        sound?.dispose()
        stopSettings()
        stopListening()
        removeEventListener('keydown', keyDown)
        removeEventListener('keyup', keyUp)
        removeEventListener('blur', blurred)
        document.removeEventListener('visibilitychange', hidden)
        surface.removeEventListener('pointerdown', pointerDown)
        surface.removeEventListener('pointermove', pointerMove)
        surface.removeEventListener('pointerup', pointerUp)
        surface.removeEventListener('pointercancel', pointerUp)
        surface.removeEventListener('wheel', wheel)
        surface.removeEventListener('contextmenu', menu)
      },
    }
  }

  useEffect(() => {
    const flight = live.current = start()
    return flight.dispose
    // 비행 한 번에 한 번만 시작한다. App이 세션 ID를 key로 준다.
  }, [])

  const after = lesson && nextLesson(lesson.id)
  const read = (name: string, label: string) => <span><small>{label}</small><b data-read={name} /></span>
  const compact = place === 'cockpit' && scenery === 'ready'
  const quit = voyage ? '저장 후 나가기' : plan.owner ? '격납고로 복귀' : lesson ? '수업 끝내기' : '시험 비행 끝내기'
  /** 비행 중 버튼이 초점을 가져가면 Space 제동이 버튼을 누르므로 마우스로는 초점을 주지 않는다. */
  const quiet = { onMouseDown: (e: React.MouseEvent) => e.preventDefault() }

  return (
    <main className="sim" data-place={place} data-panel={panel} data-scene={scenery} data-replay={replaying}>
      <div ref={stage} className="stage" />
      {task && <svg ref={marks} className="sim-marks" aria-hidden="true">{task.mark.map(id => <polygon key={id} data-mark={id} />)}</svg>}
      <div ref={hud}>
        {lesson && task && phase.name !== 'brief' && phase.name !== 'taught' && <LessonPanel name={lesson.name} view={task} onConfirm={() => live.current?.confirmStep()} onSkip={() => live.current?.skipStep()} onLeave={() => live.current?.leave()} />}
        <div className="sim-top">
          <b>{replaying ? '기록 재생' : plan.title}</b><span data-read="next" /><span data-read="time" /><span>{slow ?? `${rate}배속`}</span>
        </div>
        {/* 3D 계기나 평면 계기가 보이면 같은 값을 화면 낭독기에만 남긴다. 계기는 그림이라 읽을 수 없다. */}
        <div className={compact || panel ? 'readings hidden' : 'readings'} aria-label="비행 정보" role="group">
          <div>{read('airspeed', '대기속도')}{read('groundspeed', '지면속도')}{read('power', '출력')}</div>
          <div>{read('heading', '방향')}{read('mode', '조종 보조')}{read('gear', '착륙 장치')}{read('flap', '플랩')}</div>
          <div>{read('altitude', { earth: '고도 (평균 해면)', aurora: '고도 (훈련 기준면)', field: '고도 (시험장 기준면)' }[where])}{read('height', '지면 위 높이')}{read('climb', '상승률')}</div>
        </div>
        <div hidden>
          {['light', 'brake', 'trim', 'hdg', 'alt', 'map', 'look', 'quality'].map(n => <span key={n} data-read={n} />)}
        </div>
        <div className="sim-alert" role="alert" data-read="alert" />
        {showPerf && <div className="sim-perf" data-read="perf" />}
      </div>
      {note && <div className="sim-note" role="status">{note}</div>}
      {scenery === 'loading' && <div className="sim-loading" role="status">3D 화면을 불러오는 중입니다. 비행은 먼저 시작할 수 있습니다.</div>}
      {hint && (
        <div className="sim-hint" style={{ left: hint.x, top: hint.y }}>
          <b>{HELP[hint.id].name}</b>
          <HintValue id={hint.id} hud={hud} />
          {hint.dragging ? <span>희망 {hint.dragging}</span> : <small>{withKeys(HELP[hint.id].how)}</small>}
        </div>
      )}
      {ops && <OpsPanel view={ops} tip={TIPS.find(t => t.id === tip)?.text ?? null} onOrder={edge => live.current?.order(edge)} onTip={() => live.current?.closeTip()} />}
      {mission && <MissionPanel mission={mission} onRespond={() => live.current?.order('ops:respond')} />}
      {area && <FreePanel view={area} />}
      {blocked && phase.name === 'running' && (
        <div className="sim-wait" role="alert">
          <b>지면 자료를 기다리고 있습니다</b>
          <span>{blocked.failures ? '자료를 받지 못해 다시 요청하고 있습니다. ' : ''}기체와 {voyage ? '의뢰 시계' : '시계'}를 멈췄습니다. 자료가 오면 그대로 이어집니다.</span>
          <div className="actions">
            <button onClick={() => live.current?.retryGround()}>다시 시도</button>
            <button onClick={() => live.current?.leave()}>{quit}</button>
          </div>
        </div>
      )}
      {where === 'earth' && <button className="sim-credit" {...quiet} onClick={() => live.current?.ask('sources')}>{SHORT_CREDIT}</button>}
      <div className="sim-tools">
        {mode === 'auto' && !replaying && phase.name === 'running' && <button className="primary" {...quiet} onClick={() => live.current?.command('ASSIST')}>조종 인수 ({boundName('KeyH')})</button>}
        <button {...quiet} onClick={() => live.current?.ui('view')}>{place === 'cockpit' ? '외부 시점' : '조종석'} ({boundName('KeyC')})</button>
        <button {...quiet} aria-pressed={panel} onClick={() => live.current?.ui('panel')}>평면 계기 ({boundName('KeyI')})</button>
        <button {...quiet} onClick={() => live.current?.pause()}>정지 ({boundName('KeyP')})</button>
      </div>
      {panel && <FlatPanel root={flat} mark={task?.mark} onCommand={(id, v) => live.current?.command(id, v)} onNudge={(id, by) => live.current?.nudge(id, by)}
        onBrake={down => live.current?.brake(down)} onWheelMap={d => live.current?.zoomMap(d)} />}

      {lesson && phase.name === 'brief' && (
        <Modal title={plan.title} onClose={() => live.current?.leave()}>
          <p>{lesson.about}</p>
          <p>약 {lesson.minutes}분 걸립니다. 왼쪽 위의 안내대로 해내면 다음 단계로 넘어갑니다. 합성 시험 비행장이며 실제 비행 훈련에 쓸 수 없습니다.</p>
          <div className="actions">
            {/* 준비되면 버튼을 새로 그려 초점을 준다. 공중에서 시작하는 수업이 화면 없이 흘러가지 않게 한다. */}
            <button key={String(scenery === 'loading')} className="primary" autoFocus disabled={scenery === 'loading'} onClick={() => live.current?.teach()}>{scenery === 'loading' ? '화면을 준비하는 중' : '수업 시작'}</button>
            <button onClick={() => live.current?.leave()}>취소</button>
          </div>
        </Modal>
      )}
      {lesson && phase.name === 'taught' && (
        <Modal title={`${lesson.name} 수업을 마쳤습니다`} onClose={() => live.current?.leave()}>
          <p>{after ? `다음은 ‘${after.name}’입니다. ${after.about}` : '이제 의뢰를 받아 떠날 수 있습니다. 처음에는 입문 보조에 맡기고 원하는 때에 조종을 넘겨받으세요.'}</p>
          <div className="actions column">
            {after ? <button className="primary" autoFocus onClick={() => onExit({ to: 'learn', next: after.id })}>다음 수업 시작</button>
              : <button className="primary" autoFocus onClick={() => onExit({ to: 'board' })}>의뢰 게시판으로</button>}
            <button onClick={() => live.current?.teach()}>이 수업 다시 하기</button>
            <button onClick={() => live.current?.leave()}>수업 목록으로</button>
          </div>
        </Modal>
      )}
      {trial && phase.name === 'brief' && (
        <Modal title={plan.title} onClose={() => live.current?.leave()}>
          <p>경력과 관계없는 연습입니다. 보수와 기록이 남지 않습니다. 합성 시험 비행장이며 실제 지형과 기체 성능이 아닙니다.</p>
          <AssistPick value={assist} auto="이륙부터 장주 비행, 착륙까지 보조가 조종합니다." onChange={setAssist} />
          <fieldset><legend>바람</legend>
            {(Object.keys(WINDS) as (keyof typeof WINDS)[]).map(id => (
              <label key={id} className="check"><input type="radio" name="wind" checked={wind === id} onChange={() => setWind(id)} />{WINDS[id].name}</label>))}
          </fieldset>
          <div className="actions">
            <button className="primary" onClick={() => live.current?.begin(assist, wind)}>비행 시작</button>
            <button onClick={() => live.current?.leave()}>취소</button>
          </div>
        </Modal>
      )}
      {phase.name === 'paused' && (
        <Modal title={replaying ? '재생을 멈췄습니다' : '비행을 멈췄습니다'} onClose={() => live.current?.run()}>
          {phase.note && <p className="callout" role="alert">{phase.note}</p>}
          <div className="actions column">
            <button className="primary" onClick={() => live.current?.run()}>{replaying ? '계속 재생' : '계속 비행'}</button>
            <button onClick={() => live.current?.ask('settings')}>설정</button>
            <p>현재 목표: {task?.text ?? mission?.target ?? hud.current?.querySelector('[data-read=next]')?.textContent}</p>
            {replaying ? <button onClick={() => live.current?.backToFlight()}>재생 끝내고 비행으로</button> : <>
              {mode !== 'auto' && <button onClick={() => live.current?.engageAuto()}>입문 보조에 조종 맡기기</button>}
              {trial && <button onClick={() => live.current?.replay()}>처음부터 기록 재생</button>}
              <button onClick={() => live.current?.leave()}>{quit}</button>
              {voyage && <button onClick={() => live.current?.ask('cancelling')}>운항 중단</button>}
            </>}
          </div>
          <PilotKeys />
        </Modal>
      )}
      {phase.name === 'ended' && (
        <Modal title="비행이 끝났습니다" onClose={() => {}}>
          <p>{phase.reason}</p>
          <div className="actions column">
            <button className="primary" onClick={() => lesson ? live.current?.teach() : trial ? live.current?.begin(assist, wind) : live.current?.restart()}>{lesson ? '수업 처음부터 다시' : '출발지에서 다시 시작'}</button>
            {trial && <button onClick={() => live.current?.replay()}>처음부터 기록 재생</button>}
            <button onClick={() => live.current?.leave()}>{quit}</button>
          </div>
        </Modal>
      )}
      {phase.name === 'replayed' && (
        <Modal title="재생을 마쳤습니다" onClose={() => live.current?.backToFlight()}>
          <p>{phase.same && phase.differenceM <= 1 ? '같은 입력으로 같은 비행이 재현됐습니다.' : '기록한 비행과 다른 결과가 나왔습니다.'}</p>
          <Facts rows={[['재생한 시간', `${phase.seconds}초`], ['마지막 위치 차이', `${phase.differenceM.toFixed(3)} m`], ['마지막 계기', phase.same ? '모두 일치' : '다름']]} />
          <div className="actions">
            <button className="primary" onClick={() => live.current?.backToFlight()}>비행으로 돌아가기</button>
            <button onClick={() => live.current?.replay()}>다시 재생</button>
          </div>
        </Modal>
      )}
      {phase.name === 'settings' && <SettingsPanel onClose={() => live.current?.back()} />}
      {phase.name === 'cancelling' && <Cancelling save={voyage!.save} onClose={() => live.current?.back()} onConfirm={() => live.current?.abandon()} />}
      {phase.name === 'sources' && (
        <Modal title="자료 출처와 이용 조건" onClose={() => live.current?.back()}>
          <div className="sources">{SOURCES.map(s => (
            <section key={s.name}>
              <h3><a href={s.termsUrl} target="_blank" rel="noreferrer">{s.name}</a></h3>
              <p>{s.use}. {s.scope}. {s.limit}.</p><small>{s.credit}</small>
            </section>))}</div>
          <p className="hint">{MADE_HERE}</p>
          <p className="hint">건물 높이와 노면 표시는 추정한 값입니다. 실제 항법에 사용할 수 없습니다.</p>
          <div className="actions"><button className="primary" onClick={() => live.current?.back()}>닫기</button></div>
        </Modal>
      )}
      {voyage && phase.name === 'save-failed' && (
        <SaveFailed career={career} pilotId={plan.owner!.pilotId} ended={phase.ended} unsaved={phase.unsaved} onRetry={phase.retry} onContinue={() => live.current?.run()} />)}
      {voyage && phase.name === 'lost' && <Lost onExit={() => onExit({ to: 'board' })} />}
      {!voyage && phase.name === 'save-failed' && (
        <Modal title="자유비행을 끝내지 못했습니다" onClose={() => {}}>
          <p>저장소에 접근하지 못했습니다. 저장 공간을 확인하고 다시 시도하세요. 경력과 기체 기록은 바뀌지 않았습니다.</p>
          <div className="actions"><button className="primary" onClick={() => phase.retry()}>다시 시도</button><button onClick={() => onExit({ to: 'hangar' })}>격납고로 나가기</button></div>
        </Modal>
      )}
      {phase.name === 'broken' && (
        <Modal title="비행 계산을 시작하지 못했습니다" onClose={() => live.current?.leave()}>
          <p>비행 계산 프로그램이 응답하지 않습니다. 페이지를 새로 고침한 뒤 다시 시도하세요.</p>
          <div className="actions"><button className="primary" onClick={() => live.current?.leave()}>{quit}</button></div>
        </Modal>
      )}
      {!voyage && phase.name === 'lost' && (
        <Modal title="다른 창에서 조종하고 있습니다" onClose={() => onExit({ to: 'hangar' })}>
          <p>이 창의 자유비행은 끝났습니다. 경력과 기체 기록은 바뀌지 않았습니다.</p>
          <div className="actions"><button className="primary" onClick={() => onExit({ to: 'hangar' })}>격납고로 복귀</button></div>
        </Modal>
      )}
    </main>
  )
}

/** 도움말의 현재값. 숨은 표시 영역의 값을 읽어 계기와 항상 같게 한다. */
function HintValue({ id, hud }: { id: ControlId; hud: React.RefObject<HTMLDivElement | null> }) {
  const [value, setValue] = useState('')
  useEffect(() => {
    const field: Record<ControlId, string> = { POWER: 'power', GEAR: 'gear', FLAP: 'flap', TRIM: 'trim', HDG: 'hdg', ALT: 'alt', LIGHT: 'light', MAP: 'next', ASSIST: 'mode', BRAKE: 'brake' }
    const update = () => setValue(hud.current?.querySelector(`[data-read=${field[id]}]`)?.textContent ?? '')
    update()
    const timer = setInterval(update, 100)
    return () => clearInterval(timer)
  }, [id, hud])
  return <span>현재 {value}</span>
}

const KEY_ROWS = [
  ['{ArrowUp} {ArrowDown}', '기수 내림, 올림'], ['{ArrowLeft} {ArrowRight}', '기울이기'], ['{KeyA} {KeyD}', '좌우 방향타, 지상 조향'], ['{KeyW} {KeyS}', '출력'], ['{Space}', '제동'], ['{KeyG}, {KeyF}', '착륙 장치, 플랩'],
  ['{PageUp}, {PageDown}', '트림'], ['{KeyH}', '조종 보조 전환'], ['{KeyR}, {KeyV}', '방향 유지, 고도 유지'], ['{Comma} {Period}   {BracketLeft} {BracketRight}', '유지할 방향, 고도 선택'], ['{KeyL}, {KeyT}', '계기 조명, 배속'], ['{KeyE}', '관제와 호출에 응답, 빛 표식'],
  ['{KeyC}, {KeyI}, {Home}', '시점, 평면 계기, 시선 복원'],
] as [string, string][]
const PilotKeys = () => (
  <details><summary>조작 방법</summary>
    <Facts rows={KEY_ROWS.map(([keys, what]) => [withKeys(keys), what])} />
    <p className="hint">조종석에서는 레버와 노브를 마우스로 끌고 스위치를 누를 수 있습니다. 방향과 고도는 노브, 이름표나 선택값 위에서 휠을 굴려도 바뀌며 빠르게 굴리면 크게 바뀝니다. 오른쪽 버튼으로 끌면 둘러보고 휠로 확대합니다. 표준 배열 게임패드는 왼쪽 스틱이 조종간, 트리거가 출력입니다.</p>
  </details>
)
