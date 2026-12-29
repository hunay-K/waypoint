// 격납고 화면에 쓰는 기체 사진을 게임과 같은 장면에서 찍는다. 모델을 고친 뒤에 다시 실행한다.
// 실행: npm run pictures   결과: public/hangar/*.webp   시험과 같이 PC에 설치된 Edge로 찍는다.
import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import sharp from 'sharp'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url)), port = 4187
/** 기종마다 카메라의 방위, 높이(도)와 확대. 그림 자리가 세로로 길 때와 가로로 길 때 모두 기체가 잘리지 않게 정사각형 가운데에 담는다. */
const SHOTS = { hani12: [126, 4, 1.42], maru40: [126, 4, 1.45], lumenS: [118, 5, 1.55], vectorF: [128, 5, 1.6], atlasB: [130, 4, 1.38], griffinC: [128, 5, 1.45] }

const page = '<!doctype html><style>html,body,#stage{margin:0;height:100%;overflow:hidden}.cesium-widget,.cesium-widget canvas{width:100%;height:100%;display:block}.cesium-widget-credits{display:none!important}</style><div id=stage></div><script type=module src=/picture.js></script>'
const script = `import { createFlightScene } from '/src/render/flightScene.ts'
import { specOf } from '/src/aircraft/specs.ts'
import { fromAttitude } from '/src/sim/math.ts'
const craft = new URLSearchParams(location.search).get('craft'), spec = specOf(craft), headingRad = -Math.PI / 2, zero = [0, 0, 0]
// 격납고 앞에 세워 둔 기체. 엔진은 멎어 있다.
const frame = { sessionId: 'picture', tick: 600, simUtcMs: 0, localM: [100, 1165, spec.gearContacts[0].positionM[2]], originM: null, axisM: null, qBodyToLocal: fromAttitude(headingRad, 0, 0), velocityLocalMps: zero, massKg: spec.maxMassKg, fuelKg: 0, onGround: true, gear01: 1, flap01: 0, headingRad, pitchRad: 0, rollRad: 0, airspeedMps: 0, windEnuMps: zero, groundSpeedMps: 0, climbMps: 0, heightM: 0, altitudeM: 0, throttle01: 0, thrust01: 0, surfaces: { elevator: 0, aileron: 0, rudder: 0 }, trim: 0, brake01: 1, gearDown: true, flapTarget: 0, compressionM: zero, stall: false, assist: { mode: 'manual', phase: 'parked', hdgOn: false, altOn: false, hdgRad: 0, altM: 0 }, goalIndex: -1, rejection: null, chart: {} }
const scene = await createFlightScene(document.querySelector('#stage'), 'field', craft, false)
scene.setQuality({ shadows: true, fineClouds: false, buildingsKm: 0, resolution: 1, terrainPx: 2, samples: 4 })
window.shoot = async (yaw, pitch, zoom) => {
  const view = { place: 'outside', covered: false, look: { yawRad: yaw * Math.PI / 180, pitchRad: pitch * Math.PI / 180, zoom } }
  for (let i = 0; i < 60 || scene.outside === 'loading'; i++) { scene.draw(frame, view, true, 0); await new Promise(requestAnimationFrame) }
  return scene.outside
}`

mkdirSync(`${root}public/hangar`, { recursive: true })
const server = await createServer({
  root, cacheDir: `${tmpdir()}/waypoint-pictures`, logLevel: 'error', server: { port, hmr: false },
  plugins: [{ name: 'picture', configureServer: s => {
    s.middlewares.use('/picture.js', (_req, res) => { res.setHeader('content-type', 'text/javascript'); res.end(script) })
    s.middlewares.use('/picture.html', async (_req, res) => { res.setHeader('content-type', 'text/html'); res.end(await s.transformIndexHtml('/picture.html', page)) })
  } }],
})
await server.listen()
const browser = await chromium.launch({ channel: 'msedge' })
try {
  await Promise.all(Object.entries(SHOTS).map(async ([craft, shot]) => {
    const tab = await browser.newPage({ viewport: { width: 1440, height: 1440 } })
    // 처음 한 번은 Cesium을 묶느라 1분 넘게 걸린다.
    tab.setDefaultTimeout(240_000)
    tab.on('pageerror', e => { throw e })
    await tab.goto(`http://127.0.0.1:${port}/picture.html?craft=${craft}`)
    await tab.waitForFunction('window.shoot')
    const state = await tab.evaluate(a => window.shoot(...a), shot)
    if (state !== 'ready') throw new Error(`${craft}: ${state}`)
    const { size } = await sharp(await tab.screenshot()).webp({ quality: 84 }).toFile(`${root}public/hangar/${craft}.webp`)
    console.log(`${craft}.webp  ${(size / 1024).toFixed(0)} KB`)
    await tab.close()
  }))
} finally { await browser.close(); await server.close() }
