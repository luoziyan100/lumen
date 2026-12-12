/**
 * [INPUT]: line.ts 的版画笔刷和材质、cycle.ts 的演奏周期、pitch.ts 的录音提示。
 * [OUTPUT]: pianoSvg、PIANO_CSS、PIANO_SCORE、PIANO_KEYS。
 * [POS]: 解读空态。琴框、琴盖与弦桥共享俯视轮廓，三条琴腿落在同一地面。
 *        键面下沉、弦组振动与琴声共用音序。点击升降琴盖，生成解读时谱面随旋律写入。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 * [PROTOCOL]: Update this header on change, then check AGENTS.md
 */
import { buzzFrames, circle, curve, dbl, inset, line, note, path, plate, r, rect, riseFrames, screw, shadow, shadowDef, ticks, type Pt } from './line.ts'
import { cycle, restFrames } from './cycle.ts'
import type { Cue, Score } from './pitch.ts'

const W = 215
const at = (u: number, v: number): Pt => [u, v]

/* ============================================================
   Case · the contour in plan (u along the length, v across; keyboard at u = 0)
   ============================================================ */
const shell = (start: number) => curve(at(start, 0), [
  ['L', at(370, 0)],
  ['C', at(400, 0), at(420, 16), at(420, 44)],
  ['C', at(420, 70), at(405, 86), at(380, 98)],
  ['C', at(320, 126), at(270, 140), at(230, 170)],
  ['C', at(200, 192), at(180, 215), at(140, 215)],
  ['L', at(start, 215)],
], true)
const CASE = shell(50)

/** The rim's u at a depth v on the tail and bent side (the far end of the strings) */
function rimU(v: number) {
  let best = 0
  for (const p of CASE.points) if (Math.abs(p[1] - v) < 1.2 && p[0] > best) best = p[0]
  return best
}

/* ============================================================
   Keys · 52 white from A0 (left) to C8; a black key after A, C, D, F, G
   ============================================================ */
const KEY_V0 = 8, KEY_V1 = 207, WHITE = 52, KW = (KEY_V1 - KEY_V0) / WHITE
const BLACK_AFTER = new Set(['A', 'C', 'D', 'F', 'G'])
export const PIANO_KEYS = (() => {
  const black: number[] = []
  for (let i = 0; i < WHITE - 1; i++) if (BLACK_AFTER.has('ABCDEFG'[i % 7]!)) black.push(i)
  return { white: WHITE, black: black.length, blackAfter: black }
})()

/** The phrase: white-key indices (A0 = 0, C4 = 23) */
const MELODY = [23, 25, 27, 28, 30, 28, 27, 32]
const LOOP = 4.8, STEP = LOOP / (MELODY.length + 2)
const keyV = (k: number) => KEY_V0 + (k + .5) * KW
const TREBLE_V0 = 92, GROUP = 2.05, GROUPS = Math.floor((204 - TREBLE_V0) / GROUP) + 1
const groupOf = (k: number) => Math.max(0, Math.min(GROUPS - 1, Math.round((keyV(k) - TREBLE_V0) / GROUP)))

function keyboard() {
  let out = rect(...at(0, -5), 50, W + 10, 'w2 mu-wood') + rect(...at(0, -5), 50, KEY_V0 + 5 - 1, 'w1 mu-amber') + rect(...at(0, KEY_V1 + 1), 50, W + 5 - KEY_V1 - 1, 'w1 mu-amber')
  out += dbl(`M${at(44, KEY_V0)}L${at(44, KEY_V1)}`.replace(/,/g, ' '), 1.6) + line(...at(48, KEY_V0), ...at(48, KEY_V1), 'w0')
  for (let i = 0; i < WHITE; i++) out += rect(...at(2, KEY_V0 + i * KW), 42, KW, `w1 pf pn-k pn-k${i}`)
  for (const i of PIANO_KEYS.blackAfter) {
    const v = KEY_V0 + (i + 1) * KW - KW * .31
    out += rect(15, v, 29, KW * .62, 'mu-ebony w0 pn-bk', .35)
  }
  out += dbl(`M${at(2, KEY_V0)}L${at(2, KEY_V1)}`.replace(/,/g, ' '), 1.4)
  return out
}

