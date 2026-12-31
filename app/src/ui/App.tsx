import { useCallback, useEffect, useRef, useState } from 'react'
import { aircraft, level, money, Rejection } from '../domain/pilot'
import type { AircraftId, Save } from '../domain/types'
import type { Career } from '../storage/career'
import { airportName, REGIONS, regionOf } from '../world/regions'
import { Board } from './Board'
import { onOtherTab } from './channel'
import { Flight, type FlightExit, type FlightPlan } from './Flight'
import { Hangar } from './Hangar'
import { Guide, Learn } from './Learn'
import { Logbook } from './Logbook'
import { Operation, Result, type Outcome } from './Operation'
import type { Screen } from './parts'
import { SimFlight, type SimPlan } from './SimFlight'
import { MIGRATION_NOTE, prototypeSummary, readPrototype, Saves } from './Saves'
import { SettingsPanel, useSettings } from './SettingsPanel'
import { loadWeather } from '../weather/openMeteo'
import { fixedWeather } from '../weather/weather'
import { lessonOf, type LessonId } from '../tutorial/lessons'
import type { LonLat } from '../world/airport/graph'
import { portOf } from '../world/airport/port'
import { openAll, openRegion } from '../world/packs'
import { departBlock, freeConfig, payloadOf, routeSnapshot, startFuelKg, utcAt, voyageOf, zoneOf, type FreeChoice, type RouteChoice, type RouteSnapshot } from './voyage'
import { jobName, routeText } from './text'

type View = 'board' | 'hangar' | 'log' | 'learn'
interface Notice { text: string; retry?: () => void }

