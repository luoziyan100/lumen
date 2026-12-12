/**
 * [INPUT]: 依赖 line.ts 的版画笔刷、horn.ts 的喇叭曲面与 cycle.ts 的乐句时序。
 * [OUTPUT]: gramophoneSvg、GRAMOPHONE_CSS、GRAMOPHONE_SCORE、GRAMOPHONE_ARM。
 * [POS]: 音乐套组的沉淀空态。唱盘与木箱共用斜投影，唱头逆变换保持直立。
 *        实体轮廓接收指针。放大窗复用唱头，引线与唱头一起移动。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 * [PROTOCOL]: Update this header on change, then check AGENTS.md
 */
import { circle, curve, dbl, ellipse, hatch, knurl, line, note, path, plate, r, rect, screw, shadow, shadowDef, ticks, type Pt } from './line.ts'
import { hornAt, hornSvg, type HornSpine } from './horn.ts'
import { cycle, restFrames } from './cycle.ts'
import type { Cue, Score } from './pitch.ts'

const P = 'gr-'
const DECK = { cx: 330, cy: 200, kx: .32, ky: .34, w: 100, d: 100, h: 118 }
const REC = { outer: 86, inner: 38, label: 26 }
const PIVOT = { x: 76, y: -76 }, ARM = 118
/** The arm angle (degrees, from +x about the pivot) that puts the needle on a groove of radius rho */
function armAngle(rho: number) {
  const dx = -PIVOT.x, dy = -PIVOT.y, dist = Math.hypot(dx, dy)
  const a = Math.acos((ARM * ARM + dist * dist - rho * rho) / (2 * ARM * dist))
  return (Math.atan2(dy, dx) - a) * 180 / Math.PI
}
export const GRAMOPHONE_ARM = { pivot: PIVOT, length: ARM, rest: armAngle(98), outer: armAngle(REC.outer - 2), inner: armAngle(REC.inner + 2), radius: REC }
const MATRIX = `matrix(1 0 ${-DECK.kx} ${DECK.ky} ${DECK.cx} ${DECK.cy})`
const UPRIGHT = `matrix(1 0 ${r(DECK.kx / DECK.ky)} ${r(1 / DECK.ky)} 0 0)`
const screenOf = (x: number, y: number): Pt => [DECK.cx + x - y * DECK.kx, DECK.cy + y * DECK.ky]
const pts = (list: Pt[]) => 'M' + list.map(p => `${r(p[0])} ${r(p[1])}`).join('L') + 'Z'

/* ============================================================
   胡桃木箱 · 正面的木纹沿水平方向起伏，背光面用密排线
   ============================================================ */
function frontPanel(cx: number, cy: number) {
  let wood = rect(-78, -38, 156, 76, 'w1 gr-wood') + rect(-74, -34, 148, 68, 'w0')
  for (let i = -10; i <= 10; i++) {
    const y = i * 3, wave = r(2.5 * Math.cos(i * .7))
    wood += path(`M-71 ${y}q20 ${wave} 38 0t43 0t61 0`, 'w0 gr-grain')
  }
  for (const x of [-1, 1]) for (const y of [-1, 1]) {
    wood += `<g transform="scale(${x} ${y})">` + screw(69, 29, 1.7, 36) +
      path('M57 30H49M62 30Q62 22 70 22V15M54 26Q60 26 66 17', 'w1 gr-inlay') + '</g>'
  }
  const plaque = plate(0, 0, 'GRAMMOFONO · III', 7.4)
  return `<g transform="translate(${cx} ${cy})">${wood}<g class="gr-plate">${plaque}</g></g>`
}

