/**
 * [INPUT]: box.ts 的沉淀卡片与文本尺寸，iso.ts 的 XML 转义，line.ts 的版画笔刷，pitch.ts 与 cycle.ts 的演奏时钟。
 * [OUTPUT]: musicBoxSvg 和 MUSIC_BOX_CSS 绘制主题栏木质八音盒。MUSIC_BOX_SCORE 和 MUSIC_BOX_TEETH 描述乐句与簧片。
 * [POS]: 音乐套组的主题栏物件。无沉淀时木面露出中央铭牌，有沉淀时纸卡占据正面。盒盖沿后沿开启，滚筒、簧片、音符按同一曲谱运动。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 * [PROTOCOL]: Update this header on change, then check AGENTS.md
 */
import { escapeXml } from '../iso.ts'
import { BOX_CARD, type BoxWords } from '../box.ts'
import { circle, ellipse, hatch, knurl, line, note, path, plate, r, rect, rivet, screw, shadow, shadowDef } from './line.ts'
import { cycle, restFrames } from './cycle.ts'
import { ms, type Score } from './pitch.ts'

const P = 'mb-'
const FRONT = { x0: 40, x1: 200, top: 122, bottom: 186 }, BAND = 108, D = 26, HINGE = BAND - D, BACK = FRONT.top - D
export const MUSIC_BOX_TEETH = 18
const TOOTH = (i: number) => 90 + i * 5
const TUNE = [2, 5, 8, 10, 13, 15, 11, 6]
const LOOP = 5.2, SP = 3.2, OPEN_MS = 900
const CYL = { x: 86, y: 100, w: 108, h: 8 }

const poly = (pts: [number, number][], cls: string) => path('M' + pts.map(p => `${r(p[0])} ${r(p[1])}`).join('L') + 'Z', cls)

/* ============================================================
   木匣与透雕发条钥匙
   ============================================================ */
function key() {
  const hub = ellipse(213, 141, 6, 9, 'w1 mu-brass', 24) + ellipse(213, 141, 3.5, 6, 'w0', 24)
  const shaft = rect(212, 139, 22, 4, 'w1 mu-brass', 1) + line(214, 140, 233, 140, 'w0 pw')
  const wing = path('M-3 0C-3 -5 -8 -6 -7 -11C-6 -20 8 -20 8 -10Q8 -6 3 0Z M-3 -11A3.7 3.7 0 1 0 4.4 -11A3.7 3.7 0 1 0 -3 -11Z', 'w1 mu-brass') +
    path('M-5 -11Q-4 -16 1 -16', 'w1 pw')
  return hub + shaft + `<g transform="translate(234 141)"><g class="mb-key" fill-rule="evenodd">
    ${wing}<g transform="rotate(180)">${wing}</g>${circle(0, 0, 4, 'w1 mu-brass')}${screw(0, 0, 2)}
  </g></g>`
}

function cabinet() {
  const { x0, x1, top, bottom } = FRONT
  let out = poly([[x1, top], [x1 + D, top - D], [x1 + D, bottom - D], [x1, bottom]], 'w1 mu-amber')
  out += hatch(`${P}side`, [x1, top - D, D, bottom - top + D], 90, 2.4, 'w0 mu-grain')
  out += path('M204 124L222 106V158L204 176Z', 'w0') + path('M200 181L226 155V160L200 186Z', 'w1 mu-brass')
  out += rect(x0, top, x1 - x0, bottom - top, 'w2 mu-wood')
  for (let y = top + 4; y < bottom - 3; y += 3) {
    out += path(`M43 ${y}q24 ${r(2.1 * Math.sin(y))} 49 0t58 0t47 0`, 'w0 mu-grain')
  }
  out += rect(x0, bottom - 5, x1 - x0, 5, 'w1 mu-amber') + line(x0, bottom - 3, x1, bottom - 3)
  for (const x of [x0 + 6, x1 - 18]) {
    out += path(`M${x} ${bottom}h12l-2 6h-8Z`, 'w1 mu-brass') + line(x + 1, bottom + 2, x + 11, bottom + 2)
  }
  return out + path('M219 167L226 160V166L220 172Z', 'w1 mu-brass') + key()
}

