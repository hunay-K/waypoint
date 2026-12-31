import type * as CesiumTypes from '@cesium/engine'
import { specOf } from '../aircraft/specs'
import { ATLAS, basisOf, cockpitOf, lens, TRAVEL_M, type ControlId, type View } from '../cockpit/layout'
import type { AircraftId, V3 } from '../domain/types'
import { fromAttitude, rotate } from '../sim/math'
import type { SimFrame } from '../sim/frame'
import { COURSES } from '../world/aurora'
import { frameAt } from '../world/GeoFrame'
import type { LoadModel, Surroundings } from './earth'
import type { Quality } from './quality'
import { blink, createSheen } from './sheen'

/** field는 합성 시험장, aurora는 훈련 공역이다. 둘 다 지구본 없이 고정한 지역 좌표에 그린다. */
export type Place = 'field' | 'aurora' | 'earth'

/** covered는 화면 아래쪽을 평면 계기가 덮고 있음을 뜻한다. */
export interface Camera { place: 'cockpit' | 'outside'; look: View; covered: boolean }
export type PartState = 'loading' | 'ready' | 'failed'

const DEG = Math.PI / 180
const RIGHT_ANGLE = 90 * DEG

/**
 * Cesium 장면. 프레임을 읽어 그리기만 하며 비행 상태를 바꾸지 않는다.
 * earth면 열어 둔 구역의 실제 지형과 공항을 그린다. 구역 자료는 부르기 전에 열어 둔다.
 */
