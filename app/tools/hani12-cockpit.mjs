// 하늬 12의 조종석. 가죽을 두른 차양과 무광 계기판을 쓰는 작은 쌍발기의 분위기로 지어냈다. 만드는 순서는 cockpit.mjs에 있다.
import { mix, rgb, unit } from './glb.mjs'
import { grains, lathe, pipe, steps } from './craft.mjs'
import { between, buildCockpit, cabin, rolledHood, STEEL } from './cockpit.mjs'

const y = v => 0.05 + v
const pane = s => [[[4.52, y(s * 1.13), -0.474], [4.75, y(s * 0.036), -0.474], [4.13, y(s * 0.036), -1.33], [4, y(s * 1.02), -1.29]], unit([-0.8, -s * 0.12, 0.58])]
const room = cabin({ windows: [pane(-1), pane(1)], sides: [[[[4.36, 1.165, -0.47], [3.05, 1.175, -0.47], [3.05, 1.07, -1.27], [3.9, 1.05, -1.27]], unit([0, -1, 0.13])]] })

/** 손가락 자리에 골이 진 손잡이와 주름 덮개 */
function stick({ INK, AMBER }) {
  const grip = steps(26, t => [mix(-0.006, -0.03, t ** 1.2), 0, mix(-0.062, -0.158, t)])
  return [
    ...pipe('metal', [[0, 0, 0.03], [-0.002, 0, -0.03], [-0.007, 0, -0.07]], 0.0085, { seg: 14, color: STEEL }),
    ...pipe('part', grip, t => 0.0152 + 0.0042 * Math.sin(t * Math.PI) ** 2 + 0.0035 * t ** 3 - (t > 0.18 && t < 0.72 ? 0.0011 * (0.5 + 0.5 * Math.cos((t - 0.18) / 0.54 * Math.PI * 8)) : 0), { seg: 22, color: INK, squash: 0.92 }),
    ...lathe('part', [-0.03, 0, -0.157], unit([-0.25, 0, -1]), [[0, 0.0185], [0.0035, 0.0175], [0.006, 0.0125], [0.0066, 0.001]], { seg: 24, color: INK }),
    ...lathe('gloss', [-0.046, 0, -0.147], unit([-1, 0, -0.18]), [[0, 0.0068], [0.0055, 0.0064], [0.0066, 0.005], [0.0069, 0.001]], { seg: 20, color: AMBER }), ...lathe('metal', [-0.044, 0, -0.1468], unit([-1, 0, -0.18]), [[0, 0.0088], [0.0028, 0.0086], [0.0032, 0.0066]], { seg: 20, color: STEEL, caps: false }),
    ...lathe('part', [0, 0, 0.05], [0, 0, -1], steps(24, t => [t * 0.075, mix(0.05, 0.011, t ** 0.8) * (1 + 0.09 * Math.cos(t * Math.PI * 12))]), { seg: 28, color: rgb('#24292c') }),
  ]
}

const HANI12 = {
  id: 'hani12', name: 'HANI 12', plaque: 0.934, wallM: 1.18, screws: [0.012, 0.148, 0.29, 0.71, 0.878, 0.99], dark: [[1.115, 1.37], [1.4, 1.655]],
  tone: { hide: rgb('#80573f'), ink: rgb('#1b2125'), plate: rgb('#59656b'), pale: rgb('#b3b2a8'), kick: rgb('#5a6064'), cloth: rgb('#5d6f7c'), carpet: rgb('#454c52'), accent: '#f08a45' },
  art: { base: '#59656b', seam: '#22292d', glint: '#8b979c', glint2: '#87939a', groove: '#262d31', mark: '#e6eaea', tick: '#cfd6d8', hot: '#f3a066' },
  grain: grains, hood: rolledHood({ stitch: '#d9b48c' }), dividers: between([['TRIM', 'POWER'], ['FLAP', 'BRAKE'], ['BRAKE', 'GEAR'], ['GEAR', 'LIGHT']]),
  room: kit => room({ ...kit, halfWidthM: 1.17 }), stick,
}
export const hani12Cockpit = (toGl, note, layout) => buildCockpit(toGl, note, layout, HANI12)
