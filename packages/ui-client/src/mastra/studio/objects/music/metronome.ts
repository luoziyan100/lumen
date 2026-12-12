/**
 * [INPUT]: 依赖 line.ts 的版画笔刷与特写窗、cycle.ts 的乐句时序、pitch.ts 的音符契约。
 * [OUTPUT]: metronomeSvg、METRONOME_CSS、METRONOME_SCORE。
 * [POS]: 全部页的木壳节拍器。两档刻度决定摆速，悬停时放大与摆杆同轴的擒纵机构。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 * [PROTOCOL]: Update this header on change, then check AGENTS.md
 */
import { circle, curve, dbl, detail, ellipse, hatch, knurl, line, note, path, plate, r, rect, screw, shadow, shadowDef, ticks } from './line.ts'
import { cycle, restFrames, type Cycle } from './cycle.ts'
import { ms, type Cue, type Score } from './pitch.ts'

const P = 'mt-'
const CX = 307, BASE = 352, TOP = 58, PIVOT = 300, ROD = 232
const MARKS = [40, 42, 44, 46, 48, 50, 52, 54, 56, 58, 60, 63, 66, 69, 72, 76, 80, 84, 88, 92, 96, 100, 104, 108, 112, 116, 120, 126, 132, 138, 144, 152, 160, 168, 176, 184, 192, 200, 208]
const SCALE = { top: 92, bottom: 262 }
const markY = (bpm: number) => SCALE.top + MARKS.indexOf(bpm) / (MARKS.length - 1) * (SCALE.bottom - SCALE.top)
const SLOW = 72, FAST = 120, SWING = 21
const halfW = (y: number) => 18 + (y - TOP) / (BASE - 14 - TOP) * 62

/* ============================================================
   胡桃木壳 · 侧板向右后方收，底座和侧板共用一个投影。
   ============================================================ */
const SILL = BASE - 14, RIGHT = CX + halfW(SILL), LEFT = CX - halfW(SILL)
const DEPTH = 28, RISE = 14

function crown() {
  const x = CX - 18, y = TOP, tip = y - 20
  let out = path(`M${x} ${y}l${DEPTH} -${RISE}h36l-${DEPTH} ${RISE}Z`, 'w1 mu-brass')
  out += path(`M${x} ${y}L${CX + 8} ${tip}L${x + 36} ${y}Z`, 'w2 mu-wood')
  out += path(`M${CX + 8} ${tip}L${x + 36 + DEPTH} ${y - RISE}L${x + 36} ${y}Z`, 'w1 mu-amber')
  return out + circle(CX + 8, tip, 2.5, 'w1 mu-brass') + rect(x - 1, y, 38, 4, 'w1 mu-brass', .6)
}

function windingKey() {
  const x = RIGHT + 12, y = SILL - 55
  const axle = ellipse(x, y, 4, 8, 'w1 mu-brass') + rect(x, y - 2, 22, 4, 'w1 mu-brass', 1)
  const bow = path('M0 -2C-6 -21 19 -19 15 -6Q14 0 15 6C19 19 -6 21 0 2Z', 'w2 mu-brass')
  const holes = ellipse(7, -8, 4.8, 4, 'w1 pf') + ellipse(7, 8, 4.8, 4, 'w1 pf')
  return axle + `<g transform="translate(${x + 21} ${y}) rotate(-12)">${bow}${holes}</g>`
}

function sidePanel() {
  const side = `M${CX + 18} ${TOP}l${DEPTH} -${RISE}L${RIGHT + DEPTH} ${SILL - RISE}L${RIGHT} ${SILL}Z`
  let out = `<clipPath id="${P}side"><path d="${side}"/></clipPath>` + path(side, 'w2 mu-amber')
  out += hatch(`${P}side`, [CX, TOP - RISE, 120, SILL - TOP + RISE], 78, 2.4, 'w0 mu-grain')
  for (const dx of [4, DEPTH - 4]) out += line(CX + 18 + dx, TOP - dx / 2, RIGHT + dx, SILL - dx / 2, 'w1')
  for (const y of [TOP + 4, SILL - 8]) out += line(CX + halfW(y), y, CX + halfW(y) + DEPTH, y - RISE, 'w1')
  return out + windingKey()
}

