import type * as CesiumTypes from '@cesium/engine'
import type * as CoreTypes from '@cesium/core'
import type { V3 } from '../domain/types'
import type { SimFrame } from '../sim/frame'
import type { Other } from '../sim/host'
import { clamp, dot, fromAttitude } from '../sim/math'
import type { SimState } from '../sim/state'
import type { Weather } from '../weather/weather'
import { openPorts, runwayAltitude, runwayPoint, type Port } from '../world/airport/port'
import { ecef, frameAt, geodetic } from '../world/GeoFrame'
import { geoidAt } from '../world/geoid'
import { createEarthGround, loadHeight } from '../world/ground'
import { EARTH, openPacks } from '../world/packs'
import { distanceKm } from '../world/regions'
import { decodeTile, POSTS } from '../world/SurfaceProvider'
import { PRESETS, type Quality } from './quality'
import { hasImage, hasTerrain, heightsFor, heightSource } from './terrain'

type Cesium = typeof CesiumTypes
type Core = typeof CoreTypes
export type LoadModel = (name: string, options?: Partial<Parameters<typeof CesiumTypes.Model.fromGltfAsync>[0]> & { key?: string }) => Promise<void>
/** 실지형 화면이 비행 상태에서 읽는 것 */
export interface Surroundings { state: SimState; weather: Weather; others: readonly Other[] }

const HAZE_DAY: V3 = [0.74, 0.8, 0.87], HAZE_NIGHT: V3 = [0.02, 0.03, 0.06]
const LIGHT_GAP_M = 60
/** 이 안에 들어온 공항의 모델과 활주로등만 올린다. */
const PORT_KM = 60, PORT_KM_LOW_DATA = 20
const EARTH_IMAGE_LEVELS = 5

