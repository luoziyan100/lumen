/**
 * [INPUT]: 依赖 line.ts 的版画笔刷与特写窗、cycle.ts 的乐句时序、pitch.ts 的音符契约。
 * [OUTPUT]: harpSvg、HARP_CSS、HARP_SCORE、HARP_STRINGS。
 * [POS]: 概念图空态的踏板竖琴。弧梁和音板界定四十条弦，悬停分解和弦并放大变音盘，点击扫弦。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 * [PROTOCOL]: Update this header on change, then check AGENTS.md
 */
import { circle, curve, dbl, detail, hatch, knurl, line, note, path, plate, r, rect, rivet, shadow, shadowDef, ticks } from './line.ts'
import { cycle, restFrames } from './cycle.ts'
import { ms, type Score } from './pitch.ts'

const P = 'hp-'
export const HARP_STRINGS = 40
const X0 = 176, X1 = 350, GAP = (X1 - X0) / (HARP_STRINGS - 1)
const NECK = curve([160, 58], [['C', [226, 40], [262, 104], [300, 90]], ['C', [330, 80], [352, 70], [368, 86]]])
const BOARD = { a: [172, 352] as const, b: [368, 92] as const }
const boardY = (x: number) => BOARD.a[1] + (x - BOARD.a[0]) * (BOARD.b[1] - BOARD.a[1]) / (BOARD.b[0] - BOARD.a[0])
const neckY = (x: number) => NECK.points.reduce((best, p) => Math.abs(p[0] - x) < Math.abs(best[0] - x) ? p : best)[1]
const stringX = (i: number) => X0 + i * GAP
const ARPEGGIO = [5, 9, 12, 16, 19, 23, 26, 30]
const LOOP = 3.2

/* 木柱两端的黄铜箍和柱冠同轴。 */
function column() {
  let out = path('M148 68L150 336H170L172 68Z', 'w2 mu-wood') +
    path('M165 68L164 336H170L172 68Z', 'w0 mu-amber')
  for (let i = -4; i <= 4; i++) {
    const x = 160 + i * 2.4, bend = r(1.7 * Math.cos(i))
    out += path(`M${x} 76q${bend} 50 0 104t${r(-i * .4)} 148`, 'w0 mu-grain')
  }
  for (const y of [70, 328]) out += rect(147, y, 26, 7, 'w1 mu-brass', .8) + line(148, y + 2, 172, y + 2, 'w1 pw')
  out += path('M142 70H178L172 56H148Z M147 335H173L176 346H144Z', 'w2 mu-amber')
  out += rect(144, 61, 32, 5, 'w1 mu-brass', 1) + rect(143, 340, 34, 4, 'w1 mu-brass', 1)
  const crown = path('M146 57Q140 36 160 21Q180 36 174 57Z', 'w2 mu-wood') + circle(160, 18, 3.5, 'w1 mu-brass')
  const rose = knurl(160, 41, 8, 24, 2) + circle(160, 41, 8, 'w1 mu-brass') + circle(160, 41, 6, 'w0 pf') + rivet(160, 41, 3)
  return out + crown + rose + rect(144, 53, 32, 5, 'w1 mu-brass', 1)
}

function neck() {
  const upper = curve([374, 76], [['C', [356, 50], [332, 62], [300, 70]], ['C', [262, 80], [222, 18], [158, 44]]])
  const inner = curve([160, 51], [['C', [224, 32], [262, 92], [300, 80]], ['C', [331, 71], [354, 60], [371, 81]]])
  let out = path(NECK.d + upper.d.replace('M', 'L') + 'Z', 'w2 mu-brass')
  out += ticks(upper.every(2.4, 4, upper.length - 4), 3.4, 'w0 mu-grain', 2, 1) + dbl(inner.d, 1.6, .28)
  for (let i = 0; i < HARP_STRINGS; i++) {
    const x = stringX(i), y = neckY(x)
    out += circle(x, y - 5.6, .9, 'w0 pf') + circle(x - 1.2, y - 1.6, .8, 'if ns')
  }
  return out + path('M361 81Q368 73 376 79L379 94L366 98Z', 'w1 mu-brass') + rivet(371, 86, 3.2)
}

function soundbox() {
  const [ax, ay] = BOARD.a, [bx, by] = BOARD.b
  const back = `M${ax} ${ay}L${bx} ${by}L${bx + 8} ${by + 2}L${ax + 34} ${ay + 4}Z`
  let out = `<clipPath id="${P}box"><path d="${back}"/></clipPath>` + path(back, 'w2 mu-wood')
  out += hatch(`${P}box`, [ax, by, bx - ax + 40, ay - by + 8], -56, 2.3, 'w0 mu-grain')
  out += path('M197 355L374 94H376L206 356Z', 'w1 mu-amber')
  out += dbl(`M${ax} ${ay}L${bx} ${by}`, 5, .3)
  for (const t of [.09, .12, .81, .84]) {
    out += line(ax + (bx - ax) * t, ay + (by - ay) * t, ax + 34 + (bx + 8 - ax - 34) * t, ay + 4 + (by + 2 - ay - 4) * t, 'w1')
  }
  out += path('M175 344Q207 326 222 346H175Z', 'w1 mu-brass')
  return out
}