function inlay() {
  const trim = path('M0 0H20V3Q8 3 5 13L4 18H0Z', 'w1 mu-brass') +
    screw(4, 4, 1.7) + path('M8 16Q8 7 18 6M11 19Q11 11 15 11T17 13', 'w1 mb-wire')
  let corners = ''
  for (const [x, sx] of [[40, 1], [200, -1]] as const) {
    for (const [y, sy] of [[122, 1], [181, -1]] as const) corners += `<g transform="translate(${x} ${y}) scale(${sx} ${sy})">${trim}</g>`
  }
  return rect(44, 126, 152, 51, 'w0') + corners + rect(114, 122, 12, 4, 'w1 mu-brass', 1)
}

/* ============================================================
   空匣露出黄铜铭牌，沉淀卡片沿用主题栏的折行宽度
   ============================================================ */
function card(words: BoxWords | null) {
  const plaque = `<g class="mu-plate">${plate(120, words ? 177 : 152, 'CARILLON · V', words ? 4 : 6.7)}</g>`
  if (!words) {
    const scroll = path('M71 152H62Q53 152 56 147Q60 142 64 148M62 152Q59 156 65 158L72 154', 'w1 mb-wire') + circle(60, 148, 1, 'w0 mu-brass')
    return scroll + `<g transform="translate(240 0) scale(-1 1)">${scroll}</g>` + plaque
  }
  const x = 66, y = 128, w = 108, h = 40
  let out = rect(x - 2, y - 2, w + 4, h + 4, 'w1 mu-brass', 1) + rect(x, y, w, h, 'w0 pf')
  for (const cx of [x + 2, x + w - 2]) for (const cy of [y + 2, y + h - 2]) out += screw(cx, cy, 1.3)
  out += `<g clip-path="url(#${P}card)"><text x="${x + 8}" y="${y + 9.5}" font-size="5.1" class="${P}stamp">${escapeXml(words.stamp)}</text>`
  const size = r(BOX_CARD.size * (w - 16) / BOX_CARD.width)
  return out + words.lines.slice(0, BOX_CARD.lines).map((value, i) =>
    `<text x="${x + 8}" y="${r(y + 20.5 + i * 10)}" font-size="${size}">${escapeXml(value)}</text>`).join('') + '</g>' + plaque
}

function interior() {
  const { x0, x1, top } = FRONT
  let out = poly([[x0, top], [x1, top], [x1 + D, top - D], [x0 + D, top - D]], 'w0 mu-wood')
  out += hatch(`${P}in`, [x0, top - D, x1 - x0 + D, D], -45, 1.8, 'w0 mu-grain')
  out += poly([[x0 + 4, top - 2], [x1 - 2, top - 2], [x1 + D - 4, top - D + 2], [x0 + D + 2, top - D + 2]], 'w0 mu-amber')
  out += rect(CYL.x - 4, CYL.y - 1, 4, CYL.h + 2, 'w1 mu-brass') + rect(CYL.x + CYL.w, CYL.y - 1, 4, CYL.h + 2, 'w1 mu-brass')
  out += rect(CYL.x, CYL.y, CYL.w, CYL.h, 'w1 mu-brass') + line(CYL.x, CYL.y + 2, CYL.x + CYL.w, CYL.y + 2, 'w1 pw') + line(CYL.x, CYL.y + CYL.h - 1.6, CYL.x + CYL.w, CYL.y + CYL.h - 1.6, 'w0')
  let pins = ''
  for (const copy of [0, 1]) TUNE.forEach((t, k) => { pins += circle(TOOTH(t) + 6, CYL.y + CYL.h - (k + 1) * SP - copy * TUNE.length * SP, .55, 'if ns') })
  for (let i = 0; i < 26; i++) pins += circle(CYL.x + 3 + (i * 37) % (CYL.w - 6), CYL.y + CYL.h - ((i * 13) % 24) - 1, .3, 'if ns')
  out += `<g clip-path="url(#${P}cyl)"><g class="${P}pins">${pins}</g></g>`
  out += poly([[84, 118], [182, 118], [186, 114], [88, 114]], 'w1 mu-brass') + rivet(92, 116, .9) + rivet(178, 116, .9)
  for (let i = 0; i < MUSIC_BOX_TEETH; i++) {
    const x = TOOTH(i), cls = `w1 ${P}t ${P}t${i}`
    out += `<path d="M${x} 114L${x + 6} ${CYL.y + CYL.h}" class="${cls}" style="transform-box:view-box;transform-origin:${x}px 114px"/>`
  }
  out += circle(66, 112, 5.5, 'w1 mu-brass') + knurl(66, 112, 5.5, 22, 1) + circle(66, 112, 1.6, 'w0')
  out += circle(206, 106, 3.4, 'w0 pf') + line(203, 106, 209, 106, 'w1') + line(206, 103, 206, 109, 'w0')
  return out
}

