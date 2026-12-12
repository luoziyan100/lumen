/**
 * [INPUT]: line.ts 的版画笔刷、纸木配色与弧长曲线，cycle.ts 和 pitch.ts 的演奏时钟。
 * [OUTPUT]: standSvg 和 STAND_CSS 绘制白板的木质谱架、叠页与蘸水笔。STAND_PHRASE 和 STAND_SCORE 记录笔画与声部。
 * [POS]: 音乐套组的白板物件。笔尖与墨线沿同一曲线前进，翻页沿书脊交换正反面，翻页声跟随换面时刻。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 * [PROTOCOL]: Update this header on change, then check AGENTS.md
 */
import { circle, curve, knurl, line, note, path, plate, r, rect, screw, shadow, shadowDef, type Curve } from './line.ts'
import { cycle, restFrames } from './cycle.ts'
import { ms, type Cue, type Score } from './pitch.ts'

const P = 'ms-'
const PAGE = { l: 172, spine: 320, r: 468, top: 48, bottom: 234 }
const STAVES = [79, 113, 147, 181, 216], GAP = 2.4
const WRITE = { staff: STAVES.at(-1)!, x0: 342 }
const LOOP = 7.6, WRITE_PCT = 78

/* ============================================================
   The written phrase · strokes in writing order
   ============================================================ */
const pitch = (step: number) => WRITE.staff + 4 * GAP - step * GAP / 2
function headLoop(x: number, y: number): Curve {
  return curve([x + 2.4, y - 1.2], [
    ['C', [x + 1, y - 2.6], [x - 3.2, y - 1.4], [x - 2.8, y + .6]],
    ['C', [x - 2.4, y + 2.4], [x + 2.2, y + 1.4], [x + 2.4, y - 1]],
    ['C', [x + 1.4, y - 1.6], [x - 1.8, y - .6], [x - 1.4, y + .6]],
    ['C', [x - 1, y + 1.4], [x + 1.6, y + .4], [x + 2.6, y - .6]],
  ])
}
const stem = (x: number, y: number) => curve([x + 2.6, y - .6], [['L', [x + 2.6, y - 15]]])
const flag = (x: number, y: number) => curve([x + 2.6, y - 15], [['C', [x + 3.6, y - 10], [x + 8, y - 10], [x + 7, y - 4]]])
const PHRASE_NOTES: [number, 'q' | 'e' | 'b'][] = [[4, 'q'], [6, 'e'], [5, 'b'], [8, 'q'], [7, 'e']]
export const STAND_PHRASE: Curve[] = (() => {
  const out: Curve[] = []
  let x = WRITE.x0
  for (const [step, kind] of PHRASE_NOTES) {
    const y = pitch(step)
    if (kind === 'b') {
      const y2 = pitch(step + 2), x2 = x + 10
      out.push(headLoop(x, y), stem(x, y), headLoop(x2, y2), stem(x2, y2))
      out.push(curve([x + 2.6, y - 15], [['L', [x2 + 2.6, y2 - 15]]]), curve([x + 2.6, y - 13.2], [['L', [x2 + 2.6, y2 - 13.2]]]))
      x += 30
    } else {
      out.push(headLoop(x, y), stem(x, y))
      if (kind === 'e') out.push(flag(x, y))
      x += 22
    }
  }
  out.push(curve([x - 4, WRITE.staff], [['L', [x - 4, WRITE.staff + 4 * GAP]]]))
  return out
})()
const TOTAL = STAND_PHRASE.reduce((n, c) => n + c.length, 0)

/* ============================================================
   黄铜立轴与木质三脚架
   ============================================================ */
function tripod() {
  const leg = path('M319 335Q285 340 272 352L226 381V385L279 360Q294 351 320 347Z', 'w1 mu-wood') +
    path('M317 339Q290 344 274 355L232 380', 'w0') + rect(220, 381, 13, 6, 'w1 mu-brass', 2) +
    line(222, 384, 231, 384) + screw(277, 355, 2)
  return path('M316 343L321 370H327L324 343Z', 'w1 mu-amber') + rect(319, 368, 10, 5, 'w1 mu-brass', 1) +
    leg + mirror(leg) +
    rect(309, 333, 22, 16, 'w1 mu-brass', 3) + screw(320, 341, 4.6)
}