function cabinetFront(x: number, y: number, w: number, h: number) {
  let out = rect(x, y, w, h, 'w2 gr-wood')
  for (const post of [x + 5, x + w - 15]) {
    out += rect(post, y + 11, 10, h - 23, 'w1 pf')
    for (const dx of [2, 4, 7]) out += line(post + dx, y + 15, post + dx, y + h - 16, 'w0')
    for (const cap of [y + 10, y + h - 14]) out += rect(post - 1, cap, 12, 4, 'w1 gr-brass', .8)
  }
  for (const edge of [y, y + h - 11]) {
    out += rect(x, edge, w, 11, 'w1 pf') + rect(x, edge + 3, w, 4, 'w0 gr-bevel')
    out += line(x, edge + 9, x + w, edge + 9, 'w0')
  }
  return out + frontPanel(x + w / 2, y + h / 2)
}

function cabinetSide(front: Pt, back: Pt, height: number) {
  const [x, y] = front, dx = back[0] - x, dy = back[1] - y
  const point = (u: number, v: number): Pt => [x + dx * u, y + dy * u + v]
  const panel = (u: number, v: number) => pts([point(u, v), point(1 - u, v), point(1 - u, height - v), point(u, height - v)])
  const face = panel(0, 0)
  return `<clipPath id="${P}side"><path d="${face}"/></clipPath>` + path(face, 'w2 gr-bevel') +
    hatch(`${P}side`, [x, back[1], dx, height - dy], 90, 2.3, 'w0 gr-grain') +
    path(panel(.12, 13), 'w1') + path(panel(.18, 18), 'w0') +
    line(x, y + 7, ...point(1, 7), 'w1') + line(x, y + height - 8, ...point(1, height - 8), 'w1')
}

function plinth(left: number, right: number, rear: Pt, bottom: number) {
  const x = right + 6, back = rear[0] + 6, y = rear[1] + DECK.h
  let out = path(pts([[left - 6, bottom], [x, bottom], [back, y], [back, y + 8], [x, bottom + 8], [left - 6, bottom + 8]]), 'w2 gr-bevel')
  out += line(x, bottom, x, bottom + 8, 'w1') + line(left - 6, bottom + 4, x, bottom + 4, 'w0')
  for (const cx of [left + 10, right - 10]) {
    out += path(`M${cx - 10} ${bottom + 8}h20l-3 7h-14Z`, 'w1 gr-brass') + line(cx - 8, bottom + 13, cx + 8, bottom + 13)
  }
  return out
}

function cabinet() {
  const { w, d, h } = DECK
  const fl = screenOf(-w, d), fr = screenOf(w, d), br = screenOf(w, -d)
  const bottom = fl[1] + h
  const lip = (t: number) => pts([screenOf(-w - t, d + t), screenOf(-w - t, -d - t), screenOf(w + t, -d - t), screenOf(w + t, d + t)])
  const deck = path(lip(4), 'w2 pf') + path(lip(0), 'w1') + path(lip(-5), 'w0')
  const edge = curve(screenOf(-w - 4, d + 4), [['L', screenOf(w + 4, d + 4)]])
  return cabinetSide(fr, br, h) + cabinetFront(fl[0], fl[1], w * 2, h) + plinth(fl[0], fr[0], br, bottom) +
    deck + ticks(edge.every(2.2), 3, 'w0', 1.6, .3) + crank(fr, br, bottom)
}