/** 가시거리, 구름층, 강수를 한 번에 그린다. 거리는 깊이 버퍼에서 읽으므로 조종석 안에는 영향이 없다. */
// Cesium의 주석 제거기는 줄바꿈이 없는 블록 주석에서 오류를 낸다. 셰이더 안에는 // 주석만 쓴다.
const WEATHER_SHADER = `
uniform sampler2D colorTexture;
uniform sampler2D depthTexture;
uniform vec3 u_up, u_east, u_north, u_haze;
uniform vec2 u_at, u_drift;
uniform float u_fine, u_altitude, u_base, u_cover, u_visibility, u_top, u_time, u_rain, u_snow, u_light;
in vec2 v_textureCoordinates;

float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
// 단순한 구름은 잔무늬 두 겹을 그 평균값으로 대신해 구름의 양은 같게 둔다.
float cloud(vec2 p) { return noise(p) * 0.5 + noise(p * 2.1 + 7.3) * 0.27 + (u_fine > 0.5 ? noise(p * 4.3 + 3.1) * 0.15 + noise(p * 9.1) * 0.08 : 0.115); }
// 높이 u_top 아래의 연무 속을 지나는 길이. 그 위의 공기는 훨씬 맑다.
float haze(float d, float up) {
  float edge = abs(up) < 1e-4 ? 1e9 : (u_top - u_altitude) / up;
  float inside = u_altitude < u_top ? (up > 0.0 ? min(d, edge) : d) : (up < 0.0 ? max(0.0, d - edge) : 0.0);
  // 하늘의 색은 대기 그림에 이미 들어 있으므로 연무층 위의 거리는 땅과 물체에만 더한다.
  if (d < 200000.0) return 1.0 - exp(-3.912 * (inside / u_visibility + (d - inside) / 150000.0));
  // 지평선 바로 위의 하늘을 땅의 연무와 이어 경계선이 도드라지지 않게 한다.
  return max(1.0 - exp(-3.912 * inside / u_visibility), 0.85 * exp(-12.0 * max(up + 0.02, 0.0)));
}
float drops(vec2 uv, float speed, float width, float len) {
  float sum = 0.0;
  for (int i = 0; i < 3; i++) {
    float k = 1.0 + float(i) * 0.7;
    vec2 p = uv * vec2(70.0, 6.0 / len) * k + float(i) * 17.0;
    float column = floor(p.x);
    p.y += u_time * speed * k + hash(vec2(column, float(i))) * 50.0;
    float on = step(0.72, hash(vec2(column, floor(p.y))));
    sum += on * smoothstep(width, 0.0, abs(fract(p.x) - 0.5)) * smoothstep(0.5, 0.0, abs(fract(p.y) - 0.5)) / k;
  }
  return sum;
}
void main() {
  vec4 color = texture(colorTexture, v_textureCoordinates);
  float depth = czm_readDepth(depthTexture, v_textureCoordinates);
  vec2 xy = 2.0 * v_textureCoordinates - 1.0;
  vec4 near = czm_inverseProjection * vec4(xy, 0.0, 1.0);
  vec3 ray = normalize(near.xyz / near.w);
  float d = 200000.0;
  if (depth < 1.0) { vec4 p = czm_inverseProjection * vec4(xy, depth, 1.0); d = min(d, length(p.xyz / p.w)); }
  float up = dot(ray, u_up);
  vec3 rgb = mix(color.rgb, u_haze, haze(d, up));

  float t = (u_base - u_altitude) / (abs(up) < 1e-4 ? 1e-4 : up);
  if (u_cover > 0.02 && t > 0.0 && t < d) {
    vec2 at = (u_at + vec2(dot(ray, u_east), dot(ray, u_north)) * t) / 2600.0 + u_drift;
    float amount = smoothstep(1.02 - u_cover, 1.3 - u_cover, cloud(at) + 0.22);
    vec3 lit = mix(vec3(0.97), u_altitude < u_base ? vec3(0.58, 0.62, 0.67) : vec3(0.9, 0.92, 0.95), u_cover) * max(0.05, u_light);
    lit *= 0.9 + 0.2 * cloud(at * 3.0);
    float far = 1.0 - exp(-t / 45000.0);
    rgb = mix(rgb, mix(lit, u_haze, max(haze(t, up), far)), amount * (1.0 - far * 0.6));
  }
  // 구름층을 지나는 동안에는 바깥이 하얗게 가린다.
  float within = u_cover * smoothstep(150.0, 0.0, abs(u_altitude - u_base));
  if (d > 4.0) rgb = mix(rgb, u_haze, within * 0.9);

  if (d > 4.0 && u_altitude < u_base) {
    float aspect = czm_viewport.z / czm_viewport.w;
    vec2 uv = vec2(v_textureCoordinates.x * aspect, v_textureCoordinates.y);
    if (u_rain > 0.0) rgb = mix(rgb, vec3(0.8, 0.85, 0.9) * max(0.15, u_light), drops(uv + vec2(v_textureCoordinates.y * 0.05, 0.0), 9.0, 0.06, 0.35) * 0.35);
    if (u_snow > 0.0) rgb = mix(rgb, vec3(0.97) * max(0.2, u_light), min(1.0, drops(uv * 0.8 + 0.02 * sin(u_time + uv.y * 9.0), 1.6, 0.16, 0.06)) * 0.45);
  }
  out_FragColor = vec4(rgb, color.a);
}`

/**
 * 지구본과 실제 지형, 영상, 열어 둔 구역의 공항, 해와 날씨. 비행 계산이 쓰는 지면과는 따로 받으므로
 * 화면 자료가 늦거나 없어도 비행과 접촉 판정은 달라지지 않는다.
 */