function support() {
  let post = rect(316, 250, 8, 47, 'w1 mu-brass') + line(318, 251, 318, 296, 'w0 pw')
  post += path('M313 296Q317 317 312 333H328Q323 317 327 296Z', 'w1 mu-wood') +
    path('M316 296Q319 317 315 333M324 296Q321 317 325 333', 'w0')
  for (const y of [254, 292, 328]) post += rect(311, y, 18, 7, 'w1 mu-brass', 1.5) + line(311, y + 2, 329, y + 2)
  return tripod() + post + rect(329, 294, 14, 3, 'w1 mu-brass') +
    circle(344, 295.5, 5, 'w1 mu-brass') + knurl(344, 295.5, 5, 18, 1.4) + screw(344, 295.5, 2.2)
}

function desk() {
  const board = path('M158 239V80Q158 64 168 62H472Q482 64 482 80V239Z', 'w2 mu-amber')
  let lip = rect(152, 235, 336, 18, 'w2 mu-wood', 2) + rect(152, 235, 336, 4, 'w1 mu-brass', 1)
  for (const y of [241, 245, 249]) lip += path(`M155 ${y}q46 -2 78 0t81 0t84 0t86 0`, 'w0 mu-grain')
  for (const x of [163, 477]) {
    lip += rect(x - 4, 235, 8, 18, 'w1 mu-brass', 1) + screw(x, 244, 2)
    lip += line(x, 78, x, 221, 'w0') + screw(x, 71, 2.2) + screw(x, 227, 2.2)
  }
  return board + lip + `<g class="mu-plate">${plate(320, 244, 'LEGGIO · II', 5.6)}</g>`
}

/* ============================================================
   谱页沿同一书脊展开，末行留给蘸水笔
   ============================================================ */
function staves(x0: number, x1: number) {
  let out = ''
  for (const y of STAVES) {
    for (let k = 0; k < 5; k++) out += line(x0, y + k * GAP, x1, y + k * GAP, 'w0')
    out += line(x0, y, x0, y + 4 * GAP, 'w0') + line(x1, y, x1, y + 4 * GAP, 'w0')
  }
  return out
}
function printed(x0: number, seed: number, rows: number) {
  let out = ''
  for (let row = 0; row < rows; row++) {
    const y = STAVES[row]!
    for (let k = 0; k < 7; k++) {
      const step = (seed * 7 + row * 5 + k * 3) % 9, x = x0 + 14 + k * 17.5
      out += note((['q', 'e', 'q', 'h', 'q', 'b', 'q'] as const)[(k + row) % 7]!, x, y + 4 * GAP - step * GAP / 2, .48)
      if (k === 3) out += line(x + 8.6, y, x + 8.6, y + 4 * GAP, 'w0')
    }
  }
  return out
}
function header(x: number, title: string, n: number) {
  return `<text x="${x}" y="${PAGE.top + 12}" font-size="4.6" letter-spacing="1.4" text-anchor="middle">${title}</text>` +
    `<text x="${x - 6}" y="${PAGE.bottom - 4}" font-size="3.6" text-anchor="middle">${n}</text>`
}

const mirror = (art: string) => `<g transform="translate(${2 * PAGE.spine} 0) scale(-1 1)">${art}</g>`
const page = (edge: number, offset: number) => path(
  `M${PAGE.spine} ${PAGE.top + 6}Q368 ${24 + offset} ${edge} ${PAGE.top + offset}V${231 + offset / 3}Q390 ${230 + offset / 3} ${PAGE.spine} ${PAGE.bottom}Z`,
  'w1 pf',
)
function bookBlock() {
  let stack = path('M320 60Q380 40 475 60V234H320Z', 'w2 mu-wood')
  for (let n = 3; n >= 1; n--) stack += page(PAGE.r + n * 1.6, n * 3.2)
  return stack + mirror(stack)
}