function caseFront() {
  const edge = curve([LEFT, SILL], [['L', [CX - 18, TOP]], ['L', [CX + 18, TOP]], ['L', [RIGHT, SILL]]])
  const face = edge.d + 'Z'
  let grain = ''
  for (let x = LEFT; x < RIGHT; x += 3.6) {
    const wave = r(Math.cos(x) * 2.8)
    grain += path(`M${r(x)} ${TOP}q${wave} 32 0 68t0 84t0 60t0 68`, 'w0 mu-grain')
  }
  const bevel = ticks(edge.every(2.2), -2.6, 'w0 mu-grain', -1.6, -.8)
  const win = `M${CX - 15} ${TOP + 16}h30L${RIGHT - 19} ${SILL - 8}H${LEFT + 19}Z`
  return `<clipPath id="${P}face"><path d="${face}"/></clipPath>` + path(face, 'w2 mu-wood') +
    `<g clip-path="url(#${P}face)">${grain}${bevel}</g>` +
    dbl(win, 6, .5, 'mt-lip') + path(win, 'w1 pf') + crown()
}

function plinth() {
  const x = LEFT - 8, y = SILL, w = RIGHT - LEFT + 16
  const edge = x + w
  let out = path(`M${RIGHT} ${y}l${DEPTH} -${RISE}h8l-${DEPTH} ${RISE}Z`, 'w1 mu-wood')
  out += path(`M${edge} ${y}l${DEPTH} -${RISE}v26l-${DEPTH} ${RISE}Z`, 'w2 mu-amber')
  for (const dy of [4, 21]) out += line(edge, y + dy, edge + DEPTH, y + dy - RISE, 'w1')
  out += rect(x, y, w, 26, 'w2 mu-wood', 1) + rect(x, y, w, 4, 'w1 mu-brass', .5) + rect(x, y + 21, w, 5, 'w1 mu-amber', .5)
  for (const foot of [x + 15, edge - 15]) {
    out += path(`M${foot - 10} ${y + 26}h20l-3 6h-14Z`, 'w1 mu-brass')
    out += line(foot - 8, y + 30, foot + 8, y + 30) + screw(foot, y + 12, 2, 40)
  }
  return out + `<g class="mu-plate">${plate(CX, y + 12.5, 'METRONOMO · VIII', 5.9)}</g>`
}

function scale() {
  let out = rect(CX - 10, SCALE.top - 8, 20, SCALE.bottom - SCALE.top + 16, 'w1 mu-wood', 1)
  out += rect(CX - 8, SCALE.top - 6, 16, SCALE.bottom - SCALE.top + 12, 'w0', 1)
  MARKS.forEach((bpm, i) => {
    const y = markY(bpm), left = i % 2 === 0, active = bpm === SLOW || bpm === FAST
    out += line(left ? CX - 8 : CX + 2, y, left ? CX - 2 : CX + 8, y, active ? 'w2' : 'w1')
    const label = active ? 'font-size="6.2" font-weight="bold"' : 'font-size="4.8"'
    const offset = Math.min(19, 11 + (y - SCALE.top) * .16)
    out += `<text x="${r(CX + (left ? -offset : offset))}" y="${r(y + 1.7)}" ${label} text-anchor="${left ? 'end' : 'start'}">${bpm}</text>`
  })
  return out
}

function weight() {
  const y = markY(SLOW)
  let part = path('M-11 -10H11L14 10H-14Z', 'w2 mu-brass') + path('M8 -10H11L14 10H10Z', 'w1 mu-amber')
  part += path('M-10 -8H7M-12 8H9', 'w1 pw') + path('M-13 6H13M-10 -6H10', 'w0')
  for (const dx of [-8, -6, 6, 8]) part += line(dx, -5, dx, 5, 'w0')
  part += circle(0, 0, 4.4, 'w1 mu-wood') + screw(0, 0, 2.8, 40) + screw(14, 0, 2, 50)
  return `<g transform="translate(${CX} ${r(y)})"><g class="${P}weight">${part}</g></g>`
}