/* ============================================================
   盖面、侧框与锁舌分别投影，共用一根后轴
   ============================================================ */
function lidPanel() {
  const { x0, x1 } = FRONT
  let face = rect(x0, HINGE, x1 - x0, D, 'w1 mu-wood')
  for (let y = HINGE + 3; y < BAND; y += 3) face += path(`M43 ${y}q32 -2 82 0t72 0`, 'w0 mu-grain')
  face += rect(44, HINGE + 3, 152, D - 6, 'w0') + rect(46, HINGE + 4, 148, D - 8, 'w0 mb-wire')
  face += path('M74 95L104 93L120 87L136 93L166 95L136 97L120 103L104 97Z', 'w0 mu-brass') +
    path('M108 95L120 90L132 95L120 100Z', 'w0 pf') + ellipse(120, 95, 3.6, 1.9, 'w0 mu-brass')
  return `<g transform="skewX(-45) translate(${BAND} 0)">${face}</g>`
}

function clasp() {
  return path('M111 110H129V114Q126 114 126 118V123Q120 127 114 123V118Q114 114 111 114Z', 'w1 mu-brass') +
    rect(111, 110, 18, 4, 'w1 mu-brass', 1) + screw(114, 112, 1) + screw(126, 112, 1) +
    circle(120, 118, 1.9, 'if ns') + path('M119 118L118 122H122L121 118Z', 'if ns')
}

function lid() {
  const { x0, x1, top } = FRONT
  let band = rect(x0, BAND, x1 - x0, top - BAND, 'w1 mu-wood') + line(x0, BAND + 3, x1, BAND + 3) + line(x0, top - 3, x1, top - 3)
  for (const x of [x0, x1 - 7]) band += rect(x, BAND, 7, top - BAND, 'w1 mu-brass') + screw(x + 3.5, BAND + 7, 1.6)
  const side = poly([[x1, top], [x1 + D, BACK], [x1 + D, HINGE], [x1, BAND]], 'w1 mu-amber') +
    line(x1, BAND + 3, x1 + D, HINGE + 3) + line(x1, top - 3, x1 + D, BACK - 3)
  const slit = poly([[x0, BAND], [x1, BAND], [x1 + D, HINGE], [x1 + D, BACK], [x1, top], [x0, top]], `if ns ${P}slit`)
  return slit + `<g class="${P}top" style="transform-origin:0 ${HINGE}px">${lidPanel()}</g>` +
    `<g class="${P}side" style="transform-origin:${x1 + D}px ${HINGE}px">${side}</g>` +
    `<g class="${P}band" style="transform-origin:0 ${BAND}px">${band}${clasp()}</g>`
}