export async function createFlightScene(container: HTMLElement, where: Place, aircraft: AircraftId, lowData: boolean) {
  const spec = specOf(aircraft), { EYE } = cockpitOf(aircraft), [EXTERIOR, COCKPIT, PANEL] = ['exterior', 'cockpit', 'screens'].map(part => `${aircraft}-${part}`)
  ;(globalThis as { CESIUM_BASE_URL?: string }).CESIUM_BASE_URL = import.meta.env.DEV ? '/node_modules/@cesium/engine/Build/' : `${import.meta.env.BASE_URL}cesium/`
  const [C, M, earthly] = await Promise.all([import('@cesium/engine'), import('@cesium/core'), where === 'earth' && import('./earth')])
  const widget = new C.CesiumWidget(container, {
    globe: earthly ? undefined : false, skyBox: false, skyAtmosphere: false, baseLayer: false, scene3DOnly: true, useDefaultRenderLoop: false,
    showRenderLoopErrors: false, shadows: true, blurActiveElementOnCanvasFocus: false,
  })
  const { scene } = widget
  // 그리다 난 오류를 Cesium이 삼키면 빈 화면이 남는다. 밖으로 던져 평면 계기로 바꾸게 한다.
  scene.rethrowRenderErrors = true
  scene.screenSpaceCameraController.enableInputs = false
  scene.backgroundColor = M.Color.fromCssColorString('#a5c8e0')
  scene.fog.enabled = !!earthly
  scene.shadowMap.maximumDistance = 900
  scene.shadowMap.softShadows = true
  scene.shadowMap.darkness = 0.5

  let local = C.Transforms.eastNorthUpToFixedFrame(M.Cartesian3.fromDegrees(0, 0))
  let originM: V3 | null = null, axisM: V3 | null = null
  const vector = (v: V3) => new M.Cartesian3(v[0], v[1], v[2])
  const point = (v: V3) => M.Matrix4.multiplyByPoint(local, vector(v), new M.Cartesian3())
  const direction = (v: V3) => M.Matrix4.multiplyByPointAsVector(local, vector(v), new M.Cartesian3())
  // 남서쪽 위에서 비추는 고정된 해. 시각에 따라 바뀌지 않아 시험 화면이 일정하다.
  scene.light = new C.DirectionalLight({ direction: direction([0.55, 0.45, -0.7]), intensity: 2.6 })

  const shader = new C.CustomShader({
    lightingModel: C.LightingModel.UNLIT,
    uniforms: { u_screens: { type: C.UniformType.SAMPLER_2D, value: new C.TextureUniform({ typedArray: new Uint8Array(4), width: 1, height: 1 }) } },
    fragmentShaderText: `void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
      // 캔버스 색(sRGB)을 셰이더가 쓰는 선형 색으로 바꾼다.
      material.diffuse = pow(texture(u_screens, fsInput.attributes.texCoord_0).rgb, vec3(2.2));
    }`,
  })

  // 조종석 안은 창으로 드는 빛뿐이라 조금 덜 비친다.
  const outer = createSheen(C, 1), inner = createSheen(C, 0.8)

  const skylight = (k: number) => [new M.Cartesian3(0.5 * k, 0.55 * k, 0.62 * k), ...Array.from({ length: 8 }, () => new M.Cartesian3())]
  let ambient = skylight(1)
  const lamp = skylight(0.6)

  type Model = CesiumTypes.Model
  const models: { [name: string]: Model | undefined } = {}
  const state: Record<string, PartState> = {}
  let disposed = false
  const gone = new AbortController()
  const load: LoadModel = async (name, { key = name, ...options } = {}) => {
    state[key] = 'loading'
    try {
      const model = await C.Model.fromGltfAsync({ url: `${import.meta.env.BASE_URL}models/${name}.glb`, scene, modelMatrix: local, ...options })
      if (disposed) return model.destroy()
      model.errorEvent.addEventListener(() => { state[key] = 'failed' })
      model.readyEvent.addEventListener(() => { state[key] = 'ready'; models[key] = model })
      // 대기 반사 지도 대신 하늘빛 하나를 고르게 비춰 그늘진 면도 알아볼 수 있게 한다.
      model.environmentMapManager.enabled = false
      model.imageBasedLighting.sphericalHarmonicCoefficients = ambient
      scene.primitives.add(model)
    } catch { state[key] = 'failed' }
  }
  const earth = earthly ? earthly.createEarth(C, M, widget, (name, options) => load(name, { customShader: name.endsWith('-far') ? outer.shader : undefined, ...options }), models, lowData) : null
  const [SKY, GROUND] = where === 'aurora' ? ['aurora-sky', 'aurora-field'] : ['sky', 'test-field']
  if (!earth) {
    void load(SKY, { shadows: C.ShadowMode.DISABLED })
    void load(GROUND, { shadows: C.ShadowMode.RECEIVE_ONLY })
  }
  void load(EXTERIOR, { customShader: outer.shader })
  void load(COCKPIT, { shadows: C.ShadowMode.DISABLED, show: false, customShader: inner.shader })
  void load(PANEL, { shadows: C.ShadowMode.DISABLED, show: false, customShader: shader })
  const goals = where === 'aurora' ? Object.entries(COURSES).flatMap(([kind, c]) => c.goals.map((_, i) => ({ name: `GOAL_${kind}_${i}`, kind, i })))
    : [0, 1, 2, 3].map(i => ({ name: `GOAL_${i}`, kind: undefined, i }))
  let shade = 1

  /** 노드를 기체 축 기준으로 돌리고 옮긴다. glTF 축(Y위, Z앞)으로 바꾸는 식은 모델 도구와 같다. */
  function pose(model: Model | undefined, name: string, axis: 'forward' | 'right' | 'down', angle: number, move: V3 = [0, 0, 0]) {
    const node = model?.getNode(name)
    if (!node) return
    const turn = axis === 'forward' ? M.Matrix3.fromRotationZ(angle) : axis === 'right' ? M.Matrix3.fromRotationX(-angle) : M.Matrix3.fromRotationY(-angle)
    const change = M.Matrix4.fromRotationTranslation(turn, new M.Cartesian3(-move[1], -move[2], move[0]))
    node.matrix = M.Matrix4.multiply(node.originalMatrix, change, new M.Matrix4())
  }

  function animate(f: SimFrame, light: boolean, dtSec: number) {
    const outside = models[EXTERIOR]
    const { elevator, aileron, rudder } = f.surfaces
    pose(outside, 'ELEVATOR', 'right', -elevator * 25 * DEG)
    pose(outside, 'AILERON_L', 'right', aileron * 20 * DEG)
    pose(outside, 'AILERON_R', 'right', -aileron * 20 * DEG)
    for (const name of ['RUDDER', 'RUDDER_R']) pose(outside, name, 'down', -rudder * 25 * DEG)
    for (const side of ['L', 'R']) pose(outside, `FLAP_${side}`, 'right', f.flap01 * 35 * DEG)
    propeller = (propeller + (3 + 22 * f.thrust01) * dtSec) % (2 * Math.PI)
    for (const side of ['L', 'R']) pose(outside, `PROP_${side}`, 'forward', propeller)
    for (const [name, on] of Object.entries(blink(f.tick))) { const node = outside?.getNode(name); if (node) node.show = on }
    const folded = (1 - f.gear01) * RIGHT_ANGLE
    spec.gearContacts.forEach((g, i) => {
      const angle = g.steers ? folded : g.positionM[1] < 0 ? -folded : folded
      pose(outside, `GEAR_${g.id}`, g.steers ? 'right' : 'forward', angle, [0, 0, -(f.compressionM[i] ?? 0)])
      const node = outside?.getNode(`GEAR_${g.id}`)
      if (node) node.show = f.gear01 > 0.02
    })

    // 레버는 희망값이 아니라 비행 계산이 확인한 값의 위치에 둔다.
    const inside = models[COCKPIT]
    const slide = (id: ControlId, value: number) => pose(inside, id, 'forward', 0, [0, 0, (0.5 - value) * TRAVEL_M])
    slide('POWER', f.throttle01)
    slide('FLAP', 1 - f.flapTarget)
    slide('GEAR', f.gearDown ? 0 : 1)
    slide('BRAKE', 0.5 - f.brake01 * 0.4)
    pose(inside, 'TRIM', 'forward', f.trim * 120 * DEG)
    pose(inside, 'HDG', 'forward', f.assist.hdgRad)
    pose(inside, 'ALT', 'forward', f.assist.altM / 1000 * 2 * Math.PI)
    pose(inside, 'ASSIST', 'forward', 0, [f.assist.mode === 'manual' ? 0 : 0.004, 0, 0])
    pose(inside, 'LIGHT', 'forward', light ? 0 : Math.PI)
    // 조종간은 옆으로 기울이고 앞뒤로 밀고 당긴 양을 한 회전으로 합친다.
    const stick = inside?.getNode('STICK')
    if (stick) {
      const tilt = M.Matrix3.multiply(M.Matrix3.fromRotationZ(aileron * 22 * DEG), M.Matrix3.fromRotationX(-elevator * 18 * DEG), new M.Matrix3())
      stick.matrix = M.Matrix4.multiply(stick.originalMatrix, M.Matrix4.fromRotationTranslation(tilt), new M.Matrix4())
    }
    if (inside) inside.lightColor = light ? new M.Cartesian3(2.6, 2.6, 2.6) : new M.Cartesian3(0.9, 0.95, 1.05)
  }
  // 기체가 화면에서 비슷한 크기로 보이게 물러난다. 하늬 12에서 27m다.
  const BACK_M = 27 * Math.max(spec.spanM / 17, (spec.hullPointsM[0][0] - spec.hullPointsM[2][0]) / 13)
  let propeller = 0
  let smoothHeading: number | null = null

  function aim(f: SimFrame, { place, look, covered }: Camera, dtSec: number) {
    const { localM, qBodyToLocal } = f
    const frustum = scene.camera.frustum as InstanceType<typeof CesiumTypes.PerspectiveFrustum>
    const { clientWidth, clientHeight } = widget.canvas
    const aspect = clientWidth / Math.max(1, clientHeight)
    if (place === 'cockpit') {
      const { forward, down } = basisOf(look)
      const eye = rotate(qBodyToLocal, EYE)
      const { tanX, tanY } = lens(aspect, look.zoom)
      frustum.fov = 2 * Math.atan(aspect >= 1 ? tanX : tanY)
      scene.camera.setView({
        destination: point([localM[0] + eye[0], localM[1] + eye[1], localM[2] + eye[2]]),
        orientation: { direction: direction(rotate(qBodyToLocal, forward)), up: direction(rotate(qBodyToLocal, [-down[0], -down[1], -down[2]])) },
      })
      return
    }
    // 바깥 카메라는 기수 방향을 조금 늦게 따라가고 기울기는 따라가지 않는다.
    const turn = Math.atan2(Math.sin(f.headingRad - (smoothHeading ?? f.headingRad)), Math.cos(f.headingRad - (smoothHeading ?? f.headingRad)))
    smoothHeading = (smoothHeading ?? f.headingRad) + turn * Math.min(1, dtSec * 2.5)
    const pitch = Math.min(1.4, Math.max(-0.6, 0.2 - look.pitchRad))
    const q = fromAttitude(smoothHeading + look.yawRad, -pitch, 0)
    const [ahead, below] = [rotate(q, [1, 0, 0]), rotate(q, [0, 0, 1])]
    const distance = BACK_M / look.zoom
    const floor = f.heightM === null ? -Infinity : localM[2] - f.heightM - spec.gearContacts[0].positionM[2] + 1.2
    const at: V3 = [localM[0] - ahead[0] * distance, localM[1] - ahead[1] * distance, Math.max(floor, localM[2] + 1.5 - ahead[2] * distance)]
    frustum.fov = 60 * DEG
    // 아래쪽이 덮이면 시선만 숙여 기체를 남은 화면 가운데로 올린다.
    const [c, k] = covered ? [Math.cos(11 * DEG), Math.sin(11 * DEG)] : [1, 0]
    const mixed = (a: V3, b: V3, p: number, r: number): V3 => [a[0] * p + b[0] * r, a[1] * p + b[1] * r, a[2] * p + b[2] * r]
    scene.camera.setView({ destination: point(at), orientation: { direction: direction(mixed(ahead, below, c, k)), up: direction(mixed(below, ahead, -c, k)) } })
  }

  return {
    canvas: widget.canvas,
    /** 조종석은 실내와 계기 화면이 모두 있어야 쓸 수 있다. */
    get cockpit(): PartState {
      const parts = [state[COCKPIT], state[PANEL]]
      return parts.includes('failed') ? 'failed' : parts.every(p => p === 'ready') ? 'ready' : 'loading'
    },
    /** 외부 시점에 보이는 것. 하나라도 없으면 화면만 보고 날 수 없다. */
    get outside(): PartState {
      const parts = [state[EXTERIOR], ...earth ? earth.ports.map(id => state[id]) : [state[GROUND]]]
      return parts.includes('failed') ? 'failed' : parts.every(p => p === 'ready') ? 'ready' : 'loading'
    },
    /** around는 실지형 화면에만 쓴다. 비행을 시작하기 전에는 null이다. */
    draw(f: SimFrame, camera: Camera, light: boolean, dtSec: number, around: Surroundings | null = null) {
      const { localM } = f
      if (f.originM && (f.originM !== originM || f.axisM !== axisM)) {
        ({ originM, axisM } = f)
        const { east: e, north: n, up: u } = frameAt(f.originM, axisM), o = f.originM
        local = new M.Matrix4(e[0], n[0], u[0], o[0], e[1], n[1], u[1], o[1], e[2], n[2], u[2], o[2], 0, 0, 0, 1)
      }
      const [x, y, z, w] = f.qBodyToLocal
      // Cesium이 읽은 모델은 전방, 좌측, 상방 축이므로 전방 축으로 반 바퀴 돌려 기체 축에 맞춘다.
      const q = M.Quaternion.multiply(new M.Quaternion(x, y, z, w), new M.Quaternion(1, 0, 0, 0), new M.Quaternion())
      const body = M.Matrix4.multiply(local, M.Matrix4.fromTranslationQuaternionRotationScale(vector(localM), q, new M.Cartesian3(1, 1, 1)), new M.Matrix4())
      const inside = camera.place === 'cockpit' && this.cockpit === 'ready'
      for (const name of [EXTERIOR, COCKPIT, PANEL]) if (models[name]) models[name].modelMatrix = body
      for (const name of [COCKPIT, PANEL]) if (models[name]) models[name].show = inside
      const fuselage = models[EXTERIOR]?.getNode('FUSELAGE')
      if (fuselage) fuselage.show = !inside
      if (models[SKY]) models[SKY].modelMatrix = M.Matrix4.multiplyByTranslation(local, new M.Cartesian3(localM[0], localM[1], 0), new M.Matrix4())
      // 훈련의 목표는 항로 지점이 아니라 이룬 수로 센다.
      const { mission } = f.chart, next = mission ? mission.done : f.chart.route.length ? f.goalIndex : -1
      for (const { name, kind, i } of goals) { const goal = models[GROUND]?.getNode(name); if (goal) goal.show = i === next && kind === mission?.kind }
      animate(f, light, dtSec)
      aim(f, inside ? camera : { ...camera, place: 'outside' }, dtSec)
      if (earth) {
        earth.update(f, around, dtSec)
        // 해가 지면 고르게 비추던 하늘빛도 함께 줄인다.
        const next = Math.round((0.12 + 0.88 * earth.daylight) * 20) / 20
        if (next !== shade) { shade = next; outer.setDay(shade); inner.setDay(shade); ambient = skylight(shade); for (const m of Object.values(models)) if (m) m.imageBasedLighting.sphericalHarmonicCoefficients = ambient }
        // 밤에는 계기 조명이 조작면도 비춘다.
        const inside = models[COCKPIT]
        if (inside) inside.imageBasedLighting.sphericalHarmonicCoefficients = light && shade < 0.6 ? lamp : ambient
      }
      widget.resize()
      widget.render()
    },
    setQuality(q: Quality) {
      scene.shadowMap.enabled = q.shadows
      scene.msaaSamples = q.samples
      widget.resolutionScale = q.resolution
      earth?.setQuality(q)
    },
    /** 계기 그림 한 장을 조종석 화면에 올린다. */
    paint(image: ImageData) {
      shader.setUniform('u_screens', new C.TextureUniform({ typedArray: new Uint8Array(image.data.buffer), width: ATLAS.w, height: ATLAS.h, repeat: false }))
    },
    /** 그래픽 장치를 잃으면 부른다. Cesium의 공용 캐시가 닫은 캔버스를 계속 갖고 있으므로, 버릴 때 떼지 않으면 장면 전체가 메모리에 남는다. */
    onLost(lost: () => void) { widget.canvas.addEventListener('webglcontextlost', lost, { signal: gone.signal }) },
    dispose() { disposed = true; gone.abort(); earth?.dispose(); widget.destroy() },
  }
}
export type FlightScene = Awaited<ReturnType<typeof createFlightScene>>