/* ============================================================
   Inside · pins, dampers, strings, bridges, frame
   ============================================================ */
function pins() {
  let out = ''
  for (let row = 0; row < 64; row++) for (let col = 0; col < 3; col++) {
    const v = 12 + row * 3 + (col % 2) * 1.5, u = 54 + col * 4.6
    out += circle(...at(u, v), .62, 'w0 pf')
  }
  return out
}

function dampers() {
  let out = ''
  for (let g = 0; g < GROUPS; g += 1) out += rect(...at(76, TREBLE_V0 + g * GROUP - .7), 5, 1.4, 'w0 pf')
  return out + line(...at(75, TREBLE_V0 - 2), ...at(75, 206), 'w1') + line(...at(82, TREBLE_V0 - 2), ...at(82, 206), 'w0')
}

/* Bass strings: one parallel band from the tuning pins near the straight side, crossing over the tenor strings at BASS_ANGLE;
   each runs until it is HITCH from the case edge (its hitch pin), and stands on a separate bass bridge BASS_BRIDGE before that */
const BASS = 22, BASS_ANGLE = 11 * Math.PI / 180, HITCH = 9, BASS_BRIDGE = 34
const rimGap = (p: Pt) => { let m = Infinity; for (const q of CASE.points) m = Math.min(m, Math.hypot(q[0] - p[0], q[1] - p[1])); return m }
const BASS_RUNS = Array.from({ length: BASS }, (_, i) => {
  const a = at(86, 14 + i * 2.4), d: Pt = [Math.cos(BASS_ANGLE), Math.sin(BASS_ANGLE)]
  let t = 60
  while (rimGap([a[0] + d[0] * t, a[1] + d[1] * t]) > HITCH) t += .5
  return { a, hitch: [a[0] + d[0] * t, a[1] + d[1] * t] as Pt, bridge: [a[0] + d[0] * (t - BASS_BRIDGE), a[1] + d[1] * (t - BASS_BRIDGE)] as Pt }
})

function strings() {
  let treble = '', bridge: Pt[] = [], hitch = ''
  for (let g = 0; g < GROUPS; g++) {
    const v = TREBLE_V0 + g * GROUP, end = rimU(v) - 24
    bridge.push(at(end, v))
    const group = line(...at(84, v), ...at(end + 2.5, v), 'w1 pn-string')
    treble += `<g class="pn-g pn-g${g}">${group}</g>`
    hitch += circle(...at(end + 11, v), .5, 'if ns')
  }
  const bridgeD = 'M' + bridge.map(p => `${r(p[0])} ${r(p[1])}`).join('L')
  let bass = '', bassHitch = ''
  for (const run of BASS_RUNS) {
    bass += line(run.a[0], run.a[1], run.hitch[0], run.hitch[1], 'w2 pn-string') + line(run.a[0], run.a[1], run.bridge[0], run.bridge[1], 'w0 pw')
    bassHitch += circle(run.hitch[0], run.hitch[1], .75, 'if ns') + circle(run.bridge[0] - .9, run.bridge[1] + .9, .3, 'if ns')
  }
  const bassBridge = 'M' + BASS_RUNS.map(run => `${r(run.bridge[0])} ${r(run.bridge[1])}`).join('L')
  let bridgePins = ''
  for (const p of bridge) bridgePins += circle(p[0] + 1.2, p[1] - .6, .32, 'if ns')
  return treble + dbl(bridgeD, 2.4) + bridgePins + hitch + bass + dbl(bassBridge, 3) + bassHitch
}