function base() {
  let out = path('M134 346H232L240 360H126Z', 'w2 mu-wood') + rect(122, 360, 122, 20, 'w2 mu-amber', 1)
  out += rect(125, 362, 116, 16, 'w0', 1)
  for (const x of [128, 224]) {
    out += path(`M${x} 380h14l-2 5h-10Z`, 'w1 mu-brass') + rivet(x + 7, 370, 2)
  }
  for (let k = 0; k < 7; k++) {
    const x = 138 + k * 13.5, notch = (k * 2) % 3
    out += rect(x + 2, 349, 3, 9, 'w0 mu-ebony', 1) + rect(x, 350 + notch * 2.4, 7, 2.4, 'w1 mu-brass', .4)
  }
  return out + `<g class="mu-plate">${plate(183, 370, 'ARPA · VI', 5.8)}</g>`
}

function strings() {
  // 弦列内部连续命中，滑过相邻琴弦时保持同一乐句。
  let out = path(NECK.d + 'L368 92L172 352Z', 'ns hp-field')
  for (let i = 0; i < HARP_STRINGS; i++) {
    const x = stringX(i), top = neckY(x) - 2, bottom = boardY(x)
    const note7 = i % 7, cls = note7 === 0 ? 'w1 hp-c' : note7 === 3 ? 'w0 dash' : 'w0'
    out += `<g class="${P}s ${P}s${i}">${line(x, top, x, bottom, cls)}</g>` + circle(x, bottom, .8, 'w0 pf')
  }
  return out
}

/* 弧梁下的变音盘 · 每根弦经琴码穿过两对拨销。 */
const WIN = { x: 480, y: 151, r: 54 }
const MARK = { x: stringX(22) + GAP * .5, y: neckY(stringX(22)) + 10, r: WIN.r / 3 }
function action() {
  const neckEdge = (x: number) => WIN.y - 30 + (x - WIN.x) * .12
  const rail = `M${WIN.x - WIN.r} ${WIN.y - WIN.r}H${WIN.x + WIN.r}V${r(neckEdge(WIN.x + WIN.r))}L${WIN.x - WIN.r} ${r(neckEdge(WIN.x - WIN.r))}Z`
  let c = `<clipPath id="${P}nk"><path d="${rail}"/></clipPath>` + path(rail, 'w1 mu-brass')
  c += hatch(`${P}nk`, [WIN.x - WIN.r, WIN.y - WIN.r, WIN.r * 2, 40], 8, 2.6, 'w0 mu-grain')
  c += path(`M${WIN.x - WIN.r} ${r(neckEdge(WIN.x - WIN.r) + 2)}L${WIN.x + WIN.r} ${r(neckEdge(WIN.x + WIN.r) + 2)}L${WIN.x + WIN.r} ${WIN.y + 44}L${WIN.x - WIN.r} ${WIN.y + 44}Z`, 'w1 pf')
  for (let x = WIN.x - WIN.r + 4; x < WIN.x + WIN.r; x += 9) c += circle(x, WIN.y + 40, .7, 'w0')
  const xs = [21, 22, 23, 24].map(i => WIN.x + 3 * (stringX(i) - MARK.x))
  const disc = (x: number, y: number, engaged: boolean) => {
    const a = (engaged ? 0 : 70) * Math.PI / 180, rad = engaged ? 2.5 : 3.6, ox = Math.cos(a) * rad, oy = Math.sin(a) * rad
    return circle(x, y, 5.6, 'w1 mu-brass') + circle(x, y, 4.2, 'w0') + knurl(x, y, 5.6, 22, .8) + circle(x + ox, y + oy, 1.3, 'w1 pf') + circle(x - ox, y - oy, 1.3, 'w1 pf')
  }
  xs.forEach((x, i) => {
    const pinY = neckEdge(x) - 14, bridgeY = neckEdge(x) + 9, drop = i % 2 ? 12 : 0
    const cls = i === 0 ? 'w2 hp-c' : i === 3 ? 'w1 dash' : 'w1'
    c += circle(x - 5, pinY, 3.4, 'w1 pf') + rect(x - 6.4, pinY - 1.4, 2.8, 2.8, 'w0 pf') + circle(x - 1.8, bridgeY, 1.6, 'w1 pf')
    c += disc(x, WIN.y - 2 + drop, i === 2) + disc(x, WIN.y + 22 + drop, i === 0)
    c += path(`M${r(x - 5 + 3.4)} ${r(pinY)}L${r(x)} ${r(bridgeY - 1)}L${r(x)} ${WIN.y + WIN.r}`, cls)
  })
  return detail(`${P}da`, MARK, WIN, c)
}

