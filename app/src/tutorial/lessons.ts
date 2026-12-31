import { HANI12 } from '../aircraft/hani12'
import { HOME_VIEW, type ControlId, type ScreenId, type View } from '../cockpit/layout'
import { heightIn, readout, type Units, type Value } from '../cockpit/readout'
import { withKeys } from '../input/keys'
import type { SimFrame } from '../sim/frame'
import type { FlightConfig } from '../sim/host'
import type { Start } from '../sim/state'

/** 한 단계가 넘어갔는지 판단할 때 보는 것. 비행 계산이 확인한 값과 지금의 시점이다. */
export interface Sight {
  frame: SimFrame
  place: 'cockpit' | 'outside'
  /** 3D 조종석을 쓸 수 있는가 */
  cockpit: boolean
  look: View
  rate: number
  mapZoom: number
  units: Units
}
export interface Step {
  id: string
  /** {KeyF} 같은 자리에는 지금 지정된 키의 이름이 들어간다. */
  say(units: Units): string
  /** 오래 막혔을 때 보이는 말 */
  hint: string
  /** 테두리로 표시할 조작면이나 화면 */
  mark?: readonly (ControlId | ScreenId)[]
  now?(s: Sight): string
  /** 없으면 읽고 확인을 눌러 넘어간다. */
  done?(s: Sight): boolean
  /** 이만큼(비행 시간) 이어서 지켜야 넘어간다. */
  holdSec?: number
  /** 3D 조종석이 없으면 건너뛴다. */
  cockpitOnly?: boolean
}
export type LessonId = 'cockpit' | 'takeoff' | 'turn' | 'assist' | 'landing'
export interface Lesson { id: LessonId; name: string; about: string; minutes: number; start: Pick<Start, 'place' | 'altitudeM' | 'speedMps' | 'gearDown'>; approachM?: number; steps: readonly Step[] }

export const HINT_SEC = 20
const DEG = Math.PI / 180
const speed = (mps: number, units: Units) => units === 'metric' ? `${Math.round(mps * 3.6)} km/h` : `${Math.round(mps * 1.943844)} kt`
const height = (m: number, units: Units) => { const h = heightIn(m, units); return `${h.value} ${h.unit}` }
const shown = ({ value, unit }: Value) => `${value} ${unit}`
const text = (s: Sight) => readout(s.frame, s.units)
/** 방위 차이(라디안). 북쪽을 넘어도 이어진다. */
const off = (rad: number, deg: number) => Math.abs(Math.atan2(Math.sin(rad - deg * DEG), Math.cos(rad - deg * DEG)))
/** 활주로의 접지 지점에서 3도로 뻗은 길의 높이. 남쪽 끝이 원점이다. */
const glideM = (f: SimFrame) => Math.max(0, 320 - f.localM[1]) * Math.tan(3 * DEG)

const ROTATE_MPS = 150 / 3.6, LEVEL_M = 700, PICK_M = 800