function frame() {
  let out = ''
  const struts: [number, number][] = [[30, 0], [86, 0], [140, 0], [192, 0]]
  for (const [v] of struts) {
    const end = v < 60 ? 392 : rimU(v + 6) - 20
    const d = `M${at(70, v).join(' ')}L${at(end, v < 60 ? v + 2 : v - 8).join(' ')}`
    out += dbl(d, 4.2, .4, 'pn-gilt') + path(d, 'w0 dot')
  }
  const rail = `M${at(68, 8).join(' ')}L${at(68, 207).join(' ')}`
  out += dbl(rail, 4, .35) + dbl(`M${at(72, 9).join(' ')}L${at(72, 206).join(' ')}`, 1.2)
  for (const s of CASE.every(34, 40, CASE.length - 120)) out += screw(s.p[0] - s.n[0] * 13.5, s.p[1] - s.n[1] * 13.5, 1.5, (s.s * 7) % 180)
  return out
}

function hinges() {
  let out = ''
  for (const u of [140, 240, 330]) out += rect(...at(u - 6, -2.2), 12, 4.4, 'w1 pf') + screw(...at(u - 3, 0), .9, 10) + screw(...at(u + 3, 0), .9, 70)
  return out
}

/* ============================================================
   音符 · 悬停在琴盖左侧上浮，解读生成时在上方写谱
   ============================================================ */
const STAFF = { x0: 124, x1: 516, top: 23, gap: 5.6 }
const SPAN = STAFF.x1 - STAFF.x0
const pitchY = (k: number) => STAFF.top + 4 * STAFF.gap - (k - 25) * STAFF.gap / 2

/** Offsets from the staff's left end at which the drawing head reveals something: the clef, each note, each bar line */
const SHOW = [0, ...MELODY.flatMap((_, i) => i % 4 === 3 ? [40 + i * 44, 62 + i * 44] : [40 + i * 44])]

function staff() {
  let lines = ''
  for (let i = 0; i < 5; i++) lines += path(`M${STAFF.x0} ${r(STAFF.top + i * STAFF.gap)}H${STAFF.x1}`, 'w0 pn-sl')
  const clef = path(`M${STAFF.x0 + 12} ${STAFF.top + 31}C${STAFF.x0 + 8} ${STAFF.top + 34} ${STAFF.x0 + 6} ${STAFF.top + 28} ${STAFF.x0 + 10} ${STAFF.top + 27}` +
    `C${STAFF.x0 + 14} ${STAFF.top + 26} ${STAFF.x0 + 14} ${STAFF.top + 32} ${STAFF.x0 + 11} ${STAFF.top + 33}L${STAFF.x0 + 9} ${STAFF.top - 6}` +
    `C${STAFF.x0 + 8} ${STAFF.top - 12} ${STAFF.x0 + 15} ${STAFF.top - 12} ${STAFF.x0 + 14} ${STAFF.top - 4}C${STAFF.x0 + 13} ${STAFF.top + 4} ${STAFF.x0 + 3} ${STAFF.top + 10} ${STAFF.x0 + 4} ${STAFF.top + 17}` +
    `C${STAFF.x0 + 5} ${STAFF.top + 24} ${STAFF.x0 + 16} ${STAFF.top + 24} ${STAFF.x0 + 16} ${STAFF.top + 17}C${STAFF.x0 + 16} ${STAFF.top + 12} ${STAFF.x0 + 9} ${STAFF.top + 11} ${STAFF.x0 + 8} ${STAFF.top + 16}`, 'w1 pn-at pn-at0')
  let notes = '', bars = ''
  MELODY.forEach((k, i) => {
    const x = STAFF.x0 + 40 + i * 44, y = pitchY(k)
    const ledger = y > STAFF.top + 4 * STAFF.gap + .1 ? line(x - 5.5, r(STAFF.top + 5 * STAFF.gap), x + 5.5, r(STAFF.top + 5 * STAFF.gap), 'w0') : ''
    notes += `<g class="pn-at pn-at${SHOW.indexOf(x - STAFF.x0)}">${ledger}${note(i % 3 === 2 ? 'h' : 'q', x, y, .82)}</g>`
    if (i % 4 === 3) bars += path(`M${x + 22} ${STAFF.top}V${r(STAFF.top + 4 * STAFF.gap)}`, `w0 pn-at pn-at${SHOW.indexOf(x + 22 - STAFF.x0)}`)
  })
  return `<g class="pn-staff">${lines}${clef}${bars}${notes}</g>`
}