function rising() {
  return ARPEGGIO.map((_, k) => `<g class="${P}n ${P}n${k}">${note((['q', 'e', 'q', 'b'] as const)[k % 4]!, 343 + (k % 3) * 7, 303 - k * 12, .85)}</g>`).join('')
}

export function harpSvg() {
  const defs = `<defs>${shadowDef(`${P}sh`)}</defs>`
  const body = `<g class="mu-hit">${soundbox()}${neck()}${strings()}${column()}${base()}</g>`
  const ground = shadow(`${P}sh`, 188, 385, 104, 10)
  return `<svg class="mu mu-harp" viewBox="0 0 640 400" role="img" aria-hidden="true">${defs}<g transform="translate(108 19) scale(.92)">${ground}${body}${action()}${rising()}</g></svg>`
}

/* The hover cycle · ARPEGGIO once, each string sounding as its shake starts (the last note has risen by 3.2 s), then the strings rest */
const PASS = cycle(LOOP)
const ARP_VEL = [.44, .48, .52, .56, .6, .54, .48, .42]
const ARP = ARPEGGIO.map((s, k) => ({ at: r(k * LOOP / 10), dur: r(Math.min(1.25, LOOP - k * LOOP / 10)), part: `s${s}`, sound: { kind: 'harp' as const, string: s }, level: ARP_VEL[k]! }))
const pluckFrames = restFrames(`@keyframes ${P}pluck { 0% { transform: none; } 3% { transform: translateX(1.2px); } 7% { transform: translateX(-1px); } 11% { transform: translateX(.7px); } 15% { transform: translateX(-.45px); } 20% { transform: translateX(.2px); } 26%, 100% { transform: none; } }`, LOOP, PASS)
const glissFrames = `@keyframes ${P}gliss { 0% { transform: none; } 12% { transform: translateX(1.1px); } 24% { transform: translateX(-.9px); } 38% { transform: translateX(.6px); } 52% { transform: translateX(-.35px); } 70%, 100% { transform: none; } }`
const arp = ARP.map((cue, k) => `.iso-host[data-hover]:not([data-open]) .mu-harp .${P}${cue.part} { animation: ${P}pluck ${PASS.total}s ${cue.at}s linear infinite; }\n` +
  `.iso-host[data-hover]:not([data-open]) .mu-harp .${P}n${k} { animation: ${P}up ${PASS.total}s ${cue.at}s cubic-bezier(.3,.6,.4,1) infinite; }`).join('\n')
/* Click score · the glissando sounds every string low to high, each at the moment its own shake starts; closing makes no motion and no sound */
export const HARP_SCORE: Score = {
  open: Array.from({ length: HARP_STRINGS }, (_, i) => ({ at: i * .018, dur: 1, part: `s${i}`, sound: { kind: 'harp' as const, string: i }, level: r(.36 + .22 * Math.sin(Math.PI * i / (HARP_STRINGS - 1))) })),
  close: [],
  hoverIn: [],
  loops: [{ when: { hover: true, open: false }, cycle: PASS, clock: { animation: `${P}pluck`, target: `${P}s${ARPEGGIO[0]}`, delay: 0 }, cues: ARP }],
  limit: 1.8,
}
const gliss = HARP_SCORE.open.map(cue => `.iso-host[data-open] .mu-harp .${P}${cue.part} { animation: ${P}gliss 500ms ${ms(cue.at)}ms ease-out 1 both; }`).join('\n')
const run = ARPEGGIO.map((_, k) => `.iso-host[data-open] .mu-harp .${P}n${k} { animation: ${P}run 1s ${k * 50}ms cubic-bezier(.3,.6,.4,1) 1 both; }`).join('\n')

export const HARP_CSS = `
${pluckFrames}
${glissFrames}
${restFrames(`@keyframes ${P}up { 0% { opacity: 0; transform: translate(0, 0); } 4% { opacity: 1; } 30% { opacity: 0; transform: translate(26px, -60px); } 100% { opacity: 0; transform: translate(26px, -60px); } }`, LOOP, PASS)}
@keyframes ${P}run { 0% { opacity: 0; transform: translate(0, 0); } 10% { opacity: 1; } 100% { opacity: 0; transform: translate(30px, -70px); } }
.mu-harp .${P}n { opacity: 0; }
.mu-harp .hp-field { pointer-events: fill; }
.mu-harp .hp-s .w0 { stroke-opacity: .73; }
.mu-harp .hp-c { stroke: color-mix(in srgb, var(--mu-gold) 60%, var(--ink)); }
${arp}
${gliss}
${run}
`