function rod() {
  const tip = PIVOT - ROD
  let out = rect(CX - 1.6, tip, 3.2, ROD + 22, 'w1 mu-brass') + line(CX - .7, tip, CX - .7, PIVOT + 20, 'w1 pw')
  out += circle(CX, tip, 2.6, 'w1 mu-brass') + path(`M${CX - 6} ${PIVOT + 22}h12l-2 10h-8Z`, 'w1 mu-brass')
  out += circle(CX, PIVOT, 5, 'w1 mu-brass') + screw(CX, PIVOT, 2.5, 10)
  return `<g class="${P}rod" style="transform-box:view-box;transform-origin:${CX}px ${PIVOT}px">${out}${weight()}</g>`
}

/* 擒纵机构 · 同一组齿轮与锚叉按三倍尺寸绘制，两处共用摆杆的节拍。 */
const WIN = { x: 511, y: 193, r: 57 }
const MARK = { x: CX, y: PIVOT + 10, r: WIN.r / 3 }
const WHEEL = { x: WIN.x, y: WIN.y + 16, r: 34, teeth: 20 }, ANCHOR = { x: WIN.x, y: WIN.y - 30 }
function escapement() {
  let c = ''
  for (let y = WIN.y - WIN.r; y < WIN.y + WIN.r; y += 3.2) c += line(WIN.x - WIN.r, y, WIN.x + WIN.r, y + 1.2, 'w0 mu-grain')
  c += rect(WIN.x - 52, WIN.y + 46, 104, 6, 'w1 pf') + rect(WIN.x - 52, WIN.y - 52, 104, 5, 'w1 pf')
  for (const x of [WIN.x - 44, WIN.x + 44]) c += screw(x, WIN.y + 49, 2, 30) + screw(x, WIN.y - 49.5, 2, 80)
  let teeth = ''
  for (let i = 0; i < WHEEL.teeth; i++) {
    const a = i / WHEEL.teeth * Math.PI * 2, b = (i + .62) / WHEEL.teeth * Math.PI * 2, e = (i + 1) / WHEEL.teeth * Math.PI * 2, rr = WHEEL.r - 6
    teeth += `${i ? 'L' : 'M'}${r(WHEEL.x + Math.cos(a) * rr)} ${r(WHEEL.y + Math.sin(a) * rr)}L${r(WHEEL.x + Math.cos(b) * WHEEL.r)} ${r(WHEEL.y + Math.sin(b) * WHEEL.r)}L${r(WHEEL.x + Math.cos(e) * rr)} ${r(WHEEL.y + Math.sin(e) * rr)}`
  }
  let wheel = path(teeth + 'Z', 'w1 mu-brass') + circle(WHEEL.x, WHEEL.y, WHEEL.r - 9, 'w0 pf')
  for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2 + .3; wheel += dbl(`M${r(WHEEL.x + Math.cos(a) * 6)} ${r(WHEEL.y + Math.sin(a) * 6)}L${r(WHEEL.x + Math.cos(a) * (WHEEL.r - 9))} ${r(WHEEL.y + Math.sin(a) * (WHEEL.r - 9))}`, 3, .3) }
  wheel += circle(WHEEL.x, WHEEL.y, 6, 'w1 pf') + circle(WHEEL.x, WHEEL.y, 2.4, 'w1 pf') + circle(WHEEL.x, WHEEL.y, .8, 'if ns')
  c += `<g class="${P}wheel" style="transform-box:view-box;transform-origin:${WHEEL.x}px ${WHEEL.y}px">${wheel}</g>`
  const pallet = (side: number) => {
    const a = (-90 + side * 38) * Math.PI / 180, px = WHEEL.x + Math.cos(a) * (WHEEL.r + 6), py = WHEEL.y + Math.sin(a) * (WHEEL.r + 6)
    return { arm: `M${ANCHOR.x} ${ANCHOR.y}Q${r(ANCHOR.x + side * 30)} ${r(ANCHOR.y + 2)} ${r(px)} ${r(py)}` }
  }
  let anchor = ''
  for (const side of [-1, 1]) {
    const { arm } = pallet(side)
    const a = (-90 + side * 38) * Math.PI / 180, ux = Math.cos(a), uy = Math.sin(a), nx = -uy * 1.8, ny = ux * 1.8
    const at = (rad: number, w: number) => `${r(WHEEL.x + ux * rad + nx * w)} ${r(WHEEL.y + uy * rad + ny * w)}`
    anchor += dbl(arm, 4.4, .3) + path(`M${at(WHEEL.r - 3, -1)}L${at(WHEEL.r + 7, -1)}L${at(WHEEL.r + 7, 1)}L${at(WHEEL.r - 3, 1)}Z`, 'w1 pf') + path(`M${at(WHEEL.r - 1, 0)}L${at(WHEEL.r + 6, 0)}`, 'w0')
  }
  anchor += dbl(`M${ANCHOR.x} ${ANCHOR.y}L${ANCHOR.x} ${WIN.y - WIN.r}`, 3.6, .3) + circle(ANCHOR.x, ANCHOR.y, 5.4, 'w1 mu-brass') + circle(ANCHOR.x, ANCHOR.y, 2.2, 'w0') + screw(ANCHOR.x, ANCHOR.y - 12, 1.6, 0)
  c += `<g class="${P}anchor" style="transform-box:view-box;transform-origin:${ANCHOR.x}px ${ANCHOR.y}px">${anchor}</g>`
  return c
}