function rising() {
  return MELODY.slice(0, 6).map((k, i) => {
    const kind = (['e', 'q', 'b', 'e', 'q', 'h'] as const)[i]!
    const x = 76 + ((groupOf(k) * 37) % 60), delay = i * STEP * 1.4
    return `<g class="pn-rise" style="animation-delay:${r(delay)}s">${note(kind, x, 161 + i % 3 * 18, .95)}</g>`
  }).join('')
}

/* ============================================================
   斜投影 · u 沿琴长，v 沿键盘，h 沿重力方向。
   ============================================================ */
const FLOOR = 109
const LENGTH: Pt = [.72, -.211], WIDTH: Pt = [1.1, .265], vertical: Pt = [0, 1]
const screen = (u: number, v: number, h = 0): Pt =>
  [r(119 + LENGTH[0] * u + WIDTH[0] * v), r(205 + LENGTH[1] * u + WIDTH[1] * v + h)]
const matrix = (u: Pt, v: Pt, origin: Pt) => `matrix(${[...u, ...v, ...origin].join(',')})`
const group = (transform: string, body: string) => `<g transform="${transform}">${body}</g>`
const place = (origin: Pt, body: string) => group(`translate(${origin.join(' ')})`, body)
const plan = (h: number, body: string) => group(matrix(LENGTH, WIDTH, screen(0, 0, h)), body)
const front = (u: number, h: number, body: string) => group(matrix(WIDTH, vertical, screen(u, 0, h)), body)
const LEGS: Pt[] = [[19, 7], [19, 207], [388, 72]]

/* ---- 有凹槽的锥形琴腿、铜箍与脚轮 ---- */
function leg([u, v]: Pt) {
  let part = path('M-8 30H8L4 94H-4Z', 'w2 mu-wood') + path('M3 32H8L4 94H1Z', 'w0 mu-amber')
  for (let i = -2; i <= 2; i++) part += line(i * 2.4, 48, i * 1.15, 86, 'w0 mu-grain')
  part += rect(-11, 29, 22, 9, 'w2 mu-wood', 1) + rect(-9, 38, 18, 4, 'w1 mu-brass', .5)
  part += rect(-7.5, 44, 15, 1.6, 'w1 mu-brass') + rect(-5, 89, 10, 8, 'w1 mu-brass', .8)
  part += line(-5, 92, 5, 92, 'w1') + rect(-2.5, 97, 5, 4, 'w1 mu-ebony')
  part += circle(0, FLOOR - 4.5, 4.5, 'w2 mu-brass') + circle(0, FLOOR - 4.5, 2, 'w1 pf')
  return place(screen(u, v), part)
}

function pedals() {
  let out = dbl('M-13 87L24 24M9 86L44 28', 2, .4)
  out += path('M-22 28H20L16 39H-18Z', 'w2 mu-wood')
  for (const x of [-15, 10]) out += path(`M${x - 3} 39h6l-2 45h-4Z`, 'w1 mu-amber')
  for (const x of [-9, -1, 7]) out += rect(x, 39, 1.65, 45, 'w1 mu-brass')
  out += rect(-23, 82, 42, 9, 'w2 mu-wood', 1.3) + line(-22, 85, 18, 85, 'w0')
  for (const x of [-11, -1, 9]) out += path(`M${x} 89h4l-12 8q-10 3-6-2Z`, 'w1 mu-brass')
  return place(screen(32, W / 2), out)
}

/* ---- 从弧边最右的切点开始，沿可见侧面排木纹。---- */
const side = CASE.points.slice(0, -1).map(([u, v]) => screen(u, v))
const RIM = side.slice(side.reduce((start, point, i) => point[0] > side[start]![0] ? i : start, 0))
const rimLine = (height: number) => RIM.map(([x, y]) => `${x} ${r(y + height)}`).join('L')