/* The winding crank on the right face: a shaft out of the face, a crank arm down, a turned wooden handle; all in double lines */
function crank(fr: Pt, br: Pt, bottom: number) {
  const sx = (fr[0] + br[0]) / 2, sy = (fr[1] + br[1]) / 2 + (bottom - fr[1]) * .5, ex = sx + 22, ay = sy + 26
  let out = path(`M${r(sx - 4)} ${r(sy - 5)}L${r(sx + 2)} ${r(sy - 7)}L${r(sx + 2)} ${r(sy + 5)}L${r(sx - 4)} ${r(sy + 7)}Z`, 'w1 pf')
  out += dbl(`M${r(sx + 2)} ${r(sy)}L${r(ex)} ${r(sy)}`, 3.4, .3) + circle(ex, sy, 3.6, 'w1 gr-brass') + circle(ex, sy, 1.2, 'w0')
  out += dbl(`M${r(ex)} ${r(sy + 2)}L${r(ex)} ${r(ay)}`, 3.6, .3) + circle(ex, ay, 2.8, 'w1 gr-brass')
  const hx = ex + 3
  out += path(`M${hx} ${ay - 1.6}C${hx + 4} ${ay - 2} ${hx + 6} ${ay - 4.6} ${hx + 11} ${ay - 4.4}C${hx + 16} ${ay - 4.2} ${hx + 19} ${ay - 2.8} ${hx + 20} ${ay - 1.6}L${hx + 20} ${ay + 1.6}C${hx + 19} ${ay + 2.8} ${hx + 16} ${ay + 4.2} ${hx + 11} ${ay + 4.4}C${hx + 6} ${ay + 4.6} ${hx + 4} ${ay + 2} ${hx} ${ay + 1.6}Z`, 'w1 gr-wood')
  for (let x = hx + 6; x < hx + 19; x += 1.6) out += line(x, ay - 2.8, x + .8, ay + 2.8, 'w0')
  out += line(hx + 4.6, ay - 2.6, hx + 4.6, ay + 2.6, 'w0') + circle(hx + 20.8, ay, 1, 'w1 pf')
  return out
}

/* ============================================================
   唱片 · 沟槽和唱标随盘转动，反光停在光源一侧
   ============================================================ */
function record() {
  const rim = circle(0, 0, REC.outer + 6, 'w1 pf') + knurl(0, 0, REC.outer + 6, 90, 2.2)
  let disc = circle(0, 0, REC.outer, 'w2 gr-shellac')
  for (let g = REC.inner; g < REC.outer; g += 2) disc += circle(0, 0, g, g % 8 ? 'w0 gr-groove' : 'w1 gr-groove')
  const reflection = path('M-75 -36A83 83 0 0 1 -50 -66L-21 -26L-30 -14Z M75 36A83 83 0 0 1 50 66L21 26L30 14Z', 'pf ns gr-glint')
  const label = circle(0, 0, REC.label, 'w1 gr-brass') + circle(0, 0, REC.label - 3, 'w0') +
    '<text y="-5" font-size="9" letter-spacing="1" text-anchor="middle">LUMEN</text>' +
    '<text y="13" font-size="6" letter-spacing="1" text-anchor="middle">78 RPM</text>' + circle(0, 0, 2.4, 'w1 pf')
  return rim + disc + reflection + `<g class="${P}spin">${label}</g>`
}

/* 唱针尖是局部原点。放大窗和唱臂共用同一块振膜。 */
const HEAD_HEIGHT = 15
function soundbox() {
  const y = -HEAD_HEIGHT
  let head = circle(0, y, 10.5, 'w1 gr-brass') + circle(0, y, 8.6, 'w0 pf')
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4 + .2
    head += circle(Math.cos(a) * 9.55, y + Math.sin(a) * 9.55, .45, 'if ns')
  }
  for (const radius of [7, 5.6, 4.2, 2.8]) head += circle(0, y, radius, 'w0')
  return head + circle(0, y, 1.2, 'w0 gr-brass') + dbl('M0 -14V-4', .85) +
    rect(-1.7, -5.4, 3.4, 3, 'w1 gr-brass') + path('M-.45 -2.4H.45L0 0Z', 'w0 if')
}