function score() {
  const left = PAGE.l + 10, right = PAGE.spine + 8
  const leaf = page(PAGE.r, 0), ruled = staves(right, PAGE.r - 10)
  const leftPage = mirror(leaf) + staves(left, PAGE.spine - 8) + printed(left, 1, STAVES.length) + header(246, 'ÉTUDE · N° 2', 1)
  const rightPage = leaf + ruled + header(394, '', 4)
  const corner = path('M449 44Q450 58 445 66Q456 60 468 64Z', 'w0 mu-wood') +
    path('M449 44L468 64Q457 60 449 62Q451 54 449 44Z', 'w1 pf')
  const front = leaf + ruled + printed(right, 3, STAVES.length - 1) + header(394, '', 2) + corner
  const back = leaf + ruled + mirror(printed(left, 5, STAVES.length) + header(246, '', 3))
  const turn = `<g class="${P}leaf" style="transform-box:view-box;transform-origin:${PAGE.spine}px 0"><g class="${P}front">${front}</g><g class="${P}back">${back}</g></g>`
  const gutter = path('M320 54Q326 51 330 50Q325 134 330 231L320 234Z', 'if ns ms-crease')
  return bookBlock() + leftPage + rightPage + turn + gutter + mirror(gutter) + line(PAGE.spine, PAGE.top + 6, PAGE.spine, PAGE.bottom, 'w1')
}

/* ============================================================
   蘸水笔与笔迹
   ============================================================ */
function pen() {
  const a = -52 * Math.PI / 180, ux = Math.cos(a), uy = Math.sin(a), nx = -uy, ny = ux
  const at = (t: number, w: number) => `${r(ux * t + nx * w)} ${r(uy * t + ny * w)}`
  let out = path(`M0 0L${at(9, -2)}L${at(12, -2.4)}L${at(12, 2.4)}L${at(9, 2)}Z`, 'w1 mu-brass') + path(`M${at(1.5, 0)}L${at(8, 0)}`, 'w0') + circle(ux * 8.4, uy * 8.4, .6, 'w0')
  out += path(`M${at(12, -2.6)}L${at(26, -3.2)}L${at(26, 3.2)}L${at(12, 2.6)}Z`, 'w1 mu-brass')
  for (let t = 14; t < 26; t += 1.6) out += path(`M${at(t, -3)}L${at(t + .8, 3)}`, 'w0')
  out += path(`M${at(26, -3.6)}L${at(104, -3.2)}L${at(108, 0)}L${at(104, 3.2)}L${at(26, 3.6)}Z`, 'w1 mu-ebony') + path(`M${at(28, -1.6)}L${at(102, -1.4)}`, 'w0 pw')
  for (const t of [40, 42, 90]) out += path(`M${at(t, -3.5)}L${at(t, 3.5)}`, 'w1 ms-inlay')
  return out
}

function ink() {
  return STAND_PHRASE.map((c, i) => `<path d="${c.d}" class="w1 ns-f ${P}ink ${P}ink${i}" style="stroke-dasharray:${r(c.length + .5)};stroke-dashoffset:${r(c.length + .5)}"/>`).join('')
}

export function standSvg() {
  const [sx, sy] = STAND_PHRASE[0]!.at(0).p
  const ground = shadow(`${P}sh`, 320, 384, 137, 13) +
    [226, 414].map(x => shadow(`${P}sh`, x, 387, 24, 3)).join('')
  const writing = `<g class="${P}pen" style="transform:translate(${r(sx)}px, ${r(sy)}px)">${pen()}</g>`
  return `<svg class="mu mu-stand" viewBox="0 0 640 400" role="img" aria-hidden="true">
    <defs>${shadowDef(`${P}sh`)}</defs>
    <g transform="translate(320 201) scale(.9) translate(-320 -210)">
      ${ground}<g class="mu-hit">${support()}${desk()}<g class="ms-book">${score()}</g>${ink()}${writing}</g>
    </g>
  </svg>`
}

/* ============================================================
   Motion · one table of strokes drives the ink and the pen
   ============================================================ */