function sideWall() {
  const lower = [...RIM].reverse().map(([x, y]) => `${x} ${r(y + 32)}`).join('L')
  let out = path(`M${rimLine(0)}L${lower}Z`, 'w2 mu-amber')
  for (const y of [3, 5, 26, 29]) out += path(`M${rimLine(y)}`, 'w1')
  for (let i = 0; i < 6; i++) {
    const grain = RIM.map(([x, y], j) => `${x} ${r(y + 8 + i * 3 + Math.sin(j / 9 + i) * .95)}`).join('L')
    out += path(`M${grain}`, 'w0 mu-grain')
  }
  return out
}

/* ---- 键床、立起的键盖与正面嵌牌 ---- */
function nameboard() {
  let face = rect(0, -7, W, 19, 'w2 mu-wood') + rect(0, -8, W, 2, 'w1 mu-amber')
  face += line(3, 9, W - 3, 9, 'w1') + line(3, -4, W - 3, -4, 'w0')
  for (const v of [6, W - 6]) face += screw(v, 2, 1.5)
  for (const v of [45, 136]) face += line(v, 2, v + 34, 2, 'w1 pn-gilt')
  face += `<text x="107.5" y="5" class="pn-word" text-anchor="middle" font-size="8" letter-spacing="2">LUMEN</text>`
  return front(47, -2.5, face)
}

function apron() {
  let face = rect(-5, 0, W + 10, 20, 'w2 mu-wood', 1)
  for (let i = 0; i < 4; i++) face += path(`M0 ${5 + i * 3}q18 -1 48 0t54 0t58 0t55 0`, 'w0 mu-grain')
  face += line(-4, 2, W + 4, 2, 'w0') + rect(-5, 17, W + 10, 3, 'w1 mu-amber')
  face += `<g class="mu-plate">${plate(W / 2, 9.5, 'PIANO · I', 4.7)}</g>`
  for (const v of [1, W - 1]) face += screw(v, 9, 1.35)
  const cheek = rect(0, 0, 51, 20, 'w1 mu-amber') + rect(0, 17, 51, 3, 'w1 mu-brass')
  return group(matrix(LENGTH, vertical, screen(0, W + 5, 12)), cheek) + front(0, 12, face)
}

function keys() {
  let edge = rect(8, 0, KEY_V1 - 8, 4, 'w1 pf')
  for (let i = 1; i < WHITE; i++) edge += line(8 + i * KW, 0, 8 + i * KW, 4)
  const cheek = rect(0, 0, 49, 12, 'w2 mu-wood') + line(0, 3, 49, 3, 'w1')
  return apron() + front(2, 9, edge) + group(matrix(LENGTH, vertical, screen(0, W + 5)), cheek) +
    plan(9, keyboard()) + nameboard()
}

/* ---- 同一条铰链驱动琴盖与撑杆，点击从半撑升至全撑。---- */
const LID = shell(72).d
function lid() {
  let face = path(LID, 'w3 mu-amber') + inset(LID, 'pn-panel', [5, 11, 14], .65)
  let grain = ''
  for (let i = 0; i < 23; i++) {
    const bend = r(Math.sin(i / 3) * 4)
    grain += path(`M83 ${18 + 8 * i}q55 ${bend} 119 0t111 0t107 0`, 'w0 mu-grain')
  }
  face += `<g clip-path="url(#pn-panel)">${grain}</g>`
  face += rect(76, 1, 6, W - 4, 'w1 mu-brass') + line(79, 3, 79, W - 5, 'w0')
  for (let v = 12; v < W; v += 32) face += screw(79, v, 1.4, 65)
  return `<g class="pn-lid">${place([0, -4], path(LID, 'w3 pn-rim'))}${face}</g>`
}

const FOOT = screen(134, 201)
function pose(x: number, y: number) {
  const [dx, dy] = screen(165, 0)
  const vx = dx + x * 171 - FOOT[0], vy = dy + y * 171 - FOOT[1]
  return `--pn-cover: ${matrix(LENGTH, [x, y], screen(0, 0))}; --pn-stick: rotate(${r(Math.atan2(-vx, vy) * 180 / Math.PI)}deg) scaleY(${r(Math.hypot(vx, vy) / 100)});`
}