function arm() {
  const rest = GRAMOPHONE_ARM.rest * Math.PI / 180
  const restPost = circle(PIVOT.x + Math.cos(rest) * ARM, PIVOT.y + Math.sin(rest) * ARM, 4.4, 'w1 pf')
  let a = path(`M0 -6L${ARM} -3.8L${ARM} 3.8L0 6Z`, 'w1 gr-brass') + line(4, 0, ARM - 10, 0, 'w0')
  for (let x = 12; x < ARM - 14; x += 10) a += line(x, -4.2 + x / ARM * 1.8, x, 4.2 - x / ARM * 1.8, 'w0')
  // 唱臂与振膜中心等高。逆投影之后只下移唱头，让针尖落回唱片平面。
  a += `<g transform="translate(${ARM} 0)"><g class="${P}sb"><g transform="${UPRIGHT} translate(0 ${HEAD_HEIGHT})">${soundbox()}${leader()}</g></g></g>`
  const hinge = circle(PIVOT.x, PIVOT.y, 9, 'w1 gr-brass') + knurl(PIVOT.x, PIVOT.y, 9, 28, 1.6)
  const lever = `<g transform="translate(${PIVOT.x} ${PIVOT.y})"><g class="${P}arm">${a}</g></g>`
  return `<g transform="${MATRIX}">${restPost}</g><g transform="translate(0 -${HEAD_HEIGHT}) ${MATRIX}">${lever}${hinge}</g>`
}

/* ============================================================
   Horn, swivel and bracket
   ============================================================ */
const SWIVEL = (() => { const p = screenOf(PIVOT.x, PIVOT.y); return { base: p, elbow: [p[0], p[1] - 20] as Pt } })()
const SPINE: HornSpine = { from: SWIVEL.elbow, mouth: [207, 103, -165], axis: [-.68, -.35, -.65], rise: 72, reach: 111 }
const CRADLE = (() => { const { p, radius } = hornAt(SPINE, .5); return { x: p[0], y: p[1], r: radius + 1.6 } })()

function swivel() {
  const [bx, by] = SWIVEL.base, [ex, ey] = SWIVEL.elbow
  return path(`M${r(bx - 7)} ${r(by)}L${r(ex - 4.4)} ${r(ey)}L${r(ex + 4.4)} ${r(ey)}L${r(bx + 7)} ${r(by)}Z`, 'w1 pf') + line(bx - 5, by - 6, bx + 5, by - 6, 'w0') + line(bx - 4, by - 12, bx + 4, by - 12, 'w0') + ellipse(ex, ey, 5.4, 2, 'w1 pf')
}

function bracket() {
  const foot = screenOf(CRADLE.x - DECK.cx + DECK.kx * -DECK.d, -DECK.d), { x: cx, y: cy, r: cr } = CRADLE
  let out = path(pts([[foot[0] - 7, foot[1] + 2], [foot[0] + 7, foot[1] + 2], [foot[0] + 5, foot[1] - 4], [foot[0] - 5, foot[1] - 4]]), 'w1 pf')
  out += dbl(`M${r(foot[0])} ${r(foot[1] - 4)}L${r(cx)} ${r(cy + cr + 3)}`, 3.2, .3)
  out += path(`M${r(cx - cr)} ${r(cy)}A${r(cr)} ${r(cr)} 0 0 0 ${r(cx + cr)} ${r(cy)}`, 'w2') + path(`M${r(cx - cr - 1.6)} ${r(cy)}A${r(cr + 1.6)} ${r(cr + 1.6)} 0 0 0 ${r(cx + cr + 1.6)} ${r(cy)}`, 'w0')
  return out + rect(cx - cr - 3, cy - 1.4, 3, 2.8, 'w1 pf') + rect(cx + cr, cy - 1.4, 3, 2.8, 'w1 pf') + screw(cx, cy + cr + 1.2, 1.4, 20)
}

/* ============================================================
   放大窗 · 标圈在唱头坐标系内，连接线末端藏在固定镜片背后
   ============================================================ */
function leader() {
  return `<g class="gr-detail">${circle(0, -HEAD_HEIGHT, 16, 'w1 gr-guide')}${line(14.1, -22.5, 174, -108, 'w1 gr-guide')}</g>`
}