function innerFace() {
  const x = FRONT.x0 + D, w = FRONT.x1 - FRONT.x0, h = 58, y = BACK - h
  let out = rect(x, y, w, h, 'w2 mu-wood', 2) + rect(x + 3, y + 3, w - 6, h - 6, 'w0') + rect(x + 6, y + 6, w - 12, h - 12, 'w1 pf')
  for (const cx of [x + 18, x + w - 18]) {
    out += rect(cx - 10, BACK - 4, 20, 6, 'w1 mu-brass', 1)
    for (const dx of [-7, -4, 4, 7]) out += line(cx + dx, BACK - 4, cx + dx, BACK + 2)
  }
  const st = { x0: x + 14, x1: x + w - 14, top: y + 23, gap: 3.4 }
  for (let i = 0; i < 5; i++) out += line(st.x0, st.top + i * st.gap, st.x1, st.top + i * st.gap, 'w0')
  TUNE.forEach((t, k) => { out += note(k % 4 === 3 ? 'h' : 'q', st.x0 + 14 + k * 15, st.top + 4 * st.gap - (t - 2) * st.gap / 4, .6) })
  out += line(st.x0 + 72, st.top, st.x0 + 72, st.top + 4 * st.gap, 'w0') + line(st.x1, st.top, st.x1, st.top + 4 * st.gap, 'w1')
  return `<g class="${P}inner" style="transform-box:view-box;transform-origin:0 ${BACK}px">${out}</g>`
}

function rising() {
  return TUNE.map((_, k) => `<g class="${P}n ${P}n${k}">${note((['e', 'q', 'e', 'q'] as const)[k % 4]!, 52 - (k % 3) * 4, 100, .7)}</g>`).join('')
}

export function musicBoxSvg({ words }: { words: BoxWords | null }) {
  const defs = `<defs>${shadowDef(`${P}sh`)}<clipPath id="${P}card"><rect x="68" y="130" width="104" height="36"/></clipPath>` +
    `<clipPath id="${P}side"><path d="M${FRONT.x1} ${FRONT.top}L${FRONT.x1 + D} ${FRONT.top - D}L${FRONT.x1 + D} ${FRONT.bottom - D}L${FRONT.x1} ${FRONT.bottom}Z"/></clipPath>` +
    `<clipPath id="${P}in"><path d="M${FRONT.x0} ${FRONT.top}L${FRONT.x1} ${FRONT.top}L${FRONT.x1 + D} ${FRONT.top - D}L${FRONT.x0 + D} ${FRONT.top - D}Z"/></clipPath>` +
    `<clipPath id="${P}cyl">${rect(CYL.x, CYL.y, CYL.w, CYL.h, '')}</clipPath></defs>`
  const ground = shadow(`${P}sh`, 130, 193, 110, 9) + [52, 188].map(x => shadow(`${P}sh`, x, 192, 20, 3)).join('')
  const body = cabinet() + inlay() + card(words) + interior() + innerFace() + lid()
  return `<svg class="mu mu-box" viewBox="0 0 260 220" role="img" aria-hidden="true">${defs}${ground}<g class="mu-hit">${body}</g>${rising()}</svg>`
}

/* ============================================================
   Motion · pin k reaches the comb at (k + 1) / N of the loop
   ============================================================ */
const OPEN = OPEN_MS / 1000, RISE = .4 * LOOP, CRACK = 8
const SIDE_ANGLE = r(Math.atan(CRACK / D) * 180 / Math.PI)
const BOX_VEL = [.56, .58, .54, .5, .44, .38, .44, .52]
const PLUCKS = TUNE.map((t, k) => ({ at: r(((k + 1) / TUNE.length * LOOP) % LOOP), dur: .95, part: `t${t}`, sound: { kind: 'reed' as const, tooth: t }, level: BOX_VEL[k]! }))
const PASS = cycle(r(Math.max(...PLUCKS.map(p => p.at)) + RISE))
const toothRules = TUNE.map((t, k) => `.iso-host[data-open] .mu-box .${P}t${t} { animation: ${P}pluck ${PASS.total}s ${r(OPEN + PLUCKS[k]!.at)}s linear infinite; }\n.iso-host[data-open] .mu-box .${P}n${k} { animation: ${P}up ${PASS.total}s ${r(OPEN + PLUCKS[k]!.at)}s cubic-bezier(.3,.6,.4,1) infinite; }`).join('\n')