function prop() {
  const bar = rect(-2.3, 0, 4.6, 100, 'w2 mu-amber', .6) + line(.6, 0, .6, 100, 'w0')
  return place(FOOT, `<g class="pn-prop">${bar}${circle(0, 100, 3, 'w1 mu-brass')}</g>${screw(0, 0, 3)}`)
}

function soundboard() {
  const rim = path(CASE.d, 'w3 mu-wood') + inset(CASE.d, 'pn-case', [2, 5, 9, 11])
  const liner = ticks(CASE.every(2.4), -4.6, 'w0', -3.2, -1.6)
  return plan(0, rim + `<g clip-path="url(#pn-case)">${liner}${pins()}${dampers()}${strings()}${frame()}</g>` + hinges())
}

export function pianoSvg() {
  const defs = `<defs><clipPath id="pn-case"><path d="${CASE.d}"/></clipPath><clipPath id="pn-panel"><path d="${LID}"/></clipPath>${shadowDef('pn-sh')}</defs>`
  const ground = shadow('pn-sh', 319, 332, 211, 39) + LEGS.map(([u, v]) => shadow('pn-sh', ...screen(u, v, FLOOR), 28, 5)).join('')
  const body = LEGS.map(leg).join('') + pedals() + sideWall() + lid() + soundboard() + prop() + keys()
  return `<svg class="mu mu-piano" viewBox="0 0 640 400" role="img" aria-hidden="true">
    ${defs}<g class="pn-grand">${ground}<g class="mu-hit">${body}</g></g>${rising()}${staff()}
  </svg>`
}

/* ============================================================
   Motion
   ============================================================ */
/** Each revealed part shows once the drawing head (linear over 92% of the loop) passes its offset, and clears with the staff */
/* ============================================================
   The phrase's cycle · hover and is-typing play MELODY once (its notes rise until 5.6 s), then rest as long with every key up; one cycle for both, so typing never restarts it
   ============================================================ */
const PASS = cycle(5.6)
const PHRASE_VEL = [.48, .52, .58, .54, .62, .52, .48, .44]
const PHRASE: Cue[] = MELODY.map((k, i) => ({ at: r(i * STEP), dur: 1.45, part: `k${k}`, sound: { kind: 'piano', white: k }, level: PHRASE_VEL[i]! }))
const PHRASE_LOOP = { cycle: PASS, clock: { animation: 'pn-press', target: `pn-k${MELODY[0]}`, delay: 0 }, cues: PHRASE }
const showFrames = SHOW.map((dx, i) => {
  const p = r(dx / SPAN * 92)
  return restFrames(`@keyframes pn-show${i} { 0%, ${p}% { opacity: 0; } ${r(p + 1.5)}% { opacity: 1; } 92% { opacity: 1; } 97%, 100% { opacity: 0; } }`, LOOP, PASS) + `.iso-host.is-typing .mu-piano .pn-at${i} { animation: pn-show${i} ${PASS.total}s linear infinite; }`
}).join('\n')

/* A key (and its string group) that the phrase strikes twice gets its own keyframes with a press at each strike, so every note of MELODY shows on the keyboard */
const strikes = (part: (k: number) => number) => {
  const times = new Map<number, number[]>()
  MELODY.forEach((k, i) => times.set(part(k), [...times.get(part(k)) ?? [], PHRASE[i]!.at]))
  return [...times]
}
const KEYS = strikes(k => k), STRUCK_GROUPS = strikes(groupOf)
const PRESS = '@keyframes pn-press { 0%, 18%, 100% { fill: var(--pn-ivory); transform: none; } 3%, 13% { fill: var(--mu-gold); transform: translate(-3px, 1.8px); } }'
const named = (base: string, id: number, times: number[]) => times.length > 1 ? `${base}-${id}` : base
const repeated = (base: string, frames: string, list: [number, number[]][]) => list.filter(([, t]) => t.length > 1).map(([id, t]) => restFrames(frames.replace(`@keyframes ${base} `, `@keyframes ${base}-${id} `), LOOP, PASS, t.map(x => r(x - t[0]!)))).join('')
const pressRule = (state: string) => KEYS.map(([k, t]) => `${state} .mu-piano .pn-k${k} { animation: ${named('pn-press', k, t)} ${PASS.total}s ${t[0]}s infinite; }`).join('\n')
const buzzRule = (state: string) => STRUCK_GROUPS.map(([g, t]) => `${state} .mu-piano .pn-g${g} { animation: ${named('pn-buzz', g, t)} ${PASS.total}s ${t[0]}s infinite; }`).join('\n')