function lens() {
  const radius = 53
  let grooves = ''
  for (let y = 35; y < radius; y += 2.6) grooves += line(-radius, y, radius, y + 2, 'w0')
  const inside = dbl('M58 -34L19 -24', 8, .55, 'gr-strap') + grooves + `<g transform="translate(0 36) scale(3)">${soundbox()}</g>`
  return `<g class="gr-detail" transform="translate(548 110)">
    <clipPath id="gr-glass">${circle(0, 0, radius)}</clipPath>
    ${circle(0, 0, radius + 3, 'w0 pf')}${circle(0, 0, radius, 'w1')}
    <g clip-path="url(#gr-glass)">${inside}</g>
  </g>`
}

function rising() {
  return (['e', 'q', 'b', 'h', 'e'] as const).map((kind, i) => `<g class="${P}n" style="animation-delay:${r(i * .64)}s">${note(kind, 120 - (i % 2) * 10, 112 + (i % 3) * 14, .95)}</g>`).join('')
}

function ground() {
  const id = `${P}sh`, y = DECK.cy + DECK.d * DECK.ky + DECK.h + 15
  const feet = [-1, 1].map(sign => shadow(id, DECK.cx - DECK.d * DECK.kx + sign * (DECK.w - 10), y, 31, 3.5))
  return `<defs>${shadowDef(id)}</defs><g class="gr-ground">${shadow(id, 318, y, 181, 14)}${feet.join('')}</g>`
}

export function gramophoneSvg() {
  const body = cabinet() + `<g transform="${MATRIX}">${record()}</g>` + swivel() + hornSvg(SPINE) +
    bracket() + arm()
  return `<svg class="mu mu-gramophone" viewBox="0 0 640 400" role="img" aria-hidden="true">
    <g transform="translate(320 198) scale(.9) translate(-310 -198)">
      ${ground()}<g class="gr-body">${body}</g>${lens()}${rising()}
    </g>
  </svg>`
}

/* ============================================================
   Click score · the needle is already down (hover dropped it), so a click adds only the needle's scrape in the groove while the arm walks in; the record's loop plays on.
   Closing lifts the needle. The loop's line is the record's own tune (D major, made here), played on the piano through the horn's band, a slow pedalled waltz
   ============================================================ */
const WALK = 1.4
const LINE: [number, number, number, number][] = [
  [2, .55, 1.45, .44], [4, 1.45, 1.4, .5], [5, 2.2, 1.35, .48],
  [4, 2.95, 1.45, .44], [2, 3.85, 1.35, .4], [1, 4.55, 1.25, .36], [0, 5.2, 1.2, .32],
]
/* The record's cycle · four turns (6.4 s, the hover notes rise within it) with warm vinyl crackle and a slow pedalled waltz phrase through the horn, then the record rests */
const TURN = 1.6, PASS = cycle(4 * TURN)
const SIDE: Cue[] = [
  { at: .3, dur: r(PASS.run - .3), part: 'spin', sound: { kind: 'noise', noise: 'crackle' }, level: .22 },
  ...LINE.map(([degree, at, dur, level]) => ({ at, dur, part: 'spin', sound: { kind: 'phono' as const, degree }, level })),
]
const SIDE_LOOP = { cycle: PASS, clock: { animation: `${P}turn`, target: `${P}spin`, delay: 0 }, cues: SIDE }
export const GRAMOPHONE_SCORE: Score = {
  open: [{ at: 0, dur: WALK, part: 'arm', sound: { kind: 'noise', noise: 'needle-groove' }, level: .5 }],
  close: [{ at: 0, dur: .3, part: 'sb', sound: { kind: 'noise', noise: 'needle-lift' }, level: .6 }],
  hoverIn: [{ at: .3, dur: .36, part: 'sb', sound: { kind: 'noise', noise: 'needle-drop' }, level: .6 }],
  loops: [{ when: { open: true }, ...SIDE_LOOP }, { when: { hover: true }, ...SIDE_LOOP }],
  limit: 1.8,
}