export const LESSONS: readonly Lesson[] = [
  {
    id: 'cockpit', name: '조종석 익히기', about: '둘러보기와 확대, 계기 읽기, 스위치와 레버를 활주로에 선 채로 익힙니다.', minutes: 3, start: { place: 'runway' },
    steps: [
      {
        id: 'look', cockpitOnly: true, say: () => '마우스 오른쪽 버튼을 누른 채 끌어 조종석을 둘러보세요.', hint: '왼쪽 버튼은 레버와 스위치에 씁니다. 화면 어디서든 오른쪽 버튼을 누른 채 옆으로 끌면 됩니다.',
        done: s => Math.abs(s.look.yawRad - HOME_VIEW.yawRad) > 0.25 || Math.abs(s.look.pitchRad - HOME_VIEW.pitchRad) > 0.2,
      },
      { id: 'zoom', cockpitOnly: true, say: () => '창밖에 포인터를 두고 휠을 위로 굴려 확대하세요.', hint: '포인터가 다이얼이나 지도 위에 있으면 그 값이 바뀝니다. 하늘이나 활주로 위에서 굴리세요.', now: s => `확대 ${s.look.zoom.toFixed(1)}배`, done: s => s.look.zoom > 1.2 },
      { id: 'home', cockpitOnly: true, say: () => '{Home} 키를 눌러 시선을 정면으로 되돌리세요.', hint: '둘러보다 계기가 보이지 않으면 언제든 {Home} 키로 돌아옵니다.', done: ({ look }) => look.yawRad === HOME_VIEW.yawRad && look.pitchRad === HOME_VIEW.pitchRad && look.zoom === HOME_VIEW.zoom },
      { id: 'outside', cockpitOnly: true, say: () => '{KeyC} 키를 눌러 밖에서 기체를 보세요.', hint: '화면 오른쪽 위의 ‘외부 시점’ 버튼도 같은 일을 합니다.', done: s => s.place === 'outside' },
      { id: 'inside', cockpitOnly: true, say: () => '{KeyC} 키를 한 번 더 눌러 조종석으로 돌아오세요.', hint: '화면 오른쪽 위의 ‘조종석’ 버튼도 같은 일을 합니다.', done: s => s.place === 'cockpit' },
      { id: 'gauges', mark: ['PRIMARY'], say: () => '왼쪽 화면이 주 비행 계기입니다. 왼쪽 위가 속도, 오른쪽 위가 고도이고 가운데 그림은 기체의 기울기입니다.', hint: '읽었으면 {KeyE} 키나 아래 버튼을 누르세요. {KeyE} 키는 비행 중 관제에 답할 때도 씁니다.' },
      { id: 'map', mark: ['MAP'], say: () => '지도 위에서 휠을 굴려 배율을 바꾸세요. 가운데 세모가 내 기체입니다.', hint: '포인터가 지도 안에 있어야 합니다. 지도 오른쪽에는 다음 목적지와 남은 거리가 나옵니다.', now: s => `배율 ${s.mapZoom.toFixed(1)}배`, done: s => Math.abs(s.mapZoom - 1) > 0.2 },
      { id: 'flap', mark: ['FLAP'], say: () => '플랩 레버를 클릭하거나 {KeyF} 키를 눌러 플랩을 50%로 내리세요. 느린 속도에서 날개의 힘을 키웁니다.', hint: '지나쳤으면 {KeyF} 키를 더 누르세요. 0%, 50%, 100% 순서로 돕니다.', now: s => `플랩 ${text(s).flap}`, done: s => s.frame.flapTarget === 0.5 },
      { id: 'power', mark: ['POWER'], say: () => '출력 레버를 위로 끌거나 {KeyW} 키를 눌러 출력을 30%까지 올리세요. 기체가 구르기 시작합니다.', hint: '{KeyW} 키를 누르고 있으면 계속 올라갑니다.', now: s => `출력 ${text(s).power}`, done: s => s.frame.throttle01 >= 0.295 },
      { id: 'idle', mark: ['POWER'], say: () => '이제 {KeyS} 키를 눌러 출력을 0%로 내리세요.', hint: '{KeyS} 키를 누르고 있거나 출력 레버를 아래로 끝까지 끄세요.', now: s => `출력 ${text(s).power}`, done: s => s.frame.throttle01 < 0.005 },
      { id: 'brake', mark: ['BRAKE'], say: () => '{Space} 키를 누르고 있어 기체를 세우세요.', hint: '출력이 남아 있으면 서지 않습니다. {KeyS} 키로 0%까지 내리고 제동하세요.', now: s => `속도 ${shown(text(s).groundSpeed)}`, done: s => s.frame.brake01 > 0.5 && s.frame.groundSpeedMps < 0.5 },
    ],
  },
  {
    id: 'takeoff', name: '이륙', about: '플랩과 출력을 맞추고 기수를 들어 올린 뒤 바퀴를 접습니다.', minutes: 2, start: { place: 'runway' },
    steps: [
      { id: 'flap', mark: ['FLAP'], say: () => '{KeyF} 키를 한 번 눌러 플랩을 50%로 내리세요.', hint: '0%, 50%, 100% 순서로 돕니다. 50%가 될 때까지 누르세요.', now: s => `플랩 ${text(s).flap}`, done: s => s.frame.flapTarget === 0.5 },
      { id: 'power', mark: ['POWER'], say: () => '{KeyW} 키를 눌러 출력을 100%로 올리세요.', hint: '100%가 될 때까지 누르고 있거나 출력 레버를 위로 끝까지 끄세요.', now: s => `출력 ${text(s).power}`, done: s => s.frame.throttle01 > 0.99 },
      { id: 'roll', mark: ['PRIMARY'], say: u => `속도가 ${speed(ROTATE_MPS, u)}가 될 때까지 달리세요. 활주로에서 벗어나면 {KeyA}와 {KeyD} 키로 가운데를 지킵니다.`, hint: '속도가 늘지 않으면 출력이 100%인지, 제동을 누르고 있지 않은지 보세요.', now: s => `속도 ${shown(text(s).airspeed)}`, done: s => s.frame.airspeedMps >= ROTATE_MPS },
      { id: 'rotate', mark: ['PRIMARY'], say: () => '{ArrowDown} 키를 눌러 기수를 10도쯤 드세요. 바퀴가 떠오릅니다.', hint: '뜰 때까지 누르고 있다가 뜨면 놓으세요. 놓으면 그 각도를 지킵니다.', now: s => `기수 ${text(s).pitch}`, done: s => !s.frame.onGround && (s.frame.heightM ?? 0) > 5 },
      { id: 'gear', mark: ['GEAR'], say: () => '떴습니다. {KeyG} 키를 눌러 착륙 장치를 접으세요.', hint: '접으면 공기의 저항이 줄어 빨리 오릅니다. 지상에서는 접히지 않습니다.', now: s => `착륙 장치 ${text(s).gear}`, done: s => !s.frame.gearDown },
      { id: 'climb', mark: ['PRIMARY'], say: u => `기수를 8도쯤으로 지키며 지면에서 ${height(100, u)}까지 오르세요.`, hint: '{ArrowDown} 키로 기수를 들고 {ArrowUp} 키로 내립니다. 너무 들면 속도가 떨어집니다.', now: s => `지면 위 ${shown(text(s).height)}, 기수 ${text(s).pitch}`, done: s => (s.frame.heightM ?? 0) >= 100 },
      { id: 'clean', mark: ['FLAP'], say: () => '속도가 붙었습니다. {KeyF} 키를 두 번 눌러 플랩을 0%로 올리세요.', hint: '50%에서 한 번 누르면 100%, 한 번 더 누르면 0%입니다. 플랩 레버를 위로 끝까지 끌어도 됩니다.', now: s => `플랩 ${text(s).flap}`, done: s => s.frame.flapTarget === 0 },
      { id: 'height', mark: ['PRIMARY'], say: u => `그대로 ${height(300, u)}까지 오르면 이륙을 마칩니다.`, hint: '속도가 줄면 기수를 조금 내리고 출력이 100%인지 보세요.', now: s => `고도 ${shown(text(s).altitude)}`, done: s => s.frame.altitudeM >= 300 },
    ],
  },
  {
    id: 'turn', name: '선회와 고도', about: '날아가는 기체를 넘겨받아 방향을 바꾸고 고도를 맞춥니다.', minutes: 3, start: { place: 'air', altitudeM: 600, speedMps: 75 },
    steps: [
      { id: 'bank', mark: ['PRIMARY'], say: () => '{ArrowRight} 키를 누르고 있어 기체를 오른쪽으로 15도 넘게 기울이세요.', hint: '짧게 누르면 바로 되돌아옵니다. 2초쯤 누르고 있어 보세요.', now: s => `기울기 ${text(s).roll}`, holdSec: 1, done: s => s.frame.rollRad > 15 * DEG },
      { id: 'east', mark: ['PRIMARY'], say: () => '기울인 채로 있으면 기체가 돕니다. {ArrowRight} 키를 계속 눌러 방향을 090°로 맞추세요.', hint: '방향은 주 비행 계기의 아래에 나옵니다. 지나쳤으면 {ArrowLeft} 키로 돌아오세요.', now: s => `방향 ${text(s).heading}`, done: s => off(s.frame.headingRad, 90) < 6 * DEG },
      { id: 'level', mark: ['PRIMARY'], say: () => '키를 놓으세요. 자세 안정 보조가 날개를 수평으로 되돌립니다.', hint: '아무 키도 누르지 않고 2초쯤 기다리세요.', now: s => `기울기 ${text(s).roll}`, holdSec: 1.5, done: s => Math.abs(s.frame.rollRad) < 3 * DEG },
      { id: 'climb', mark: ['POWER', 'PRIMARY'], say: u => `{KeyW} 키로 출력을 80%쯤으로 올리고 {ArrowDown} 키로 기수를 들어 ${height(LEVEL_M, u)}까지 오르세요.`, hint: '기수를 6도쯤 들면 알맞습니다. 출력을 올리지 않고 기수만 들면 느려집니다.', now: s => `고도 ${shown(text(s).altitude)}, 기수 ${text(s).pitch}`, done: s => s.frame.altitudeM >= LEVEL_M - 15 },
      { id: 'hold', mark: ['PRIMARY'], say: u => `{ArrowUp} 키로 기수를 내려 ${height(LEVEL_M, u)} 근처에서 3초 동안 수평으로 나세요.`, hint: '상승률이 0에 가까워지는 기수를 찾으세요. 빨라지면 {KeyS} 키로 출력을 조금 줄입니다.', now: s => `고도 ${shown(text(s).altitude)}, 상승률 ${shown(text(s).climb)}`, holdSec: 3, done: s => Math.abs(s.frame.altitudeM - LEVEL_M) < 40 && Math.abs(s.frame.climbMps) < 2 },
      { id: 'north', mark: ['PRIMARY'], say: () => '{ArrowLeft} 키로 왼쪽으로 돌아 방향을 다시 000°로 맞추세요.', hint: '목표에 가까워지면 조금 먼저 키를 놓으세요. 날개가 되돌아오는 동안에도 조금 더 돕니다.', now: s => `방향 ${text(s).heading}`, done: s => off(s.frame.headingRad, 0) < 6 * DEG },
    ],
  },
  {
    id: 'assist', name: '보조와 다이얼', about: '방향과 고도를 다이얼로 맡기고, 배속과 입문 보조를 켜고 끕니다.', minutes: 3, start: { place: 'air', altitudeM: 600, speedMps: 75 },
    steps: [
      { id: 'heading', mark: ['HDG'], say: () => '방향 유지 다이얼 위에서 휠을 굴려 090°를 고르세요. 빠르게 굴리면 5도씩 바뀝니다.', hint: '{Period} 키로 5도씩 늘리고 {Comma} 키로 줄일 수도 있습니다.', now: s => `선택 ${text(s).hdg.selected}`, done: s => off(s.frame.assist.hdgRad, 90) < 2.5 * DEG },
      { id: 'holdHeading', mark: ['HDG'], say: () => '다이얼을 누르거나 {KeyR} 키를 눌러 적용하세요. 기체가 스스로 그 방향으로 돕니다.', hint: '값을 고르기만 하면 기체는 움직이지 않습니다. 눌러야 ‘유지 중’이 켜집니다.', now: s => `방향 유지 ${text(s).hdg.on ? '작동 중' : '꺼짐'}`, done: s => s.frame.assist.hdgOn },
      { id: 'altitude', mark: ['ALT'], say: u => `고도 유지 다이얼에서 휠을 굴려 ${height(PICK_M, u)}를 고르세요.`, hint: '{BracketRight} 키로 올리고 {BracketLeft} 키로 내릴 수도 있습니다.', now: s => `선택 ${text(s).alt.selected}`, done: s => Math.abs(s.frame.assist.altM - PICK_M) < 11 },
      { id: 'holdAltitude', mark: ['ALT'], say: () => '다이얼을 누르거나 {KeyV} 키를 눌러 적용하세요.', hint: '출력은 직접 맞춥니다. 오를 때 느려지면 {KeyW} 키로 올리세요.', now: s => `고도 유지 ${text(s).alt.on ? '작동 중' : '꺼짐'}`, done: s => s.frame.assist.altOn },
      { id: 'fast', say: () => '{KeyT} 키를 두 번 눌러 4배속으로 바꾸세요.', hint: '한 번에 1배속, 2배속, 4배속 순서로 바뀌고 다시 1배속이 됩니다.', now: s => `${s.rate}배속`, done: s => s.rate === 4 },
      { id: 'watch', mark: ['MODE'], say: () => '손을 놓고 방향과 고도가 고른 값에 맞는지 지켜보세요.', hint: '유지가 풀렸으면 {KeyR} 키와 {KeyV} 키를 다시 누르세요. 느리면 {KeyW} 키로 출력을 올리세요.', now: s => `방향 ${text(s).heading}, 고도 ${shown(text(s).altitude)}`, done: s => off(s.frame.headingRad, 90) < 4 * DEG && Math.abs(s.frame.altitudeM - PICK_M) < 20 },
      { id: 'slow', say: () => '맞았습니다. {KeyT} 키를 한 번 더 눌러 1배속으로 돌아오세요.', hint: '1배속이 될 때까지 {KeyT} 키를 누르세요.', now: s => `${s.rate}배속`, done: s => s.rate === 1 },
      { id: 'takeBack', mark: ['HDG'], say: () => '{ArrowLeft} 키를 눌러 직접 기울여 보세요. 조종간을 움직이면 방향 유지가 풀립니다.', hint: '급할 때 다이얼을 끌 필요 없이 바로 조종하면 됩니다. 고도 유지는 기수를 움직이면 풀립니다.', now: s => `방향 유지 ${text(s).hdg.on ? '작동 중' : '꺼짐'}`, done: s => !s.frame.assist.hdgOn },
      { id: 'auto', say: () => '이번에는 모두 맡겨 보세요. {KeyP} 키로 멈추고 ‘입문 보조에 조종 맡기기’를 누르세요.', hint: '화면 오른쪽 위의 ‘정지’ 버튼으로도 멈출 수 있습니다.', now: s => `조종 보조 ${text(s).mode}`, done: s => s.frame.assist.mode === 'auto' },
      { id: 'takeOver', mark: ['ASSIST'], say: () => '입문 보조가 활주로로 돌아가 착륙까지 합니다. {KeyH} 키를 눌러 조종을 넘겨받으세요.', hint: '의뢰 비행은 입문 보조로 시작합니다. 원하는 때에 {KeyH} 키로 넘겨받으면 됩니다.', now: s => `조종 보조 ${text(s).mode}`, done: s => s.frame.assist.mode !== 'auto' },
    ],
  },
  {
    id: 'landing', name: '착륙', about: '활주로 앞 5 km의 공중에서 시작해 내려앉고 멈춥니다.', minutes: 3, start: { place: 'air', altitudeM: 280, speedMps: 62, gearDown: false }, approachM: 5000,
    steps: [
      { id: 'gear', mark: ['GEAR'], say: () => '활주로가 5 km 앞에 있습니다. 먼저 {KeyG} 키를 눌러 착륙 장치를 내리세요.', hint: '다 내려와 고정되기까지 4초쯤 걸립니다.', now: s => `착륙 장치 ${text(s).gear}`, done: s => s.frame.gearDown && s.frame.gear01 === 1 },
      { id: 'flap', mark: ['FLAP'], say: () => '{KeyF} 키를 한 번 눌러 플랩을 50%로 내리세요.', hint: '플랩을 내리면 느린 속도에서도 떠 있을 수 있습니다.', now: s => `플랩 ${text(s).flap}`, done: s => s.frame.flapTarget >= 0.5 },
      { id: 'speed', mark: ['POWER', 'PRIMARY'], say: u => `{KeyS}와 {KeyW} 키로 출력을 조절해 속도를 ${speed(190 / 3.6, u)} 가까이 맞추세요.`, hint: '출력을 20% 아래로 줄이면 느려집니다. 알맞은 속도가 되면 30%쯤으로 올려 지키세요.', now: s => `속도 ${shown(text(s).airspeed)}, 출력 ${text(s).power}`, holdSec: 2, done: s => s.frame.airspeedMps > 49 && s.frame.airspeedMps < 57 },
      { id: 'glide', mark: ['PRIMARY'], say: () => '{ArrowUp} 키로 기수를 조금 내리세요. 활주로가 보입니다. 그 앞쪽을 향해 아래의 알맞은 높이를 따라 내려가세요.', hint: '높으면 기수를 내리고 출력을 줄입니다. 낮으면 기수를 들고 출력을 올립니다.', now: s => `알맞은 높이 ${height(glideM(s.frame), s.units)}, 지금 ${shown(text(s).height)}`, done: s => s.frame.localM[1] > -600 },
      { id: 'touch', mark: ['PRIMARY', 'POWER'], say: u => `활주로 위 ${height(10, u)} 높이에서 출력을 0%로 줄이고 {ArrowDown} 키를 짧게 눌러 기수를 3도쯤으로 드세요. 그대로 내려앉습니다.`, hint: '길게 누르면 다시 떠오릅니다. 떠올랐으면 {ArrowUp} 키로 3도까지 되돌리고 기다리세요.', now: s => `지면 위 ${shown(text(s).height)}, 기수 ${text(s).pitch}`, done: s => s.frame.onGround },
      { id: 'stop', mark: ['BRAKE'], say: () => '닿았습니다. {Space} 키를 누르고 있어 멈추세요. {KeyA}와 {KeyD} 키로 가운데를 지킵니다.', hint: '출력이 남아 있으면 서지 않습니다. {KeyS} 키로 0%까지 내리세요.', now: s => `속도 ${shown(text(s).groundSpeed)}`, done: s => s.frame.onGround && s.frame.groundSpeedMps < 0.5 },
    ],
  },
]
export const lessonOf = (id: LessonId) => LESSONS.find(l => l.id === id)!
export const nextLesson = (id: LessonId): Lesson | null => LESSONS[LESSONS.findIndex(l => l.id === id) + 1] ?? null