function porthole(gears: string) {
  const { x, y, r: radius } = MARK
  const aperture = circle(x, y, radius, 'w1 pf')
  const face = circle(x, y, radius + 3, 'w1 mu-brass') + aperture + knurl(x, y, radius, 48, 1.4)
  const inset = `<g transform="translate(${x} ${y}) scale(${1 / 3}) translate(-${WIN.x} -${WIN.y})">${gears}</g>`
  return `<clipPath id="${P}hole">${aperture}</clipPath>${face}<g clip-path="url(#${P}hole)">${inset}</g>`
}

function beats() {
  const tipY = PIVOT - ROD * Math.cos(SWING * Math.PI / 180) + 18, dx = ROD * Math.sin(SWING * Math.PI / 180) + 12
  return `<g class="${P}n ${P}n0">${note('q', CX + dx, tipY, .9)}</g><g class="${P}n ${P}n1">${note('e', CX - dx - 8, tipY, .9)}</g>`
}

export function metronomeSvg() {
  const defs = `<defs>${shadowDef(`${P}sh`)}</defs>`
  const ground = shadow(`${P}sh`, CX + 10, SILL + 32, 141, 12)
  const gears = escapement()
  const model = sidePanel() + caseFront() + plinth() + scale() + porthole(gears) + rod()
  const body = `<g class="mu-hit">${model}</g>${beats()}${detail(`${P}da`, MARK, WIN, gears)}`
  return `<svg class="mu mu-metronome" viewBox="0 0 640 400" role="img" aria-hidden="true">${defs}${ground}${body}</svg>`
}

const period = (bpm: number) => r(120 / bpm)

/* ============================================================
   Tempo cycles · one pass is four beats (two swings; the last beat's note has faded by 2.25 periods), then the rod, the wheel, the anchor and the notes all rest. 72 on hover,
   120 once the weight is down; each tempo has its own keyframes, so a click restarts the swing at the new tempo. A tick sounds at every end of the swing (a quarter and
   three quarters of each period). The click slides the weight down with a scrape, and the bell rings as it lands
   ============================================================ */
