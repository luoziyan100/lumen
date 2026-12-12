/**
 * [INPUT]: bowed.ts 提供木制琴身、琴码与弓。line.ts 提供放大窗，cycle.ts 和 pitch.ts 定义乐句与节拍。
 * [OUTPUT]: violinSvg 和 VIOLIN_CSS 绘制可视化空态。VIOLIN_SCORE 与 VIOLIN_STRINGS 提供拨弦和运弓参数。
 * [POS]: 琴身与弓绕同一触弦点斜放。悬停时放大琴码，点击时移弓拨弦。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 * [PROTOCOL]: Update this header on change, then check AGENTS.md
 */
import { bow, bowedBody } from './bowed.ts'
import { detail, note, r, riseFrames, shadow, shadowDef } from './line.ts'
import { cycle, restFrames } from './cycle.ts'
import { ms, type Score } from './pitch.ts'

const P = 'vn-'
const LEN = 222, BOW = 356, TILT = 40
const CONTACT = { x: 302, y: 230 }
export const VIOLIN_STRINGS = 4

const V = bowedBody({ prefix: P, cx: 0, top: 0, len: LEN, chinrest: true, label: 'VIOLINO · VII' })

/* ---- use 的副本在独立样式树内，琴面自带 mu 作用域。取样圈跟随琴身转角。 ---- */
function detailA() {
  const y = V.y(.606), angle = TILT * Math.PI / 180
  const win = { x: 536, y: 221, r: 76 }
  const mark = {
    x: CONTACT.x - (y - V.contact) * Math.sin(angle),
    y: CONTACT.y + (y - V.contact) * Math.cos(angle),
    r: win.r / 3,
  }
  const closeup = `<use href="#${P}face" transform="translate(${win.x} ${win.y}) rotate(${TILT}) scale(3) translate(0 ${-y})"/>`
  return detail(`${P}da`, mark, win, closeup)
}

/* ---- 音符避开琴颈和右侧特写，沿弓尖上方留白散开 ---- */
function rising() {
  const kinds = ['e', 'q', 'b', 'e', 'h'] as const
  return kinds.map((kind, i) => `<g class="${P}rise" style="animation-delay:${r(i * .62)}s">${note(kind, 238 + (i * 19) % 52, 169 - (i % 2) * 12, .95)}</g>`).join('')
}

function chord() {
  return `<g class="${P}chord">${note('q', 242, 196)}${note('q', 250, 190)}${note('q', 258, 184)}${note('q', 266, 178)}</g>`
}

export function violinSvg() {
  const face = `<g transform="rotate(${TILT}) translate(0 ${-V.contact})"><g class="mu" id="${P}face">${V.markup}</g></g>`
  const stick = `<g class="${P}bow"><g transform="translate(${-BOW / 2} 0)"><g class="${P}bowi">${bow(BOW, P)}</g></g></g>`
  return `<svg class="mu mu-violin" viewBox="0 0 640 400" role="img" aria-hidden="true">
    <defs>${V.defs}${shadowDef(`${P}sh`)}</defs>
    ${shadow(`${P}sh`, 259, 342, 107, 10)}
    <g class="mu-hit" transform="translate(${CONTACT.x} ${CONTACT.y})">${face}${stick}</g>
    ${detailA()}${rising()}${chord()}
  </svg>`
}

/* ---- 运弓按 D 大调分两次往返。拨弦按 G、D、A、E 分别触发。 ---- */
const STROKE = 1.4, HUM = .12, PASS = cycle(4 * STROKE)
const BOW_PHRASE: [number, number][] = [[0, .48], [2, .56], [4, .52], [2, .4]]
const PIZZ_VEL = [.52, .58, .64, .56]
export const VIOLIN_SCORE: Score = {
  open: [0, 1, 2, 3].map(i => ({ at: i * .09, dur: .8, part: `s${i}`, sound: { kind: 'pizz' as const, string: i }, level: PIZZ_VEL[i]! })),
  close: [],
  hoverIn: [],
  loops: [{ when: { hover: true, open: false }, cycle: PASS, clock: { animation: `${P}stroke`, target: `${P}bowi`, delay: 0 }, cues: BOW_PHRASE.map(([degree, level], k) => ({ at: r(k * STROKE), dur: STROKE, part: 'bowi', sound: { kind: 'bow' as const, instrument: 'violin' as const, degree }, level })) }],
  limit: 1.8,
}
const pluck = (i: number) => `.iso-host[data-open] .mu-violin .${P}s${i} { animation: ${P}pluck 900ms ${ms(VIOLIN_SCORE.open[i]!.at)}ms ease-out 1 both; }`

export const VIOLIN_CSS = `
${restFrames(`@keyframes ${P}hum { 0%, 100% { transform: none; } 25% { transform: translateX(.45px); } 75% { transform: translateX(-.45px); } }`, HUM, PASS, Math.floor(PASS.run / HUM))}
${restFrames(`@keyframes ${P}stroke { 0% { transform: translateX(-44px); animation-timing-function: ease-in-out; } 50% { transform: translateX(44px); animation-timing-function: ease-in-out; } 100% { transform: translateX(-44px); } }`, 2 * STROKE, PASS, 2)}
@keyframes ${P}pluck { 0% { transform: none; } 8% { transform: translateX(1.4px); } 18% { transform: translateX(-1.1px); } 30% { transform: translateX(.8px); } 44% { transform: translateX(-.5px); } 60% { transform: translateX(.25px); } 80%, 100% { transform: none; } }
${restFrames(riseFrames(`${P}up`, -65, -110, 70), 3.1, PASS)}
@keyframes ${P}chord-up { 0% { opacity: 0; transform: translate(0, 0); } 12% { opacity: 1; } 70% { opacity: .85; } 100% { opacity: 0; transform: translate(-64px, -120px); } }
.mu-violin .${P}rise, .mu-violin .${P}chord { opacity: 0; }
.mu-violin .${P}bow { transform: rotate(${TILT - 9}deg); transition: transform 800ms cubic-bezier(.32,.72,0,1); }
.iso-host[data-open] .mu-violin .${P}bow { transform: translate(104px, -17px) rotate(${TILT - 90}deg); }
.iso-host[data-hover]:not([data-open]) .mu-violin .${P}bowi { animation: ${P}stroke ${PASS.total}s linear infinite; }
.iso-host[data-hover]:not([data-open]) .mu-violin .${P}s { animation: ${P}hum ${PASS.total}s linear infinite; }
.iso-host[data-hover]:not([data-open]) .mu-violin .${P}rise { animation: ${P}up ${PASS.total}s cubic-bezier(.3,.6,.4,1) infinite; }
${[0, 1, 2, 3].map(pluck).join('\n')}
.iso-host[data-open] .mu-violin .${P}chord { animation: ${P}chord-up 1.2s 150ms cubic-bezier(.3,.6,.4,1) 1 both; }
`