/** 수업을 시작하는 비행. 하늬 12에 승객 열 명과 가득 찬 연료를 싣고, 바람이 없는 합성 비행장에서 자세 안정으로 난다. */
export const lessonConfig = (id: LessonId, sessionId: string, seed: number, startUtcMs: number): FlightConfig => {
  const { start, approachM = 0 } = lessonOf(id)
  return { sessionId, wind: { windEnuMps: [0, 0, 0], gustMps: 0 }, drill: { approachM }, start: { ...start, assist: 'stable', payloadKg: 850, fuelKg: HANI12.fuelCapacityKg, seed, startUtcMs } }
}

export interface LessonView { index: number; total: number; text: string; now: string; hint: string | null; mark: readonly (ControlId | ScreenId)[]; confirm: boolean }

/** 수업 한 번의 진행. 비행을 바꾸지 않고 지켜보기만 한다. */
export function createCoach({ steps }: Pick<Lesson, 'steps'>) {
  let index = 0, stuckSec = 0, kept = -1, finished = false
  const next = () => { index++; stuckSec = 0; kept = -1 }
  return {
    get index() { return index },
    get step() { return steps[index] ?? null },
    skip() { if (index < steps.length) next() },
    /** 읽기만 하는 단계에서 다음으로 간다. */
    confirm() { if (index < steps.length && !steps[index].done) next() },
    /** 화면을 그릴 때마다 부른다. 마지막 단계를 마친 순간에만 true다. */
    update(s: Sight, dtSec: number): boolean {
      while (steps[index]?.cockpitOnly && !s.cockpit) next()
      const step = steps[index]
      if (!step) { if (finished) return false; return finished = true }
      stuckSec += dtSec
      if (!step.done?.(s)) { kept = -1; return false }
      if (kept < 0) kept = s.frame.tick
      if (s.frame.tick - kept < (step.holdSec ?? 0) * 60) return false
      next()
      return index === steps.length && (finished = true)
    },
    view(s: Sight): LessonView | null {
      const step = steps[index]
      return step ? { index, total: steps.length, text: withKeys(step.say(s.units)), now: step.now?.(s) ?? '', hint: stuckSec > HINT_SEC ? withKeys(step.hint) : null, mark: step.mark ?? [], confirm: !step.done } : null
    },
  }
}