export const GRAMOPHONE_CSS = `
${restFrames(`@keyframes ${P}turn { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }`, TURN, PASS, 4)}
${restFrames(`@keyframes ${P}up { 0% { opacity: 0; transform: translate(0, 0); } 10% { opacity: 1; } 60% { opacity: .8; } 80%, 100% { opacity: 0; transform: translate(-56px, -60px); } }`, 3.2, PASS)}
.iso-host:has(> .mu-gramophone) { pointer-events: none; }
.mu-gramophone {
  --gr-gold: var(--warning, #a77834);
  --gr-brass: color-mix(in srgb, var(--gr-gold) 40%, var(--pap));
  --gr-timber: color-mix(in srgb, var(--gr-gold) 9%, var(--pap));
}
.mu-gramophone .gr-body { pointer-events: visiblePainted; }
.mu-gramophone .gr-ground ellipse { fill: url(#gr-sh); }
.mu-gramophone .gr-wood { fill: var(--gr-timber); }
.mu-gramophone .gr-bevel { fill: color-mix(in srgb, var(--ink) 13%, var(--gr-timber)); }
.mu-gramophone .gr-grain { stroke-opacity: .54; }
.mu-gramophone .gr-brass, .mu-gramophone .gr-plate .pf { fill: var(--gr-brass); }
.mu-gramophone .gr-inlay { stroke: var(--gr-gold); }
.mu-gramophone .gr-strap { stroke: var(--gr-brass); }
.mu-gramophone .gr-throat { fill: light-dark(var(--ink), var(--pap)); }
.mu-gramophone .gr-shellac { fill: light-dark(color-mix(in srgb, var(--ink) 71%, var(--pap)), color-mix(in srgb, var(--ink) 15%, var(--pap))); }
.mu-gramophone .gr-groove { stroke: light-dark(var(--pap), var(--ink)); stroke-opacity: .52; }
.mu-gramophone .gr-glint { fill: light-dark(var(--pap), var(--ink)); opacity: .15; }
.mu-gramophone .gr-guide { stroke-dasharray: 2.8 2; stroke-opacity: .9; }
.mu-gramophone .gr-detail { pointer-events: none; opacity: 0; transition: opacity 160ms ease; }
.iso-host[data-hover] .mu-gramophone .gr-detail { opacity: 1; transition: opacity 320ms ease 180ms; }
.mu-gramophone .${P}n { opacity: 0; }
.mu-gramophone .${P}arm { transform: rotate(${r(GRAMOPHONE_ARM.rest)}deg); transition: transform 900ms cubic-bezier(.32,.72,0,1); }
.mu-gramophone .${P}sb { transform: rotate(${r(-GRAMOPHONE_ARM.rest)}deg); transition: transform 900ms cubic-bezier(.32,.72,0,1); }
.iso-host[data-hover] .mu-gramophone .${P}arm { transform: rotate(${r(GRAMOPHONE_ARM.outer)}deg); }
.iso-host[data-hover] .mu-gramophone .${P}sb { transform: rotate(${r(-GRAMOPHONE_ARM.outer)}deg); }
.iso-host[data-open] .mu-gramophone .${P}arm { transform: rotate(${r(GRAMOPHONE_ARM.inner)}deg); transition: transform ${WALK}s cubic-bezier(.45,.05,.35,1); }
.iso-host[data-open] .mu-gramophone .${P}sb { transform: rotate(${r(-GRAMOPHONE_ARM.inner)}deg); transition: transform ${WALK}s cubic-bezier(.45,.05,.35,1); }
.iso-host[data-hover] .mu-gramophone .${P}spin, .iso-host[data-open] .mu-gramophone .${P}spin { animation: ${P}turn ${PASS.total}s linear infinite; }
.iso-host[data-hover] .mu-gramophone .${P}n { animation: ${P}up ${PASS.total}s cubic-bezier(.3,.6,.4,1) infinite; }
`