const PASS = cycle(LOOP)
const motion = (() => {
  let done = 0, penFrames = '', inkRules = '', inkFrames = ''
  const strokes: Cue[] = []
  STAND_PHRASE.forEach((c, i) => {
    const from = done / TOTAL * WRITE_PCT, to = (done + c.length) / TOTAL * WRITE_PCT
    for (const s of c.every(Math.max(1.2, c.length / 14))) penFrames += `${r((done + s.s) / TOTAL * WRITE_PCT)}% { transform: translate(${r(s.p[0])}px, ${r(s.p[1])}px); } `
    const end = c.at(c.length).p
    penFrames += `${r(to)}% { transform: translate(${r(end[0])}px, ${r(end[1])}px); } `
    const L = r(c.length + .5)
    inkFrames += restFrames(`@keyframes ${P}w${i} { 0%, ${r(from)}% { stroke-dashoffset: ${L}; opacity: 1; } ${r(to)}% { stroke-dashoffset: 0; } 94% { stroke-dashoffset: 0; opacity: 1; } 99%, 100% { stroke-dashoffset: 0; opacity: 0; } }`, LOOP, PASS)
    inkRules += `.iso-host[data-hover] .mu-stand .${P}ink${i} { animation: ${P}w${i} ${PASS.total}s linear infinite; }\n`
    strokes.push({ at: Math.round(from * LOOP * 10) / 1000, dur: r(Math.max(.04, (to - from) / 100 * LOOP - .02)), part: `ink${i}`, sound: { kind: 'noise', noise: 'pen' }, level: .5 })
    done += c.length
  })
  const [sx, sy] = STAND_PHRASE[0]!.at(0).p
  penFrames = restFrames(`@keyframes ${P}write { 0% { transform: translate(${r(sx)}px, ${r(sy)}px); } ${penFrames}94% { transform: translate(${r(sx + 118)}px, ${r(sy - 6)}px); } 100% { transform: translate(${r(sx)}px, ${r(sy)}px); } }`, LOOP, PASS)
  return { penFrames, inkFrames, inkRules, strokes }
})()

/* ============================================================
   Click score · the leaf rustles over (a swept noise, no tone), with a soft flap as it passes upright and swaps faces; turning back is shorter
   ============================================================ */
const UPRIGHT = .45
export const STAND_SCORE: Score = {
  open: [{ at: 0, dur: .9, part: 'leaf', sound: { kind: 'noise', noise: 'page' }, level: .8 }, { at: UPRIGHT, dur: .47, part: 'front', sound: { kind: 'noise', noise: 'page-flap' }, level: .5 }],
  close: [{ at: 0, dur: .6, part: 'leaf', sound: { kind: 'noise', noise: 'page' }, level: .8 }, { at: UPRIGHT, dur: .47, part: 'front', sound: { kind: 'noise', noise: 'page-flap' }, level: .4 }],
  hoverIn: [],
  loops: [{ when: { hover: true }, cycle: PASS, clock: { animation: `${P}write`, target: `${P}pen`, delay: 0 }, cues: motion.strokes }],
  limit: 1.8,
}

export const STAND_CSS = `
.mu-stand .ms-book .w0 { stroke-opacity: .55; }
.mu-stand .ms-book .mu-note { opacity: .75; }
.mu-stand .ms-crease { opacity: .08; }
.mu-stand .ms-inlay { stroke: var(--mu-brass); }
${motion.penFrames}
${motion.inkFrames}
.iso-host[data-hover] .mu-stand .${P}pen { animation: ${P}write ${PASS.total}s linear infinite; }
${motion.inkRules}
.mu-stand .${P}leaf { transform: scaleX(1); transition: transform ${ms(UPRIGHT * 2)}ms ease-in-out; }
.iso-host[data-open] .mu-stand .${P}leaf { transform: scaleX(-1); }
.mu-stand .${P}front { opacity: 1; transition: opacity 0s ${ms(UPRIGHT)}ms; }
.mu-stand .${P}back { opacity: 0; transition: opacity 0s ${ms(UPRIGHT)}ms; }
.iso-host[data-open] .mu-stand .${P}front { opacity: 0; }
.iso-host[data-open] .mu-stand .${P}back { opacity: 1; }
`
