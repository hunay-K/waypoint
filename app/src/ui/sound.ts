// 소리는 모두 브라우저에서 합성한다. 녹음한 자료나 외부 음원을 쓰지 않는다.

/** 엔진의 높이와 크기, 바람의 크기. 비행 상태를 읽기만 한다. */
export function levels({ thrust01, airspeedMps }: { thrust01: number; airspeedMps: number }, maxMassKg: number) {
  return { hz: (44 + 46 * thrust01) * (5600 / maxMassKg) ** 0.25, engine: 0.25 + 0.6 * thrust01, wind: Math.min(1, (airspeedMps / 150) ** 2) }
}

const SMOOTH_SEC = 0.08

/** 소리를 낼 수 없는 환경이면 null이다. 소리는 보조 수단이라 없어도 비행과 안내는 같다. */
export function createSound() {
  let ctx: AudioContext
  try { ctx = new AudioContext() } catch { return null }
  const gain = (value: number, to: AudioNode) => { const g = ctx.createGain(); g.gain.value = value; g.connect(to); return g }
  const filter = (type: BiquadFilterType, hz: number, to: AudioNode) => { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = hz; f.connect(to); return f }
  const tone = (type: OscillatorType, hz: number, to: AudioNode) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = hz; o.connect(to); return o }
  const master = gain(0, ctx.destination)

  // 엔진: 조금 어긋난 톱니파 둘과 그 위의 바람 소리
  const engine = gain(0, master), body = filter('lowpass', 420, engine)
  const [left, right] = [tone('sawtooth', 50, body), tone('sawtooth', 50, body)]
  const noise = ctx.createBufferSource(), wave = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), data = wave.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  noise.buffer = wave
  noise.loop = true
  const wind = gain(0, master)
  noise.connect(filter('bandpass', 700, wind))
  const alarm = gain(0, master), beep = tone('square', 880, alarm)
  for (const source of [left, right, noise, beep]) source.start()

  const set = (p: AudioParam, value: number) => p.setTargetAtTime(value, ctx.currentTime, SMOOTH_SEC)
  /** 짧게 울리고 사라지는 소리 */
  function pulse(type: OscillatorType, hz: number, level: number, sec: number) {
    const g = gain(level, master), o = tone(type, hz, g)
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + sec)
    o.onended = () => g.disconnect()
    o.start()
    o.stop(ctx.currentTime + sec)
  }
  return {
    update({ hz, engine: loud, wind: air }: ReturnType<typeof levels>, warn: boolean, volume: number) {
      set(master.gain, volume)
      set(left.frequency, hz); set(right.frequency, hz * 1.013)
      set(engine.gain, loud * 0.3); set(wind.gain, air * 0.5)
      alarm.gain.value = warn && ctx.currentTime % 0.8 < 0.3 ? 0.12 : 0
    },
    click: () => pulse('triangle', 1500, 0.3, 0.04),
    /** 접지. strength01은 세기다. */
    thump: (strength01: number) => pulse('sine', 62, 0.3 + 0.7 * strength01, 0.25),
    play: () => { void ctx.resume().catch(() => {}) },
    hush: () => { void ctx.suspend().catch(() => {}) },
    dispose: () => { void ctx.close().catch(() => {}) },
  }
}
export type Sound = NonNullable<ReturnType<typeof createSound>>