export function App({ career }: { career: Career }) {
  const [save, setSave] = useState<Save | null>(null)
  const [prototype, setPrototype] = useState<string | null>(null)
  const [view, setView] = useState<View>('board')
  const [flight, setFlight] = useState<FlightPlan | null>(null)
  const [sim, setSim] = useState<SimPlan | null>(null)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [focus, setFocus] = useState<AircraftId | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [saves, setSaves] = useState(false)
  const [tuning, setTuning] = useState(false)
  useSettings()
  const [busy, setBusy] = useState(false)
  const working = useRef(false)
  /** 이 창의 조종사. 다른 창에서 조종사를 바꿔도 이 창의 운항과 정산은 그대로 이어진다. */
  const mine = useRef<string | undefined>(undefined)

  const refresh = useCallback(async () => {
    const old = readPrototype()
    let loaded = await career.load(mine.current)
    if (!loaded && old && prototypeSummary(old)) return setPrototype(old)
    loaded ??= await career.ensurePilot()
    mine.current = loaded.pilot.id
    setSave(loaded)
  }, [career])

  useEffect(() => {
    const load = () => { refresh().catch(() => setNotice({ text: '저장소를 읽지 못했습니다. 브라우저의 저장소 설정을 확인하세요.', retry: load })) }
    load()
    return onOtherTab(load)
  }, [refresh])

  const run: Screen['run'] = async task => {
    if (working.current) return
    working.current = true
    setBusy(true)
    setNotice(null)
    try {
      const value = await task()
      await refresh().catch(() => setNotice({ text: '저장했지만 최신 기록을 다시 읽지 못했습니다. 페이지를 새로 고침하세요.' }))
      return value
    } catch (e) {
      const known = e instanceof Rejection || (e instanceof Error && e.name === 'Error')
      setNotice({ text: known ? (e as Error).message : '저장하지 못했습니다. 기록은 바뀌지 않았습니다. 저장 공간을 확인하고 다시 시도하세요.' })
      await refresh().catch(() => {})
    } finally {
      working.current = false
      setBusy(false)
    }
  }

  const switchPilot: Screen['switchPilot'] = task => run(async () => {
    const value = await task()
    mine.current = undefined
    setOutcome(null)
    setFocus(null)
    return value
  })

  const banner = notice && (
    <div className="notice" role="alert">
      <span>{notice.text}</span>
      {notice.retry && <button onClick={notice.retry}>다시 시도</button>}
      <button onClick={() => setNotice(null)}>닫기</button>
    </div>
  )

  if (!save && prototype) {
    return (
      <main className="start">{banner}
        <article className="sheet">
          <h1>시제품 기록이 있습니다</h1>
          <p>{prototypeSummary(prototype)}</p>
          <p>이 기록을 본편으로 옮기거나 3,000 CR로 새 경력을 시작할 수 있습니다. 시제품의 원래 저장은 바뀌지 않습니다.</p>
          <div className="actions">
            <button className="primary" autoFocus disabled={busy} onClick={async () => {
              if (await run(() => career.importSave(prototype))) setNotice({ text: MIGRATION_NOTE })
            }}>기록 이어받기</button>
            <button disabled={busy} onClick={() => run(() => career.ensurePilot())}>새 경력 시작</button>
          </div>
        </article>
      </main>
    )
  }
  if (!save) return <main className="start">{banner}<p>기록을 불러오는 중입니다.</p></main>

  const { pilot, contract, session } = save
  const screen: Screen = { career, save, busy, run, switchPilot }

  /** 고른 날씨. 온라인은 출발 기록을 남기기 전에 받아서, 실패하면 아무것도 바꾸지 않고 고정 날씨를 권한다. */
  const weatherFor = async ({ weather, time }: Pick<RouteChoice, 'weather' | 'time'>, zone: string, places: readonly [LonLat, LonLat]) => {
    const seed = crypto.getRandomValues(new Uint32Array(1))[0]
    if (weather !== 'online') { const w = fixedWeather(weather, seed, utcAt(zone, time, Date.now())); return { from: w, to: w } }
    try { return await loadWeather(places, seed, AbortSignal.timeout(10_000)) } catch {
      throw new Error('온라인 날씨를 받지 못했습니다. 다시 시도하거나 날씨에서 맑음 같은 고정 날씨를 고르세요.')
    }
  }
  /** 비행에 필요한 자료를 출발 기록보다 먼저 연다. 받지 못하면 아무것도 바꾸지 않는다. */
  const opened = (task: Promise<void>) => task.catch(() => { throw new Error('지형 자료를 열지 못했습니다. 연결을 확인하고 다시 시도하세요.') })
  /** route가 null이면 합성 풍경의 단축 운항이다. 저장한 지점이 있으면 그 비행의 종류를 따른다. */
  const takeOff = async (route: RouteChoice | null, aid = true) => {
    const planned = contract!.legs[contract!.activeIndex], { aircraft: craft, kind, world } = contract!
    const ready = await run(async () => {
      if (world === 'earth') await opened(openRegion(regionOf(planned.from)!.id))
      const [a, b] = [planned.from, planned.to].map(portOf)
      const weather = route && a && b ? await weatherFor(route, a.timezone, [a.data.reference, b.data.reference]) : null
      // 출발 기록을 남기기 전에 확인한다. 온라인 날씨는 받아 봐야 바람을 알 수 있다.
      const reason = weather && departBlock(weather, planned, craft, payloadOf(kind, route!.cargoKg), Math.max(startFuelKg(save), route!.fuelKg))
      if (reason) throw new Error(`${reason} 날씨를 바꿔 다시 출발할 수도 있습니다.`)
      const first = route && ((after: Save, sessionId: string) => {
        const { config, online } = voyageOf(after, sessionId, route, weather, Date.now())
        return { tick: 0, state: { kind: 'route', config, state: null, online } satisfies RouteSnapshot }
      })
      return career.depart(pilot.id, first ?? undefined)
    })
    if (!ready) return
    const c = ready.save.contract!
    const leg = c.legs[c.activeIndex]
    const title = `${jobName(c.kind)} ${routeText([leg.from, leg.to])}`
    setOutcome(null)
    const voyage = routeSnapshot(ready.snapshot?.state, ready.save, ready.session.id)
    if (voyage) return setSim({ sessionId: ready.session.id, title, aircraft: c.aircraft, owner: { pilotId: pilot.id }, voyage })
    setFlight({
      title, snapshot: ready.snapshot, save: ready.save,
      setup: {
        sessionId: ready.session.id, aircraft: c.aircraft, aid, goalIds: leg.goalIds, toAirportId: leg.to,
        regionIndex: c.world === 'earth' ? REGIONS.indexOf(regionOf(leg.from)!) : 0,
      },
    })
  }

  const freeFlight = async (airframeId: string, choice: FreeChoice) => {
    const { from } = choice
    const ready = await run(async () => {
      await opened(openAll())
      const at: LonLat = 'airportId' in from ? portOf(from.airportId)!.data.reference : [from.lonDeg, from.latDeg]
      const weather = await weatherFor(choice, zoneOf(from), [at, at])
      return { ...await career.startFree(pilot.id, airframeId), weather }
    })
    if (!ready) return
    const { spec } = ready.save.airframes.find(a => a.id === airframeId)!, sessionId = ready.session.id
    setFocus(spec)
    setSim({ sessionId, title: `${aircraft(spec).name} 자유비행`, aircraft: spec, owner: { pilotId: pilot.id }, free: freeConfig(sessionId, spec, choice, ready.weather, Date.now()) })
  }

  const learn = (lesson: LessonId) => setSim({ sessionId: crypto.randomUUID(), title: `${lessonOf(lesson).name} 수업`, aircraft: 'hani12', owner: null, lesson })

  const land = async (exit: FlightExit) => {
    setFlight(null)
    setView(exit.to)
    if (exit.to === 'learn' && exit.next) learn(exit.next)
    if (exit.to === 'board' && exit.failed) setOutcome({ kind: 'failed', contract: exit.failed })
    await refresh().catch(() => setNotice({ text: '최신 기록을 읽지 못했습니다. 페이지를 새로 고침하세요.' }))
  }

  if (flight) return <Flight key={flight.setup.sessionId} career={career} plan={flight} onExit={land} />

  if (sim) {
    return <SimFlight key={sim.sessionId} career={career} plan={sim} onExit={exit => { setSim(null); void land(exit) }} />
  }

  const open = (next: View) => { setOutcome(null); setFocus(null); setView(next) }
  return (
    <>
      <header>
        <strong className="brand">WAYPOINT</strong>
        <span>현재 공항 <b>{airportName(pilot.airportId)}</b></span>
        <nav>
          {([['board', '의뢰'], ['hangar', '격납고'], ['log', '비행 일지'], ['learn', '튜토리얼']] as const).map(([id, name]) =>
            <button key={id} aria-current={view === id ? 'page' : undefined} onClick={() => open(id)}>{name}</button>)}
        </nav>
        <span className="stats">
          <span>레벨 <b>{level(pilot.xp)}</b></span><span><b>{pilot.xp}</b> XP</span><span>평판 <b>{pilot.reputation}</b></span>
          <b className="fee" data-testid="credits">{money(pilot.credits)}</b>
        </span>
      </header>
      {banner}
      {session?.mode === 'free' && (
        <div className="notice" role="status">
          <span>다른 창에서 자유비행 중이거나 지난 자유비행이 정리되지 않았습니다. 끝내야 의뢰와 거래를 진행할 수 있습니다.</span>
          <button disabled={busy} onClick={() => run(() => career.endFree(pilot.id, session.id))}>자유비행 끝내기</button>
        </div>
      )}
      <Guide save={save} invite={view === 'board'} onLesson={learn} />
      <main>
        {view === 'learn' ? <Learn save={save} onLesson={learn} onBoard={() => open('board')} />
          : view === 'log' ? <Logbook {...screen} onBoard={() => open('board')} />
          : view === 'hangar' ? <Hangar key={pilot.id} {...screen} focus={focus} onFree={freeFlight}
              onTrial={() => setSim({ sessionId: crypto.randomUUID(), title: '하늬 12 시험 비행', aircraft: 'hani12', owner: null })} />
          : outcome ? <Result {...screen} outcome={outcome} onNext={() => setOutcome(null)} onHangar={() => open('hangar')}
              onRetry={async () => {
                const c = outcome.contract
                const stops = [c.legs[c.activeIndex].from, c.legs[c.activeIndex].to]
                const again = await run(() => career.accept(pilot.id, crypto.randomUUID(), `${c.kind}${c.legs[c.activeIndex].dueSimSec === null ? '' : '!'}:${stops.join('>')}`, c.assignment))
                if (again) setOutcome(null)
              }} />
          : contract ? <Operation key={contract.id + contract.activeIndex} {...screen} contract={contract} onDepart={takeOff} onPaid={setOutcome} />
          : <Board key={pilot.id + pilot.airportId} {...screen} />}
      </main>
      <footer>
        <span role="status">{busy ? '저장하는 중' : '이 브라우저에 저장됨'}</span>
        <span className="narrow">비행에는 PC 키보드가 필요합니다.</span>
        <button onClick={() => setTuning(true)}>설정</button>
        <button onClick={() => setSaves(true)}>저장 관리</button>
      </footer>
      {tuning && <SettingsPanel onClose={() => setTuning(false)} />}
      {saves && <Saves {...screen} onClose={() => setSaves(false)} onNotice={text => setNotice({ text })} />}
    </>
  )
}