export function createEarth(C: Cesium, M: Core, widget: CesiumTypes.CesiumWidget, load: LoadModel, models: Record<string, CesiumTypes.Model | undefined>, lowData: boolean) {
  const { scene } = widget, { globe } = scene
  const point = (v: V3) => new M.Cartesian3(v[0], v[1], v[2])
  const ports = openPorts()
  const ground = createEarthGround()
  const tiling = new C.GeographicTilingScheme()

  // ── 지형
  const terrain = new C.CustomHeightmapTerrainProvider({
    width: POSTS, height: POSTS, tilingScheme: tiling, credit: EARTH.source,
    callback: async (x: number, y: number, level: number) => {
      const found = heightSource(x, y, level), id = `${level}/${x}/${y}`
      return heightsFor(level, x, y, found?.code === '1' ? await decodeTile(id, await loadHeight(found.index.id)(id), found.index, found.scaleM) : null)
    },
  })
  terrain.getTileDataAvailable = hasTerrain
  // 받지 못한 타일은 바로 위 단계의 지형으로 그린다.
  terrain.errorEvent.addEventListener(() => {})
  widget.terrainProvider = terrain
  globe.depthTestAgainstTerrain = true
  globe.showGroundAtmosphere = false
  globe.enableLighting = true
  globe.baseColor = M.Color.fromCssColorString('#26405a')
  scene.fog.renderable = false

  // ── 영상. 지구 전체의 바탕 위에 열어 둔 구역의 위성 영상을 얹는다.
  const image = (id: string, options: Partial<CesiumTypes.UrlTemplateImageryProvider.ConstructorOptions>) => {
    const layer = new C.UrlTemplateImageryProvider({ url: `${import.meta.env.BASE_URL}world/${id}/image/{z}/{x}/{y}.webp`, tilingScheme: tiling, tileWidth: 256, tileHeight: 256, ...options })
    layer.errorEvent.addEventListener(() => {})
    scene.imageryLayers.addImageryProvider(layer)
    return layer
  }
  image(EARTH.id, { maximumLevel: EARTH_IMAGE_LEVELS })
  for (const pack of openPacks()) {
    const { credit } = pack.imagery, levels = lowData ? pack.imagery.levels.slice(0, -1) : pack.imagery.levels
    const layer = image(pack.index.id, { credit, rectangle: M.Rectangle.fromDegrees(...pack.index.bounds), minimumLevel: levels[0].level, maximumLevel: levels.at(-1)!.level })
    const fetchImage = layer.requestImage.bind(layer)
    layer.requestImage = (x, y, level, request) => hasImage(pack, x, y, level) ? fetchImage(x, y, level, request) : Promise.reject(new Error('없는 영상'))
  }

  // ── 하늘과 해
  scene.skyAtmosphere = new C.SkyAtmosphere()
  scene.light = new C.SunLight({ intensity: 2.2 })
  scene.sun = new C.Sun()

  // ── 공항. 가까워지면 한 번만 올린다.
  const lamps = scene.primitives.add(new C.PointPrimitiveCollection())
  const near = new Set<Port>()
  let quality: Quality = PRESETS.medium
  function approach(lonDeg: number, latDeg: number) {
    for (const port of ports) {
      const km = distanceKm(port.data.reference, [lonDeg, latDeg]), buildings = models[port.id]?.getNode('BUILDINGS')
      if (buildings) buildings.show = km < quality.buildingsKm
      if (near.has(port) || km > (lowData ? PORT_KM_LOW_DATA : PORT_KM)) continue
      near.add(port)
      const [lon, lat] = port.data.reference, { pad } = port.data
      void load(port.id, { modelMatrix: C.Transforms.eastNorthUpToFixedFrame(M.Cartesian3.fromDegrees(lon, lat, port.data.referenceHeightM + geoidAt(lon, lat))), shadows: C.ShadowMode.RECEIVE_ONLY })
      ground.request([pad.west, pad.south, pad.east, pad.north], 1)
      for (const r of port.runways) for (let along = 0; along <= r.lengthM; along += LIGHT_GAP_M) for (const side of [-1, 1]) {
        const [x, y] = runwayPoint(r, along), off = side * (r.widthM / 2 + 2), at = port.frame.toEcef([x + r.dir[1] * off, y - r.dir[0] * off, runwayAltitude(r, along) + 0.5])
        lamps.add({ position: point(at), pixelSize: 5, color: along > r.lengthM - 600 ? M.Color.fromCssColorString('#ffd27a') : M.Color.WHITE, scaleByDistance: new M.NearFarScalar(200, 1, 12_000, 0.35) })
      }
    }
  }

  // ── 지상 이동 안내선
  const lines = scene.primitives.add(new C.PolylineCollection())
  let lineOf = ''
  function guide(s: SimState) {
    const taxi = s.ops?.guide ? s.ops.taxi : null, key = taxi ? `${taxi.requestId}:${ground.waiting}` : ''
    if (key === lineOf) return
    lineOf = key
    lines.removeAll()
    if (!taxi) return
    const port = ports.find(p => p.id === taxi.portId)!
    lines.add({
      width: 7, material: C.Material.fromType('Color', { color: M.Color.fromCssColorString('#5fe08a').withAlpha(0.85) }),
      positions: taxi.points.map(([x, y]) => { const { lonDeg, latDeg } = geodetic(port.frame.toEcef([x, y, 0])); return M.Cartesian3.fromDegrees(lonDeg, latDeg, altitudeAt(port, lonDeg, latDeg) + 0.35 + geoidAt(lonDeg, latDeg)) }),
    })
  }
  const altitudeAt = (port: Port, lon: number, lat: number) => { const g = ground.sample(lon, lat); return 'missing' in g ? port.data.referenceHeightM : g.altitudeM }

  // ── 주변 항공기. 플레이어의 기체와 같은 외형을 쓴다.
  const wheelsM = 1.35
  const asked = new Set<string>()
  function crowd(others: readonly Other[]) {
    for (const id of asked) { const m = models[id]; if (m) m.show = others.some(o => o.id === id) }
    for (const o of others) {
      if (!asked.has(o.id)) { asked.add(o.id); void load('hani12-far', { key: o.id }) }
      const model = models[o.id]
      if (!model) continue
      const port = ports.find(p => o.id.startsWith(p.id)) ?? ports[0]
      const frame = frameAt(ecef(o.lonDeg, o.latDeg, (o.altitudeM ?? altitudeAt(port, o.lonDeg, o.latDeg)) + geoidAt(o.lonDeg, o.latDeg)))
      model.modelMatrix = bodyMatrix(frame.originM, [0, 0, wheelsM], fromAttitude(o.headingRad, o.pitchRad, 0))
    }
  }
  function bodyMatrix(originM: V3, localM: V3, [x, y, z, w]: readonly number[]) {
    // Cesium이 읽은 모델은 전방, 좌측, 상방 축이므로 전방 축으로 반 바퀴 돌려 기체 축에 맞춘다.
    const q = M.Quaternion.multiply(new M.Quaternion(x, y, z, w), new M.Quaternion(1, 0, 0, 0), new M.Quaternion())
    return M.Matrix4.multiply(C.Transforms.eastNorthUpToFixedFrame(point(originM)), M.Matrix4.fromTranslationQuaternionRotationScale(point(localM), q, new M.Cartesian3(1, 1, 1)), new M.Matrix4())
  }

  // ── 날씨
  const eye = (v: V3) => M.Matrix4.multiplyByPointAsVector(scene.camera.viewMatrix, point(v), new M.Cartesian3())
  const sky = { frame: frameAt([6_378_137, 0, 0]), at: new M.Cartesian2(), drift: new M.Cartesian2(), altitudeM: 0, light: 1, time: 0, weather: null as Weather | null, haze: new M.Cartesian3(...HAZE_DAY) }
  const value = (read: (w: Weather) => number, none = 0) => () => sky.weather ? read(sky.weather) : none
  let before: V3 | null = null
  const stage = scene.postProcessStages.add(new C.PostProcessStage({
    fragmentShader: WEATHER_SHADER,
    uniforms: {
      u_up: () => eye(sky.frame.up), u_east: () => eye(sky.frame.east), u_north: () => eye(sky.frame.north), u_haze: () => sky.haze, u_at: () => sky.at, u_drift: () => sky.drift,
      u_fine: () => Number(quality.fineClouds), u_altitude: () => sky.altitudeM, u_time: () => sky.time, u_light: () => sky.light,
      u_base: value(w => w.cloudBaseM, 9000), u_cover: value(w => w.cloudCover01), u_visibility: value(w => w.visibilityM, 60_000),
      // 짙은 안개는 땅에 낮게 깔리고, 흐린 날의 연무는 구름 아래를 채운다. 맑으면 순항 고도보다 낮은 곳에만 있다.
      u_top: value(w => w.visibilityM < 2500 && w.precipitation === 'none' ? 350 : Math.min(w.visibilityM < 10_000 ? 3000 : 1500, w.cloudBaseM), 1500),
      u_rain: value(w => Number(w.precipitation === 'rain')), u_snow: value(w => Number(w.precipitation === 'snow')),
    },
  })) as CesiumTypes.PostProcessStage

  return {
    bodyMatrix,
    /** 모델을 올린 공항 */
    get ports() { return [...near].map(p => p.id) },
    /** 낮이면 1, 한밤이면 0 */
    get daylight() { return sky.light },
    update(f: SimFrame, around: Surroundings | null, dtSec: number) {
      const frame = frameAt(f.originM!, f.axisM), hereM = frame.toEcef(f.localM), here = geodetic(hereM)
      approach(here.lonDeg, here.latDeg)
      widget.clock.currentTime = M.JulianDate.fromDate(new Date(f.simUtcMs))
      sky.frame = frame
      sky.altitudeM = scene.camera.positionCartographic.height - geoidAt(here.lonDeg, here.latDeg)
      // 원점을 옮겨도 구름 무늬가 이어지도록 지난번 자리에서 움직인 거리를 더해 간다.
      const [e, n] = frame.toLocal(before ?? hereM)
      sky.at = new M.Cartesian2(sky.at.x + f.localM[0] - e, sky.at.y + f.localM[1] - n)
      before = hereM
      sky.time += dtSec
      const sun = M.Matrix3.multiplyByVector(C.Transforms.computeTemeToPseudoFixedMatrix(widget.clock.currentTime), C.Simon1994PlanetaryPositions.computeSunPositionInEarthInertialFrame(widget.clock.currentTime), new M.Cartesian3())
      const high = dot([sun.x, sun.y, sun.z], frame.up) / Math.hypot(sun.x, sun.y, sun.z)
      sky.light = clamp((high + 0.1) / 0.3, 0, 1)
      sky.haze = new M.Cartesian3(...HAZE_DAY.map((v, i) => HAZE_NIGHT[i] + (v - HAZE_NIGHT[i]) * sky.light * (1 - 0.25 * (around?.weather.cloudCover01 ?? 0))))
      // 구름 아래에서는 햇빛이 흩어져 그림자가 옅다.
      const shade = around && sky.altitudeM < around.weather.cloudBaseM ? around.weather.cloudCover01 : 0
      ;(scene.light as CesiumTypes.SunLight).intensity = 2.2 * (1 - 0.6 * shade)
      scene.shadowMap.darkness = 0.3 + 0.6 * shade
      lamps.show = sky.light < 0.5 || (around?.weather.visibilityM ?? 1e5) < 7000
      if (!around) return
      sky.weather = around.weather
      const [we, wn] = around.weather.windEnuMps
      sky.drift = new M.Cartesian2(sky.drift.x - we * dtSec / 2600, sky.drift.y - wn * dtSec / 2600)
      guide(around.state)
      crowd(around.others)
    },
    setQuality(next: Quality) { quality = next; globe.maximumScreenSpaceError = next.terrainPx * (lowData ? 2 : 1) },
    dispose() { ground.cancel(1); void stage },
  }
}
