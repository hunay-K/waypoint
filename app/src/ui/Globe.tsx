import { useEffect, useRef, useState } from 'react'
import type { LonLat } from '../world/airport/graph'
import { REGIONS } from '../world/regions'
import { fit, groups, line, project, RADIUS, turn, unproject, wrapLon, ZOOM, type GlobeView } from './globeView'

const VERTEX = `#version 300 es
in vec2 p; out vec2 q; uniform vec2 aspect;
void main() { q = p * aspect; gl_Position = vec4(p, 0., 1.); }`
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 q; out vec4 color; uniform sampler2D map; uniform vec3 view; uniform float lod, edge;
void main() {
  vec2 d = q / view.z; float r = length(d);
  if (r > 1.) { float glow = max(0., 1. - (r - 1.) * 14.); color = vec4(vec3(.28, .55, .78) * glow * glow * .55, 1.) + vec4(.039, .094, .149, 0.); return; }
  float c = sqrt(1. - r * r), s0 = sin(view.y), c0 = cos(view.y);
  float lat = asin(clamp(d.y * c0 + c * s0, -1., 1.)), lon = view.x + atan(d.x, c * c0 - d.y * s0);
  vec3 land = textureLod(map, vec2(lon / 6.2831853 + .5, .5 - lat / 3.1415927), lod).rgb;
  color = vec4(mix(land * (.45 + .75 * c), vec3(.45, .7, .9), pow(1. - c, 5.) * .5), 1.);
}`

/** 지구 그림을 그린다. 그래픽 장치를 쓸 수 없으면 null이고, 그때도 표식과 항로는 그대로 쓴다. */
function paintEarth(canvas: HTMLCanvasElement, onReady: () => void) {
  const gl = canvas.getContext('webgl2')
  if (!gl) return null
  const program = gl.createProgram()
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) { const s = gl.createShader(type)!; gl.shaderSource(s, source); gl.compileShader(s); gl.attachShader(program, s) }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(gl.getAttribLocation(program, 'p'), 2, gl.FLOAT, false, 0, 0)
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([28, 60, 88, 255]))
  const image = new Image()
  let widthPx = 1
  image.onload = () => {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    widthPx = image.width
    onReady()
  }
  image.src = `${import.meta.env.BASE_URL}world/earth/map.webp`
  const at = (name: string) => gl.getUniformLocation(program, name)
  return {
    draw(v: GlobeView) {
      const { clientWidth: w, clientHeight: h } = canvas, k = Math.min(devicePixelRatio, 2), short = Math.min(w, h)
      if (!short) return
      if (canvas.width !== Math.round(w * k) || canvas.height !== Math.round(h * k)) { canvas.width = Math.round(w * k); canvas.height = Math.round(h * k) }
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.uniform2f(at('aspect'), w / short, h / short)
      gl.uniform3f(at('view'), v.lonDeg * Math.PI / 180, v.latDeg * Math.PI / 180, RADIUS * v.zoom)
      // 화면 한 칸이 그림 몇 칸을 덮는지로 축소 단계를 정한다. 날짜 변경선에서도 이음매가 없다.
      gl.uniform1f(at('lod'), Math.max(0, Math.log2(widthPx / (2 * Math.PI * RADIUS * v.zoom * short / 2 * k))))
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    },
    dispose: () => gl.getExtension('WEBGL_lose_context')?.loseContext(),
  }
}

/** 돌려 보는 지구본. route는 강조할 공항의 차례, pick이 있으면 빈 곳을 눌러 위치를 고른다. */
export function Globe({ here, route, onAirport, picked, onPick }: {
  here?: string; route: readonly string[]; onAirport?(id: string): void; picked?: LonLat | null; onPick?(at: LonLat): void
}) {
  const points = route.map(id => REGIONS.flatMap(r => r.airports).find(a => a.id === id)!.at)
  const target = fit(picked ? [picked] : points)
  const [view, setView] = useState<GlobeView>(() => ({ ...target, zoom: Math.min(target.zoom, picked ? 2.6 : 7) }))
  const [size, setSize] = useState({ w: 0, h: 0 })
  const box = useRef<HTMLDivElement>(null), earth = useRef<ReturnType<typeof paintEarth>>(null)
  const now = useRef(view), flying = useRef(0), drag = useRef<{ x: number; y: number; view: GlobeView; moved: boolean } | null>(null)
  now.current = view
  const go = (next: GlobeView) => {
    cancelAnimationFrame(flying.current)
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return setView(next)
    const from = now.current, start = performance.now()
    const tick = (t: number) => { const k = Math.min(1, (t - start) / 500); setView(turn(from, next, k * k * (3 - 2 * k))); if (k < 1) flying.current = requestAnimationFrame(tick) }
    flying.current = requestAnimationFrame(tick)
  }
  const first = useRef(true)
  useEffect(() => { if (first.current) { first.current = false; return } if (points.length) go(points.length > 1 ? target : { ...target, zoom: Math.max(2.6, Math.min(now.current.zoom, 7)) }) }, [route.join()])
  useEffect(() => {
    // 해제한 그래픽 장치는 같은 캔버스에서 되살릴 수 없으므로 캔버스도 함께 만들고 지운다.
    const element = box.current!, canvas = document.createElement('canvas')
    canvas.ariaHidden = 'true'
    canvas.addEventListener('webglcontextlost', () => { canvas.hidden = true })
    element.prepend(canvas)
    earth.current = paintEarth(canvas, () => earth.current?.draw(now.current))
    const observer = new ResizeObserver(() => setSize({ w: element.clientWidth, h: element.clientHeight }))
    observer.observe(element)
    // React의 wheel은 기본 동작을 막을 수 없어 직접 단다.
    const wheel = (e: WheelEvent) => { e.preventDefault(); cancelAnimationFrame(flying.current); setView(v => zoomed(v, Math.exp(-e.deltaY * 0.0015))) }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => { observer.disconnect(); cancelAnimationFrame(flying.current); earth.current?.dispose(); canvas.remove() }
  }, [])
  useEffect(() => earth.current?.draw(view), [view, size])

  const short = Math.min(size.w, size.h) / 2, place = (at: LonLat) => { const p = project(view, at); return { ...p, x: size.w / 2 + p.x * short, y: size.h / 2 - p.y * short } }
  const under = (e: React.PointerEvent) => { const r = box.current!.getBoundingClientRect(); return unproject(view, (e.clientX - r.left - size.w / 2) / short, (size.h / 2 - e.clientY + r.top) / short) }
  const path = points.slice(1).flatMap((p, i) => line(points[i], p)).map(place)
  const cross = picked && place(picked)
  // 이름표가 겹치면 뒤의 것을 점 위로 올린다. 현재 위치와 항로가 먼저 자리를 잡는다.
  const taken: { x: number; y: number; half: number }[] = []
  const pins = groups(REGIONS, view.zoom).flatMap(g => {
    const p = place(g.at)
    if (!p.visible || p.x < 0 || p.y < 0 || p.x > size.w || p.y > size.h) return []
    const state = g.airports.some(a => a.id === here) ? 'here' : g.airports.some(a => route.includes(a.id)) ? 'route' : g.airports.every(a => a.check === 'pending') ? 'pending' : undefined
    return [{ ...g, p, state }]
  }).sort((a, b) => Number(b.state === 'here' || b.state === 'route') - Number(a.state === 'here' || a.state === 'route')).map(g => {
    const half = g.name.length * 7 + (g.state === 'here' ? 42 : 18), hits = (y: number) => taken.some(t => Math.abs(t.x - g.p.x) < t.half + half && Math.abs(t.y - y) < 28)
    const up = hits(g.p.y + 22) && !hits(g.p.y - 22)
    taken.push({ x: g.p.x, y: g.p.y + (up ? -22 : 22), half })
    return { ...g, up }
  })
  return (
    <div ref={box} className="globe" tabIndex={0} role="group" aria-label="지구본. 화살표 키로 돌리고 더하기와 빼기 키로 확대합니다."
      onPointerDown={e => { if (e.button || (e.target as Element).closest('button')) return; cancelAnimationFrame(flying.current); drag.current = { x: e.clientX, y: e.clientY, view, moved: false }; e.currentTarget.setPointerCapture(e.pointerId) }}
      onPointerMove={e => {
        const d = drag.current
        if (!d) return
        const [dx, dy] = [e.clientX - d.x, e.clientY - d.y], k = 180 / Math.PI / (RADIUS * d.view.zoom * short)
        d.moved ||= Math.hypot(dx, dy) > 4
        if (d.moved) setView({ ...d.view, lonDeg: wrapLon(d.view.lonDeg - dx * k / Math.max(0.3, Math.cos(d.view.latDeg * Math.PI / 180))), latDeg: Math.max(-90, Math.min(90, d.view.latDeg + dy * k)) })
      }}
      onPointerUp={e => { const d = drag.current; drag.current = null; if (d && !d.moved && onPick) { const at = under(e); if (at) onPick(at) } }}
      onPointerCancel={() => { drag.current = null }}
      onKeyDown={e => {
        if (e.target !== e.currentTarget) return
        cancelAnimationFrame(flying.current)
        const step = 12 / view.zoom, move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key]
        if (move) setView({ ...view, lonDeg: wrapLon(view.lonDeg + move[0]), latDeg: Math.max(-90, Math.min(90, view.latDeg + move[1])) })
        else if (e.key === '+' || e.key === '=') setView(zoomed(view, 1.4))
        else if (e.key === '-') setView(zoomed(view, 1 / 1.4))
        else if ((e.key === 'Enter' || e.key === ' ') && onPick) onPick([view.lonDeg, view.latDeg])
        else return
        e.preventDefault()
      }}>
      <svg aria-hidden="true">
        {path.length > 0 && <path d={path.map((p, i) => `${i && p.visible && path[i - 1].visible ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('')} />}
        {cross?.visible && <path className="cross" d={`M${cross.x - 14} ${cross.y}h28M${cross.x} ${cross.y - 14}v28`} />}
      </svg>
      {pins.map(g => (
        <button key={g.key} className={g.up ? 'pin up' : 'pin'} data-state={g.state} style={{ left: g.p.x, top: g.p.y }}
          onClick={() => view.zoom < 2.5 ? go({ ...fit(g.airports.map(a => a.at)), zoom: 5 }) : onAirport?.(g.airports[0].id)}
          title={g.state === 'pending' ? '아직 검수하지 않은 공항' : undefined}>
          {g.name}{view.zoom < 2.5 && <b> {g.airports.length}</b>}{g.state === 'here' && <small>현재 위치</small>}
        </button>))}
      <div className="globe-tools">
        <button aria-label="확대" onClick={() => go(zoomed(view, 1.8))}>+</button>
        <button aria-label="축소" onClick={() => go(zoomed(view, 1 / 1.8))}>−</button>
        <button onClick={() => go({ ...view, zoom: 1 })}>지구 전체</button>
      </div>
    </div>
  )
}
const zoomed = (v: GlobeView, by: number): GlobeView => ({ ...v, zoom: Math.max(ZOOM.min, Math.min(ZOOM.max, v.zoom * by)) })