/* ============================================================
   Click score · the lid knocks as it lifts (the phrase, if the keys are playing, plays on); closing, the lid lands with a dull thud
   ============================================================ */
export const PIANO_SCORE: Score = {
  open: [{ at: 0, dur: .4, part: 'lid', sound: { kind: 'noise', noise: 'lid-open' }, level: .6 }],
  close: [{ at: .3, dur: .4, part: 'lid', sound: { kind: 'noise', noise: 'lid-close' }, level: 1 }],
  hoverIn: [],
  loops: [{ when: { typing: true }, ...PHRASE_LOOP }, { when: { hover: true }, ...PHRASE_LOOP }],
  limit: 1.8,
}

export const PIANO_CSS = `
${restFrames(PRESS, LOOP, PASS)}${repeated('pn-press', PRESS, KEYS)}
${restFrames(buzzFrames('pn-buzz', 'Y', 18, .8), LOOP, PASS)}${repeated('pn-buzz', buzzFrames('pn-buzz', 'Y', 18, .8), STRUCK_GROUPS)}
${restFrames(riseFrames('pn-up', 26, -88, 46), LOOP, PASS)}
${restFrames(`@keyframes pn-draw { 0% { stroke-dashoffset: ${SPAN}; opacity: 1; } 92% { stroke-dashoffset: 0; opacity: 1; } 97%, 100% { stroke-dashoffset: 0; opacity: 0; } }`, LOOP, PASS)}
.mu-piano .pn-g { transform-box: fill-box; }
.mu-piano .pn-rise, .mu-piano .pn-at { opacity: 0; }
.mu-piano .pn-sl { stroke-dasharray: ${SPAN}; stroke-dashoffset: ${SPAN}; }
${pressRule('.iso-host[data-hover]')}
${pressRule('.iso-host.is-typing')}
${buzzRule('.iso-host[data-hover]')}
${buzzRule('.iso-host.is-typing')}
.iso-host[data-hover]:not(.is-typing) .mu-piano .pn-rise { animation: pn-up ${PASS.total}s cubic-bezier(.3,.6,.4,1) infinite; }
.iso-host.is-typing .mu-piano .pn-sl { animation: pn-draw ${PASS.total}s linear infinite; }
${showFrames}
.mu-piano {
  --pn-ivory: light-dark(var(--pap), color-mix(in srgb, var(--ink) 72%, var(--pap)));
  ${pose(.79, -.614)}
}
.iso-host[data-open] .mu-piano { ${pose(.715, -.72)} }
.mu-piano .pn-string { stroke: color-mix(in srgb, var(--mu-gold) 70%, var(--ink)); stroke-opacity: .85; }
.mu-piano .pn-gilt { stroke: var(--mu-brass); }
.mu-piano .pn-word { font-family: Georgia, serif; }
.mu-piano .pn-rim { fill: var(--mu-brass); stroke: var(--ink); }
.mu-piano .pn-k { fill: var(--pn-ivory); stroke-opacity: .72; }
.mu-piano .pn-bk { fill: light-dark(var(--ink), var(--pap)); stroke: var(--mu-ebony); }
.mu-piano .pn-lid { transform: var(--pn-cover); }
.mu-piano .pn-prop { transform: var(--pn-stick); }
.mu-piano .pn-lid, .mu-piano .pn-prop { transform-origin: 0 0; transition: transform 720ms cubic-bezier(.32,.72,0,1); }
.mu-piano .pn-grand { transform-origin: 320px 375px; transition: transform 360ms ease; }
.iso-host.is-typing .mu-piano .pn-grand { transform: scale(.87); }
`
