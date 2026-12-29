import { readFileSync } from 'node:fs'
import { describe, expect, test, vi } from 'vitest'
import { HANI12 } from '../src/aircraft/hani12'
import { AIRCRAFT } from '../src/aircraft/specs'
import { ATLAS, cockpitOf, HOME_VIEW, LABEL_PX, REGIONS, SCREEN_PX, type Cockpit, type View } from '../src/cockpit/layout'
import { HELP } from '../src/cockpit/bindings'
import type { V3 } from '../src/domain/types'
import { toFrame, type SimFrame } from '../src/sim/frame'
import { createHost } from '../src/sim/host'
import { createPilotInput, readGamepad, rumble, type PadState, type Tuning } from '../src/input/pilotInput'
import { testFieldEnvironment } from '../src/world/testField'

const WIDE = 16 / 9
const { CONTROLS, controlAt, EYE, placeOnScreen, SCREENS } = cockpitOf('hani12')
const CRAFT = Object.keys(AIRCRAFT) as (keyof typeof AIRCRAFT)[]
const wind = { windEnuMps: [0, 0, 0] as const, gustMps: 0 }

describe('조종석 배치', () => {
  test('시선 초기화 상태의 16대9 화면에서 명세의 비율을 지킨다', () => {
    const box = (id: keyof typeof SCREENS) => {
      const corners = SCREENS[id]!.corners.map(p => placeOnScreen(p, HOME_VIEW, WIDE)!)
      return { left: Math.min(...corners.map(c => c.x)), right: Math.max(...corners.map(c => c.x)), top: Math.min(...corners.map(c => c.y)), bottom: Math.max(...corners.map(c => c.y)) }
    }
    const [primary, map, engine, mode] = [box('PRIMARY'), box('MAP'), box('ENGINE'), box('MODE')]
    expect(mode.top).toBeGreaterThanOrEqual(0.48)
    expect(mode.bottom).toBeLessThanOrEqual(0.56 + 1e-9)
    for (const s of [primary, map, engine]) expect(s.top).toBeGreaterThanOrEqual(0.56)
    // 칸은 40, 35, 25%이고 화면은 자기 칸 안에 들어간다.
    expect([REGIONS.primary, REGIONS.map, REGIONS.engine]).toEqual([[0, 0.4], [0.4, 0.75], [0.75, 1]])
    for (const [s, [from, to]] of [[primary, REGIONS.primary], [map, REGIONS.map], [engine, REGIONS.engine]] as const) {
      expect(s.left).toBeGreaterThanOrEqual(from)
      expect(s.right).toBeLessThanOrEqual(to)
      expect(s.right - s.left).toBeGreaterThan((to - from) * 0.85)
    }
    for (const id of ['POWER', 'FLAP', 'TRIM'] as const) expect(placeOnScreen(CONTROLS[id].centerM, HOME_VIEW, WIDE)!.y).toBeGreaterThan(primary.bottom)
  })

  test('수평 비행의 지평선은 외부 시야 안에 있다', () => {
    const far = placeOnScreen([10_000, 0, EYE[2]], HOME_VIEW, WIDE)!
    expect(far.y).toBeGreaterThan(0.2)
    expect(far.y).toBeLessThan(0.45)
  })

  test('보이는 조작면의 중심을 가리키면 그 조작면이 잡히고, 빈 곳에서는 잡히지 않는다', () => {
    for (const view of [HOME_VIEW, { yawRad: 0.2, pitchRad: -0.35, zoom: 1.3 }] as View[]) for (const aspect of [WIDE, 4 / 3]) {
      let seen = 0
      for (const [id, c] of Object.entries(CONTROLS)) {
        const at = placeOnScreen(c.centerM, view, aspect)
        if (!at || at.x < 0 || at.x > 1 || at.y < 0 || at.y > 1) continue
        seen++
        expect([id, controlAt(at.x, at.y, view, aspect)]).toEqual([id, id])
      }
      expect(seen).toBeGreaterThan(5)
    }
    expect(controlAt(0.5, 0.2, HOME_VIEW, WIDE)).toBeNull()
  })

  /** 기본 시선에서 화면을 차지하는 네모 */
  const area = (c: Cockpit, corners: readonly V3[]) => {
    const p = corners.map(v => c.placeOnScreen(v, HOME_VIEW, WIDE)!)
    return { l: Math.min(...p.map(q => q.x)), r: Math.max(...p.map(q => q.x)), t: Math.min(...p.map(q => q.y)), b: Math.max(...p.map(q => q.y)) }
  }
  test.each(CRAFT)('%s의 계기와 이름표는 화면 안에 있고 서로 겹치지 않으며 모든 조작면을 바로 집을 수 있다', craft => {
    const c = cockpitOf(craft)
    const boxes = [...Object.entries(c.SCREENS), ...Object.entries(c.LABELS)].map(([id, s]) => ({ id, ...area(c, s.corners) }))
    for (const [i, a] of boxes.entries()) {
      expect(a.l, a.id).toBeGreaterThanOrEqual(0); expect(a.r, a.id).toBeLessThanOrEqual(1); expect(a.b, a.id).toBeLessThanOrEqual(1)
      for (const b of boxes.slice(i + 1)) expect(a.r <= b.l + 1e-9 || b.r <= a.l + 1e-9 || a.b <= b.t + 1e-9 || b.b <= a.t + 1e-9, `${a.id} ${b.id}`).toBe(true)
    }
    for (const id of ['PRIMARY', 'MAP', 'ENGINE'] as const) expect(area(c, c.SCREENS[id]!.corners).t).toBeGreaterThanOrEqual(0.56)
    for (const [id, place] of Object.entries(c.CONTROLS)) {
      const at = c.placeOnScreen(place.centerM, HOME_VIEW, WIDE)!
      expect([id, c.controlAt(at.x, at.y, HOME_VIEW, WIDE)]).toEqual([id, id])
    }
    // 정면의 활주로를 가리지 않도록 임무 표시는 화면 가운데를 비운다.
    const mission = c.SCREENS.MISSION && area(c, c.SCREENS.MISSION.corners)
    if (mission) expect(mission.r < 0.44 || mission.l > 0.56).toBe(true)
    expect(!!mission).toBe(craft !== 'hani12')
  })
  test('기종마다 계기나 조작면의 차례가 다르고 눈은 그 기체 안에 있다', () => {
    const plans = CRAFT.map(craft => { const c = cockpitOf(craft); return [...Object.entries(c.SCREENS), ...Object.entries(c.CONTROLS)].map(([id, s]) => { const at = 'corners' in s ? area(c, s.corners).l : c.placeOnScreen(s.centerM, HOME_VIEW, WIDE)!.x; return `${id}${at.toFixed(2)}` }).join() })
    expect(new Set(plans).size).toBe(6)
    for (const craft of CRAFT) {
      const [x, y, z] = cockpitOf(craft).EYE, [nose, belly] = AIRCRAFT[craft].hullPointsM
      expect(x, craft).toBeLessThan(nose[0] - 1.5); expect(x, craft).toBeGreaterThan(1); expect(Math.abs(y), craft).toBeLessThan(1); expect(z, craft).toBeLessThan(belly[2])
    }
  })
  test('한 장으로 모은 계기 그림에서 칸이 겹치지 않는다', () => {
    const boxes = [...Object.entries(SCREEN_PX), ...Object.entries(LABEL_PX)]
    for (const [i, [name, a]] of boxes.entries()) {
      expect(a.x + a.w <= ATLAS.w && a.y + a.h <= ATLAS.h, name).toBe(true)
      for (const [other, b] of boxes.slice(i + 1)) expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${name} ${other}`).toBe(true)
    }
  })
  test('모든 조작면에 이름과 조작 방법이 있다', () => {
    expect(Object.keys(HELP).sort()).toEqual(Object.keys(CONTROLS).sort())
  })
})

describe('조종 입력', () => {
  const idle: PadState = { axes: [0, 0, 0, 0], buttons: [] }
  function setup(assist: 'manual' | 'stable' | 'auto' = 'manual', place: 'air' | 'runway' = 'air') {
    const host = createHost({ sessionId: 's', start: { place, assist, payloadKg: 850, fuelKg: 400, seed: 1 }, wind })
    const frame = (): SimFrame => toFrame(host.state, 's', testFieldEnvironment(wind), HANI12)
    let pad: PadState | null = null
    const ui: string[] = []
    const input = createPilotInput('s', frame(), { pad: () => pad, onUi: a => ui.push(a) })
    /** 화면 한 장마다 입력을 보내고 한 틱을 돌린다. */
    const go = (frames: number) => { for (let i = 0; i < frames; i++) { const c = input.sample(frame(), 1 / 60); if (c) host.push(c); host.advance(1) } }
    return { host, input, go, frame, ui, plug: (p: PadState | null) => { pad = p } }
  }
  const pad = (patch: Partial<PadState>): PadState => ({ ...idle, ...patch })
  const press = (n: number, value = 1) => pad({ buttons: Array.from({ length: 16 }, (_, i) => i === n ? value : 0) })

  test('키보드, 마우스, 게임패드가 같은 장치 명령을 만든다', () => {
    const results = ([
      s => { s.input.key('KeyG', true); s.go(1); s.input.key('KeyG', false) },
      s => s.input.command('GEAR'),
      s => { s.plug(press(0)); s.go(1); s.plug(idle) },
    ] as ((s: ReturnType<typeof setup>) => void)[]).map(act => {
      const s = setup()
      act(s)
      s.go(60)
      return [s.host.state.gearDown, s.frame().gear01 > 0]
    })
    expect(results).toEqual([[true, true], [true, true], [true, true]])
  })

  test('감도, 무반응 구간과 축 반전은 손의 움직임만 바꾸고 끝까지 움직일 수 있게 둔다', () => {
    const { frame } = setup()
    const make = (tune: Partial<Tuning>, p: PadState | null = null) => createPilotInput('s', frame(), { pad: () => p, onUi: () => {}, tune: () => ({ sensitivity: 1, deadZone: 0.12, invertPitch: false, invertRoll: false, invertYaw: false, ...tune }) })
    const stick = (value: number, tune: Partial<Tuning> = {}) => make(tune, pad({ axes: [value, value, value, 0] })).sample(frame(), 1 / 60)
    // 스틱은 감도가 달라도 끝에서는 같은 값이고, 가운데 근처의 반응만 달라진다.
    const half = [0.5, 1, 2].map(sensitivity => stick(0.5, { sensitivity })!.roll)
    expect(half[0]).toBeLessThan(half[1])
    expect(half[1]).toBeLessThan(half[2])
    for (const sensitivity of [0.5, 1, 2]) expect(stick(1, { sensitivity })!.roll).toBe(1)
    expect(stick(0.3, { deadZone: 0.35 })).toBeNull()
    expect(stick(0.3)!.roll).toBeGreaterThan(0)
    // 키는 빠르기만 달라진다.
    const keyed = [0.5, 1, 2].map(sensitivity => { const input = make({ sensitivity }); input.key('ArrowRight', true); return input.sample(frame(), 0.1)!.roll })
    expect(keyed.map(v => +v.toFixed(3))).toEqual([0.2, 0.4, 0.8])
    // 반전은 고른 축의 스틱에만 적용한다. 키의 방향은 키 지정에서 바꾼다.
    const flipped = stick(1, { invertPitch: true })!
    expect([flipped.pitch, flipped.roll, flipped.yaw]).toEqual([-1, 1, 1])
    const both = make({ invertPitch: true })
    both.key('ArrowDown', true)
    expect(both.sample(frame(), 1)!.pitch).toBe(1)
  })

  test('주기장에 서 있는 동안 올린 출력은 쌓이지 않고 이유를 알린다', () => {
    const { frame } = setup(), refused: string[] = []
    let held: string | null = '주기장'
    const input = createPilotInput('s', frame(), { pad: () => null, onUi: () => {}, onRefused: r => refused.push(r), powerHeld: () => held })
    input.key('KeyW', true)
    for (let i = 0; i < 60; i++) input.sample(frame(), 1 / 60)
    expect(input.want.throttle01).toBe(0)
    expect(input.command('POWER', 0.7)).toBe('주기장')
    expect(refused).toContain('주기장')
    held = null
    input.sample(frame(), 0.1)
    expect(input.want.throttle01).toBeGreaterThan(0)
  })

  test('출력은 키를 누르는 동안, 드래그한 위치, 트리거로 바뀐다', () => {
    const key = setup()
    const before = key.host.state.throttle01
    key.input.key('KeyW', true); key.go(30); key.input.key('KeyW', false); key.go(5)
    const after = key.host.state.throttle01
    expect(after).toBeGreaterThan(before + 0.1)
    key.go(60)
    expect(key.host.state.throttle01).toBe(after)
    const mouse = setup()
    mouse.input.command('POWER', 0.9); mouse.go(1)
    expect(mouse.host.state.throttle01).toBe(0.9)
    const trigger = setup()
    trigger.plug(press(7)); trigger.go(30)
    expect(trigger.host.state.throttle01).toBeGreaterThan(before + 0.1)
  })

  test('레버를 끄는 동안에는 키보다 레버가 우선한다', () => {
    const s = setup()
    s.input.key('KeyW', true)
    s.input.grab('POWER')
    s.input.command('POWER', 0.3)
    s.go(30)
    expect(s.host.state.throttle01).toBe(0.3)
    s.input.drop()
    s.go(30)
    expect(s.host.state.throttle01).toBeGreaterThan(0.35)
  })

  test('창을 떠나면 누른 키와 드래그를 놓고 희망값을 확인된 상태로 되돌린다', () => {
    const s = setup()
    s.input.key('ArrowLeft', true); s.input.key('Space', true); s.input.grab('POWER')
    s.go(30)
    s.input.command('POWER', 1)
    const confirmed = s.host.state.throttle01
    s.input.release(s.frame())
    s.go(1)
    expect(s.host.state).toMatchObject({ throttle01: confirmed, brake01: 0 })
    const c = s.input.sample(s.frame(), 1 / 60)
    expect(c).toBeNull()
    expect(s.input.grabbed).toBeNull()
  })

  test('제동 조작면은 누르는 동안만 작동한다', () => {
    const s = setup('manual', 'runway')
    s.input.grab('BRAKE'); s.go(1)
    expect(s.host.state.brake01).toBe(1)
    s.input.drop(); s.go(1)
    expect(s.host.state.brake01).toBe(0)
  })

  test('지상에서 거절된 장치 명령은 되돌아가 이륙 뒤에 저절로 실행되지 않는다', () => {
    const s = setup('manual', 'runway')
    s.input.command('GEAR')
    s.go(1)
    expect(s.frame().rejection?.reason).toContain('지상')
    s.go(3)
    expect(s.frame().rejection).toBeNull()
    expect(s.input.want.gearDown).toBe(true)
  })

  test('보조가 조종하는 동안 장치 조작은 이유를 돌려주고 명령을 보내지 않는다', () => {
    const s = setup('auto')
    s.go(1)
    for (const id of ['POWER', 'GEAR', 'FLAP', 'TRIM', 'HDG', 'ALT', 'BRAKE'] as const) expect(s.input.command(id, 0.5)).toMatch(/인수/)
    expect(s.input.command('LIGHT')).toBeNull()
    s.input.key('KeyW', true)
    s.go(30)
    expect(s.host.state.assist.mode).toBe('auto')
  })

  test('인수하면 지금 출력과 장치를 이어받는다', () => {
    const s = setup('auto')
    s.go(120)
    const { throttle01 } = s.host.state
    s.input.command('ASSIST')
    s.go(2)
    expect(s.host.state.assist.mode).toBe('stable')
    expect(s.host.state.throttle01).toBeCloseTo(throttle01, 1)
    s.input.command('ASSIST'); s.go(2)
    expect(s.host.state.assist.mode).toBe('manual')
    s.input.command('ASSIST'); s.go(2)
    expect(s.host.state.assist.mode).toBe('stable')
  })

  test('방향과 고도 노브는 선택값만 바꾸고 눌러야 적용한다', () => {
    const s = setup('stable')
    s.input.command('HDG', 90); s.input.command('ALT', 800); s.go(1)
    expect(s.host.state.assist).toMatchObject({ hdgOn: false, altOn: false, altM: 800 })
    expect(s.host.state.assist.hdgRad).toBeCloseTo(Math.PI / 2)
    s.input.command('HDG'); s.go(1)
    expect(s.host.state.assist).toMatchObject({ hdgOn: true, altOn: false })
  })

  test('트림은 짧게 누르면 2%, 계속 누르면 이어서 움직인다', () => {
    const s = setup()
    const start = s.input.want.trim
    s.input.key('PageDown', true); s.go(3); s.input.key('PageDown', false); s.go(1)
    expect(s.input.want.trim).toBeCloseTo(start - 0.02, 9)
    s.input.key('PageDown', true); s.go(180); s.input.key('PageDown', false)
    expect(s.input.want.trim).toBeLessThan(start - 0.3)
    const stopped = s.input.want.trim
    s.go(30)
    expect(s.input.want.trim).toBe(stopped)
  })

  test('자세 안정 보조가 트림을 맡는 동안에는 이유를 알리고 바꾸지 않는다', () => {
    const s = setup('stable')
    const { trim } = s.input.want
    expect(s.input.command('TRIM', 0.5)).toMatch(/트림/)
    expect(s.input.grab('TRIM')).toMatch(/트림/)
    s.input.key('PageUp', true); s.go(90)
    expect(s.input.want.trim).toBe(trim)
    expect(s.input.command('FLAP')).toBeNull()
  })

  test('고도 노브의 희망값은 고른 단위로 표시한다', () => {
    expect(HELP.ALT.drag!.unit(350, 'metric')).toBe('350 m')
    expect(HELP.ALT.drag!.unit(350, 'aviation')).toBe('1148 ft')
  })

  test('게임패드 기능이 없는 브라우저에서도 조종과 진동 요청이 오류 없이 지나간다', () => {
    vi.stubGlobal('navigator', {})
    expect(readGamepad()).toBeNull()
    expect(() => rumble(1, 30)).not.toThrow()
    // 다른 사이트 안에 넣은 화면처럼 권한이 없으면 읽는 순간 오류를 던진다.
    vi.stubGlobal('navigator', { getGamepads: () => { throw new DOMException('막힘', 'SecurityError') } })
    expect(readGamepad()).toBeNull()
    vi.unstubAllGlobals()
  })

  test('버튼 순서를 알 수 없는 게임패드는 쓰지 않는다', () => {
    const device = { connected: true, axes: [0, 0, 1, 0], buttons: [{ value: 1 }] }
    vi.stubGlobal('navigator', { getGamepads: () => [null, { ...device, mapping: '' }] })
    expect(readGamepad()).toBeNull()
    vi.stubGlobal('navigator', { getGamepads: () => [{ ...device, mapping: '' }, { ...device, mapping: 'standard' }] })
    expect(readGamepad()).toEqual({ axes: [0, 0, 1, 0], buttons: [1] })
    vi.unstubAllGlobals()
  })

  test('변화가 없으면 입력을 보내지 않고, 순번은 항상 늘어난다', () => {
    const s = setup()
    const first = s.input.sample(s.frame(), 1 / 60)
    expect(first).toBeNull()
    s.input.command('FLAP')
    const a = s.input.sample(s.frame(), 1 / 60)!
    s.input.command('FLAP')
    const b = s.input.sample(s.frame(), 1 / 60)!
    expect([a.flap01, b.flap01]).toEqual([0.5, 1])
    expect(b.seq).toBeGreaterThan(a.seq)
    expect(s.input.sample(s.frame(), 1 / 60)).toBeNull()
  })

  test('게임패드의 작은 흔들림은 무시하고, 연결이 끊기면 입력을 놓고 멈춤을 요청한다', () => {
    const s = setup()
    s.plug(pad({ axes: [0.05, -0.08, 0, 0] }))
    expect(s.input.sample(s.frame(), 1 / 60)).toBeNull()
    s.plug(pad({ axes: [1, 0, 0, 0] }))
    expect(s.input.sample(s.frame(), 1 / 60)!.roll).toBe(1)
    s.plug(null)
    expect(s.input.sample(s.frame(), 1 / 60)!.roll).toBe(0)
    expect(s.ui).toEqual(['unplugged'])
  })

  test('E와 운항 명령은 다음 입력에 한 번만 실린다', () => {
    const s = setup()
    s.input.key('KeyE', true)
    s.input.order('ops:board')
    expect(s.input.sample(s.frame(), 1 / 60)!.edges).toEqual(['ops:respond', 'ops:board'])
    expect(s.input.sample(s.frame(), 1 / 60)).toBeNull()
  })

  test('누르고 있던 키의 반복 입력은 멈췄다 이어도 새로 누른 것으로 치지 않는다', () => {
    const s = setup(), sent = () => s.input.sample(s.frame(), 1 / 60)
    s.input.key('KeyE', true)
    expect(sent()!.edges).toEqual(['ops:respond'])
    s.input.release(s.frame())
    s.input.key('KeyE', true, true)
    expect(sent()?.edges ?? []).toEqual([])
    s.input.key('KeyE', false)
    s.input.key('KeyE', true)
    expect(sent()!.edges).toEqual(['ops:respond'])
  })

  test('화면용 키는 비행 입력으로 보내지 않는다', () => {
    const s = setup()
    for (const code of ['KeyC', 'Home', 'KeyI', 'KeyL', 'KeyT']) s.input.key(code, true)
    expect(s.ui).toEqual(['view', 'home', 'panel', 'light', 'rate'])
    expect(s.input.sample(s.frame(), 1 / 60)).toBeNull()
  })
})

describe('3D 모델', () => {
  const glb = (name: string) => {
    const file = readFileSync(`public/models/${name}.glb`)
    expect(file.toString('ascii', 0, 4)).toBe('glTF')
    expect(file.readUInt32LE(8)).toBe(file.length)
    return JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12))) as { asset: { extras?: { note: string } }; nodes: { name: string; translation?: number[]; mesh?: number }[]; meshes: { primitives: { attributes: { POSITION: number } }[] }[]; accessors: { min?: number[]; max?: number[] }[] }
  }
  /** glTF(Y위, Z앞)에서 기체 축(전방, 우측, 하방)으로 */
  const body = ([x, y, z]: number[]) => [z, -x, -y]

  test.each(CRAFT)('%s 조종석의 조작 노드는 클릭 판정과 같은 위치에 있다', craft => {
    const { nodes } = glb(`${craft}-cockpit`)
    expect(glb(`${craft}-screens`).nodes.map(n => n.name)).toEqual(['SCREENS'])
    for (const [id, c] of Object.entries(cockpitOf(craft).CONTROLS)) {
      if (id === 'MAP') continue
      const node = nodes.find(n => n.name === id)!
      expect(node, id).toBeDefined()
      const at = body(node.translation!)
      at.forEach((v, i) => expect(v, `${id}[${i}]`).toBeCloseTo(c.pivotM[i], 5))
    }
  })
  test.each(CRAFT)('%s 외부 모델에는 움직이는 부품이 이름 붙은 노드로 있고 바퀴는 물리 접점과 같다', craft => {
    const { nodes, asset, meshes, accessors } = glb(`${craft}-exterior`), spec = AIRCRAFT[craft]
    const names = nodes.map(n => n.name)
    for (const id of ['FUSELAGE', ...(craft === 'hani12' || craft === 'maru40' ? ['PROP_L', 'PROP_R'] : []), 'AILERON_L', 'AILERON_R', 'ELEVATOR', 'RUDDER', 'FLAP_L', 'FLAP_R', 'GEAR_nose', 'GEAR_left', 'GEAR_right']) expect(names).toContain(id)
    expect(asset.extras?.note).toContain('합성')
    // 동체의 폭은 배까지의 높이와 비슷하고, 날개 끝은 물리 모델의 폭과 같다.
    const width = (name: string) => { const p = meshes[nodes.find(n => n.name === name)!.mesh!].primitives.map(q => accessors[q.attributes.POSITION]); return Math.max(...p.map(a => a.max![0])) - Math.min(...p.map(a => a.min![0])) }
    expect(width('FUSELAGE')).toBeGreaterThan(spec.hullPointsM[1][2])
    expect(width('FUSELAGE')).toBeLessThan(spec.hullPointsM[1][2] * 2.5)
    expect(Math.abs(width('AIRFRAME') - spec.spanM)).toBeLessThan(1)
    for (const g of spec.gearContacts) {
      const contact = nodes.find(n => n.name === `CONTACT_${g.id}`)!
      body(contact.translation!).forEach((v, i) => expect(v).toBeCloseTo(g.positionM[i], 5))
    }
  })
})