const SLIDE = .7, BEATS = 4
interface Tempo { bpm: number; tag: string; pass: Cycle; cues: Cue[] }
const tempo = (bpm: number, tag: string): Tempo => {
  const p = period(bpm)
  return { bpm, tag, pass: cycle(r(2.25 * p)), cues: Array.from({ length: BEATS }, (_, k) => ({ at: r((k / 2 + .25) * p), dur: .13, part: 'rod', sound: { kind: 'noise', noise: 'tick' }, level: .9 })) }
}
const SLOW_T = tempo(SLOW, ''), FAST_T = tempo(FAST, '-f')

const scrape: Cue = { at: 0, dur: SLIDE, part: 'weight', sound: { kind: 'noise', noise: 'slide' }, level: .45 }
const bell: Cue = { at: SLIDE, dur: .9, part: 'weight', sound: { kind: 'bell', degree: 0 }, level: .4 }
const loop = (t: Tempo) => ({ cycle: t.pass, clock: { animation: `${P}swing${t.tag}`, target: `${P}rod`, delay: 0 }, cues: t.cues })
export const METRONOME_SCORE: Score = {
  open: [scrape, bell],
  close: [scrape],
  hoverIn: [],
  loops: [{ when: { hover: true, open: true }, ...loop(FAST_T) }, { when: { hover: true }, ...loop(SLOW_T) }],
  limit: 1.8,
}

const STEP = 360 / WHEEL.teeth / 2
const frames = (t: Tempo) => {
  const p = period(t.bpm), repeat = (block: string) => restFrames(block, p, t.pass, 2)
  return repeat(`@keyframes ${P}step${t.tag} { 0%, 24% { transform: rotate(0deg); } 27%, 74% { transform: rotate(${STEP}deg); } 77%, 100% { transform: rotate(${STEP * 2}deg); } }`) +
    repeat(`@keyframes ${P}rock${t.tag} { 0% { transform: rotate(0deg); animation-timing-function: ease-out; } 25% { transform: rotate(6deg); animation-timing-function: ease-in-out; } 75% { transform: rotate(-6deg); animation-timing-function: ease-in; } 100% { transform: rotate(0deg); } }`) +
    repeat(`@keyframes ${P}swing${t.tag} { 0% { transform: rotate(0deg); animation-timing-function: ease-out; } 25% { transform: rotate(${SWING}deg); animation-timing-function: ease-in-out; } 75% { transform: rotate(-${SWING}deg); animation-timing-function: ease-in; } 100% { transform: rotate(0deg); } }`) +
    repeat(`@keyframes ${P}up${t.tag} { 0% { opacity: 0; transform: translate(0, 0); } 6% { opacity: 1; } 44% { opacity: 0; transform: translate(0, -44px); } 100% { opacity: 0; transform: translate(0, -44px); } }`)
}
const rules = (state: string, t: Tempo) => `${state} .mu-metronome .${P}wheel { animation: ${P}step${t.tag} ${t.pass.total}s linear infinite; }
${state} .mu-metronome .${P}anchor { animation: ${P}rock${t.tag} ${t.pass.total}s linear infinite; }
${state} .mu-metronome .${P}rod { animation: ${P}swing${t.tag} ${t.pass.total}s linear infinite; }
${state} .mu-metronome .${P}n0 { animation: ${P}up${t.tag} ${t.pass.total}s ${t.cues[0]!.at}s ease-out infinite; }
${state} .mu-metronome .${P}n1 { animation: ${P}up${t.tag} ${t.pass.total}s ${t.cues[1]!.at}s ease-out infinite; }`

export const METRONOME_CSS = `
.mu-metronome .mt-lip { stroke: var(--mu-brass); }
${frames(SLOW_T)}${frames(FAST_T)}.mu-metronome .${P}n { opacity: 0; }
.mu-metronome .${P}weight { transform: none; transition: transform ${ms(SLIDE)}ms cubic-bezier(.32,.72,0,1); }
.iso-host[data-open] .mu-metronome .${P}weight { transform: translateY(${r(markY(FAST) - markY(SLOW))}px); }
${rules('.iso-host[data-hover]', SLOW_T)}
${rules('.iso-host[data-open][data-hover]', FAST_T)}
`