/* Score · the pointer cracks the lid with a light knock. Open: the strip slides once (from 0.9 s) and each pin's pluck sounds its tooth, one pass of TUNE until the last note
   has risen, then the cylinder stops and rests; that first pass is the click's sound. Closing, the lid lands with a light knock and the tune fades */
export const MUSIC_BOX_SCORE: Score = {
  open: [],
  close: [{ at: .62, dur: .33, part: 'top', sound: { kind: 'noise', noise: 'box-close' }, level: .7 }],
  hoverIn: [{ at: .06, dur: .41, part: 'top', sound: { kind: 'noise', noise: 'box-open' }, level: .35 }],
  loops: [{ when: { open: true }, cycle: PASS, clock: { animation: `${P}slide`, target: `${P}pins`, delay: OPEN }, cues: [...PLUCKS].sort((a, b) => a.at - b.at) }],
  limit: 1.8,
}

export const MUSIC_BOX_CSS = `
${restFrames(`@keyframes ${P}slide { 0% { transform: translateY(0); } 100% { transform: translateY(${r(TUNE.length * SP)}px); } }`, LOOP, PASS)}
${restFrames(`@keyframes ${P}pluck { 0% { transform: none; } 2% { transform: rotate(-9deg); } 5% { transform: rotate(5deg); } 8% { transform: rotate(-3deg); } 11% { transform: rotate(1.4deg); } 14%, 100% { transform: none; } }`, LOOP, PASS)}
${restFrames(`@keyframes ${P}up { 0% { opacity: 0; transform: translate(0, 0); } 6% { opacity: 1; } 40% { opacity: 0; transform: translate(-18px, -60px); } 100% { opacity: 0; transform: translate(-18px, -60px); } }`, LOOP, PASS)}
.mu-box .mb-wire { stroke: var(--mu-gold); }
.mu-box .mb-key { transform: rotate(26deg); transition: transform 540ms cubic-bezier(.32,.72,0,1); }
.iso-host[data-open] .mu-box .mb-key { transform: rotate(206deg); transition-duration: ${OPEN_MS}ms; }
.mu-box .${P}n { opacity: 0; }
.mu-box .${P}slit { pointer-events: none; opacity: 0; transition: opacity 200ms; }
.iso-host[data-hover]:not([data-open]) .mu-box .${P}slit { opacity: 1; }
.mu-box .${P}stamp { opacity: .62; }
.mu-box .${P}top, .mu-box .${P}side, .mu-box .${P}band { transform: none; transform-box: view-box; transition: transform 380ms cubic-bezier(.32,.72,0,1) 460ms; }
.mu-box .${P}inner { transform: scaleY(0); transition: transform 460ms cubic-bezier(.32,.72,0,1); }
.iso-host[data-hover]:not([data-open]) .mu-box .${P}top { transform: translateY(0) scaleY(${1 - CRACK / D}); transition-delay: 0ms; }
.iso-host[data-hover]:not([data-open]) .mu-box .${P}side { transform: translateY(0) scaleY(1) skewY(${SIDE_ANGLE}deg); transition-delay: 0ms; }
.iso-host[data-hover]:not([data-open]) .mu-box .${P}band { transform: translateY(-${CRACK}px); transition-delay: 0ms; }
.iso-host[data-open] .mu-box .${P}top, .iso-host[data-open] .mu-box .${P}side { transform: translateY(${BACK - HINGE}px) scaleY(0); transition-delay: 0ms; }
.iso-host[data-open] .mu-box .${P}band { transform: translateY(${BACK - BAND}px) scaleY(0); transition-delay: 0ms; }
.iso-host[data-open] .mu-box .${P}inner { transform: scaleY(1); transition-delay: 360ms; }
.iso-host[data-open] .mu-box .${P}pins { animation: ${P}slide ${PASS.total}s ${ms(OPEN)}ms linear infinite; }
${toothRules}
`
