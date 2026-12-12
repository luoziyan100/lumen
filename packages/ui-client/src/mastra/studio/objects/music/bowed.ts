/**
 * [INPUT]: 依赖 line.ts 的曲线采样、刻线与木色，依赖 iso.ts 转义铭文。
 * [OUTPUT]: bowedBody 输出共鸣箱、四弦与运弓坐标。bow 沿正 X 轴绘制弓杆，弓毛贴在 Y 零线上。
 * [POS]: 小提琴与大提琴共用一副归一化轮廓。琴码和音孔对齐，拉弦板承载各自的铭文。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 * [PROTOCOL]: Update this header on change, then check AGENTS.md
 */
import { escapeXml } from '../iso.ts'
import { circle, curve, ellipse, hatch, inset, line, path, r, rect, ticks, type Pt, type Seg } from './line.ts'

/* ---- 琴箱右半边：琴肩 y=0，琴尾 y=1，沿中线镜像 ---- */
const HALF: Seg[] = [
  ['C', [.12, 0], [.236, .06], [.236, .2]],
  ['C', [.236, .29], [.205, .33], [.2, .352]],
  ['L', [.222, .37]],
  ['L', [.19, .385]],
  ['C', [.16, .41], [.155, .45], [.157, .5]],
  ['C', [.158, .55], [.165, .6], [.198, .618]],
  ['L', [.23, .626]],
  ['L', [.222, .646]],
  ['C', [.27, .68], [.292, .72], [.292, .78]],
  ['C', [.292, .9], [.17, 1], [0, 1]],
]
const NUT = -.37, FB_END = .4, BRIDGE = .55, TAIL_TOP = .7, TAIL_END = .93
const AT_NUT = [-.023, -.0077, .0077, .023], AT_BRIDGE = [-.048, -.016, .016, .048], AT_TAIL = [-.032, -.011, .011, .032]
const PEGS: [number, number][] = [[-1, -.41], [1, -.44], [-1, -.48], [1, -.51]]

export interface BowedSpec { prefix: string; cx: number; top: number; len: number; label: string; chinrest?: boolean; endpin?: number }

/* ---- 面板：顺纹随拱面略弯，每一道纹理都截在同一圈镶线里 ---- */
function spruce({ prefix, cx, top, len }: BowedSpec) {
  const ribs = []
  for (let i = -23; i <= 23; i++) {
    const x = r(cx + (i + .16 * Math.sin(i * 5)) * len / 76)
    const arch = r((x - cx) * .055)
    const d = `M${x} ${top}q${arch} ${len * .22} 0 ${len * .5}t0 ${len * .5}`
    ribs.push(path(d, 'w0 mu-grain', i % 4 ? 'opacity:.56' : ''))
  }
  return `<g clip-path="url(#${prefix}body)">${ribs.join('')}</g>`
}

function varnish(id: string) {
  return `<linearGradient id="${id}"><stop stop-color="var(--mu-brass)"/>
    <stop offset=".35" stop-color="var(--mu-wood)"/>
    <stop offset=".61" stop-color="var(--mu-amber)"/>
    <stop offset="1" stop-color="var(--mu-brass)"/></linearGradient>`
}

/* ---- 琴码：琴弦越过弧冠，双脚落在音孔切口连线上 ---- */
function mapleBridge(cx: number, y: number, len: number) {
  const feet = [-13, 7].map(x => rect(x, 2, 6, 1.9, 'w1 mu-amber', .3))
  const crown = path('M-14 0 Q0 -4.6 14 0 L13 2.8 H7 Q0 .3 -7 2.8 H-13Z', 'w1 pf')
  const edge = path('M-13.5 .9 Q0 -3.6 13.5 .9', 'w0')
  const heart = path('M0 1 C-3 -.8 -.6 -1.6 0 -.7 C.6 -1.6 3 -.8 0 1Z', 'if ns')
  return `<g transform="translate(${cx} ${y}) scale(${len / 160})">${feet.join('')}${crown}${edge}${heart}</g>`
}

export function bowedBody(spec: BowedSpec) {
  const { prefix: P, cx, top, len } = spec
  const u = (x: number, y: number): Pt => [cx + x * len, top + y * len]
  const k = len / 160

  const mirror = (segs: Seg[]): Seg[] => {
    const pts: Pt[] = [[0, 0]]
    for (const s of segs) pts.push(s[0] === 'L' ? s[1] : s[3])
    const out: Seg[] = []
    for (let i = segs.length - 1; i >= 0; i--) {
      const s = segs[i]!, to = pts[i]!
      out.push(s[0] === 'L' ? ['L', [-to[0], to[1]]] : ['C', [-s[2][0], s[2][1]], [-s[1][0], s[1][1]], [-to[0], to[1]]])
    }
    return out
  }
  const scale = (s: Seg): Seg => s[0] === 'L' ? ['L', u(...s[1])] : ['C', u(...s[1]), u(...s[2]), u(...s[3])]
  const OUT = curve(u(0, 0), [...HALF, ...mirror(HALF)].map(scale), true)

  const stringX = (i: number, y: number) => {
    if (y <= BRIDGE) { const t = (y - NUT) / (BRIDGE - NUT); return cx + (AT_NUT[i]! + (AT_BRIDGE[i]! - AT_NUT[i]!) * t) * len }
    const t = (y - BRIDGE) / (TAIL_TOP + .025 - BRIDGE)
    return cx + (AT_BRIDGE[i]! + (AT_TAIL[i]! - AT_BRIDGE[i]!) * t) * len
  }

  /* ---- 侧板与琴面 ---- */
  let body = `<g transform="translate(${k} ${2.3 * k})">${path(OUT.d, 'w1 mu-amber')}</g>`
  body += path(OUT.d, 'w2', `fill:url(#${P}varnish)`) + spruce(spec)
  body += inset(OUT.d, `${P}body`, [2.2 * k, 3.4 * k, 4 * k])
  body += `<g clip-path="url(#${P}body)">${ticks(OUT.every(1.5 * k), -1.9 * k, 'w0', -1.3 * k, -.2 * k)}</g>`
  const shade = OUT.every(2 * k).filter(s => s.p[0] > cx + .12 * len)
  body += `<g clip-path="url(#${P}body)">${ticks(shade, -4.2 * k, 'w0', -2.6 * k, -4.6 * k)}</g>`

  /* ---- 音孔 ---- */
  const eyes: Pt[] = []
  let fholes = ''
  const W_MAX = .0065 * len, EYE_UP = .007 * len, EYE_LO = .009 * len
  for (const side of [1, -1]) {
    const up = u(side * .068, .442), lo = u(side * .129, .662)
    eyes.push(up, lo)
    const c = curve([up[0] + side * EYE_UP * .7, up[1] + EYE_UP * .7], [
      ['C', u(side * .144, .49), u(side * .069, .615), [lo[0] - side * EYE_LO * .7, lo[1] - EYE_LO * .7]],
    ])
    const left: Pt[] = [], right: Pt[] = []
    for (let i = 0; i <= 32; i++) {
      const q = c.at(c.length * i / 32), w = .25 + W_MAX * Math.pow(Math.sin(Math.PI * i / 32), .9)
      left.push([q.p[0] + q.n[0] * w, q.p[1] + q.n[1] * w]); right.push([q.p[0] - q.n[0] * w, q.p[1] - q.n[1] * w])
    }
    fholes += path('M' + [...left, ...right.reverse()].map(p => `${r(p[0])} ${r(p[1])}`).join('L') + 'Z', 'if ns')
    fholes += circle(...up, EYE_UP, 'if ns') + circle(...up, EYE_UP + .7, 'w0') + circle(...lo, EYE_LO, 'if ns') + circle(...lo, EYE_LO + .7, 'w0')
    const mid = c.at(c.length / 2), tx = -mid.n[1], ty = mid.n[0], half = .004 * len, reach = W_MAX + .011 * len
    for (const dir of [1, -1]) {
      const base = (k: number): Pt => [mid.p[0] + tx * k * half + mid.n[0] * dir * W_MAX * .8, mid.p[1] + ty * k * half + mid.n[1] * dir * W_MAX * .8]
      const apex: Pt = [mid.p[0] + mid.n[0] * dir * reach - tx * half * .4, mid.p[1] + mid.n[1] * dir * reach - ty * half * .4]
      fholes += path(`M${r(base(-1)[0])} ${r(base(-1)[1])}L${r(apex[0])} ${r(apex[1])}L${r(base(1)[0])} ${r(base(1)[1])}Z`, 'if ns')
    }
  }

  /* ---- 指板、弦轴与卷头 ---- */
  const fb = `M${u(-.034, NUT).join(' ')}L${u(.034, NUT).join(' ')}L${u(.06, FB_END).join(' ')}C${u(.04, FB_END + .022).join(' ')} ${u(-.04, FB_END + .022).join(' ')} ${u(-.06, FB_END).join(' ')}Z`
  let neck = circle(...u(0, 0), .036 * len, 'w1 mu-wood')
  neck += `<path d="${fb}" class="w1 mu-ebony"/>` + inset(fb, `${P}fb`, [.65 * k])
  const box = `M${u(-.037, NUT).join(' ')}L${u(-.031, -.53).join(' ')}L${u(.031, -.53).join(' ')}L${u(.037, NUT).join(' ')}Z`
  neck += `<path d="${box}" class="w1 mu-amber"/>` + rect(...u(-.017, -.515), .034 * len, .14 * len, 'w0 pf') + hatch(`${P}pb`, [cx - .02 * len, top - .52 * len, .04 * len, .15 * len], -50, 1.4 * k)
  neck += rect(...u(-.037, NUT - .006), .074 * len, .012 * len, 'w1 mu-brass')
  for (const [side, y] of PEGS) {
    const a = u(side * .037, y), b = u(side * .12, y)
    neck += line(a[0], a[1], b[0], b[1], 'w2') + line(a[0], a[1] - .6, b[0], b[1] - .6, 'w0 pw')
    neck += ellipse(...u(side * .052, y), .006 * len, .014 * len, 'w1 mu-brass') + line(...u(side * .06, y - .013), ...u(side * .06, y + .013), 'w0')
    neck += ellipse(...u(side * .118, y), .03 * len, .021 * len, 'w1 mu-ebony') + ellipse(...u(side * .118, y), .018 * len, .011 * len, 'w0 pw') + circle(...u(side * .084, y), .006 * len, 'w0 pf')
  }
  const head = curve(u(.031, -.53), [['C', u(.066, -.555), u(.054, -.668), u(0, -.668)], ['C', u(-.054, -.668), u(-.066, -.555), u(-.031, -.53)]])
  let scroll = `<path d="${head.d}" class="w2 mu-amber"/>` + ticks(head.every(1.1 * k), 1.5 * k, 'w0', 1, .5)
  for (const side of [1, -1]) {
    const c = u(side * .028, -.598)
    for (const [r0, ph, cls] of [[.029, 0, 'w1'], [.022, .7, 'w0']] as const) {
      let d = ''
      for (let a = 0; a <= Math.PI * 2 * 2.4; a += Math.PI / 14) {
        const rad = r0 * len * (1 - a / (Math.PI * 2 * 2.4) * .88), ang = side * (a + ph) - Math.PI / 2
        d += `${d ? 'L' : 'M'}${r(c[0] + Math.cos(ang) * rad)} ${r(c[1] + Math.sin(ang) * rad)}`
      }
      scroll += path(d, cls)
    }
    scroll += circle(...c, .0045 * len, 'if ns')
  }
  scroll += line(...u(-.006, -.666), ...u(-.006, -.53), 'w0') + line(...u(.006, -.666), ...u(.006, -.53), 'w0')

  /* ---- 琴码、拉弦板、腮托与尾针 ---- */
  const bridge = mapleBridge(cx, top + BRIDGE * len, len)
  const tail = `M${u(-.05, TAIL_TOP).join(' ')}C${u(-.02, TAIL_TOP - .012).join(' ')} ${u(.02, TAIL_TOP - .012).join(' ')} ${u(.05, TAIL_TOP).join(' ')}C${u(.046, .8).join(' ')} ${u(.03, .88).join(' ')} ${u(.026, TAIL_END).join(' ')}C${u(.01, TAIL_END + .012).join(' ')} ${u(-.01, TAIL_END + .012).join(' ')} ${u(-.026, TAIL_END).join(' ')}C${u(-.03, .88).join(' ')} ${u(-.046, .8).join(' ')} ${u(-.05, TAIL_TOP).join(' ')}Z`
  let tailpiece = line(...u(-.012, TAIL_END), ...u(-.02, .99), 'w1') + line(...u(.012, TAIL_END), ...u(.02, .99), 'w1')
  tailpiece += path(tail, 'w1 mu-ebony') + inset(tail, `${P}tp`, [.7 * k])
  tailpiece += `<text transform="translate(${cx} ${r(top + len * .842)}) rotate(-90)" text-anchor="middle" dy=".36em"
    style="fill:light-dark(var(--mu-brass), var(--ink))" font-size="${r(.014 * len)}" letter-spacing=".09em">${escapeXml(spec.label)}</text>`
  for (let i = 0; i < 4; i++) tailpiece += circle(stringX(i, TAIL_TOP + .025), top + (TAIL_TOP + .025) * len, .005 * len, 'w0 mu-brass')
  tailpiece += circle(...u(.032, TAIL_TOP + .05), .009 * len, 'w1 mu-brass') + line(...u(.025, TAIL_TOP + .05), ...u(.039, TAIL_TOP + .05), 'w0')
  tailpiece += rect(...u(-.04, .986), .08 * len, .014 * len, 'w1 pf')
  if (spec.endpin) {
    const [ex, ey] = u(0, 1.014)
    tailpiece += rect(ex - .02 * len, ey - 1, .04 * len, .03 * len, 'w1 pf') + line(ex - .02 * len, ey + 2, ex + .02 * len, ey + 2, 'w0')
    tailpiece += line(ex, ey + .03 * len, ex, ey + spec.endpin, 'w2') + line(ex - .6, ey + .03 * len, ex - .6, ey + spec.endpin - 2, 'w0 pw')
    tailpiece += circle(ex, ey + spec.endpin - 1.2, 2.2, 'w1 pf') + circle(ex, ey + spec.endpin - 1.2, .7, 'if ns')
  } else tailpiece += circle(...u(0, 1.012), .012 * len, 'w1 pf') + circle(...u(0, 1.012), .005 * len, 'w0')
  let chinClip = ''
  if (spec.chinrest) {
    const cr = curve(u(-.06, .84), [['C', u(-.08, .78), u(-.22, .78), u(-.24, .86)], ['C', u(-.25, .92), u(-.16, .97), u(-.1, .96)], ['C', u(-.05, .95), u(-.05, .9), u(-.06, .84)]], true)
    chinClip = `<clipPath id="${P}cr"><path d="${cr.d}"/></clipPath>`
    tailpiece += `<path d="${cr.d}" class="w1 mu-ebony"/>` + inset(cr.d, `${P}cr`, [1.6 * k]) + `<g clip-path="url(#${P}cr)">${ticks(cr.every(1.4 * k), -1.4 * k, 'w0', -.9)}</g>`
  }

  /* ---- 四弦：乌木之上走亮线，枫木之上走墨线 ---- */
  let strings = ''
  for (let i = 0; i < 4; i++) {
    const cls = i < 2 ? 'w1' : 'w0', peg = PEGS[i]!
    const back = line(stringX(i, NUT), top + NUT * len, cx + peg[0] * .012 * len, top + peg[1] * len, 'w0')
    const joint = FB_END + .013
    const wire = path(`M${r(stringX(i, NUT))} ${r(top + NUT * len)}L${r(stringX(i, joint))} ${r(top + joint * len)}`,
      'w1', 'stroke:light-dark(var(--pap), var(--ink))')
    const fore = wire + line(stringX(i, joint), top + joint * len, stringX(i, BRIDGE), top + BRIDGE * len, cls)
    strings += back + `<g class="${P}s ${P}s${i}">${fore}</g>` + line(stringX(i, BRIDGE), top + BRIDGE * len, stringX(i, TAIL_TOP + .025), top + (TAIL_TOP + .025) * len, cls)
  }

  const defs = varnish(`${P}varnish`) + `<clipPath id="${P}body"><path d="${OUT.d}"/></clipPath><clipPath id="${P}fb"><path d="${fb}"/></clipPath><clipPath id="${P}pb">${rect(...u(-.017, -.515), .034 * len, .14 * len, '')}</clipPath>` +
    `<clipPath id="${P}tp"><path d="${tail}"/></clipPath>` + chinClip
  const markup = body + fholes + neck + scroll + tailpiece + bridge + strings
  return {
    defs, markup, stringX, eyes,
    y: (v: number) => top + v * len,
    contact: top + (BRIDGE - .04) * len,
    bridge: top + BRIDGE * len, fbEnd: top + FB_END * len,
    halfWidth: (v: number) => { let m = 0; for (const p of OUT.points) if (Math.abs(p[1] - (top + v * len)) < .8) m = Math.max(m, p[0] - cx); return m },
  }
}

/* ---- 弓毛贴弦，弓杆略向弓毛弯曲，弓根嵌贝母和铜箍 ---- */
export function bow(L: number, id: string) {
  const s = L / 320
  const lift = (x: number) => -(5.4 - 2.4 * Math.sin(Math.PI * x / L)) * s - 1.4
  const stick = curve([L * .03, lift(L * .03)], [['C', [L * .3, lift(L * .3)], [L * .6, lift(L * .6)], [L * .9, lift(L * .9)]]])
  const fx = L * .855, fw = L * .085, fy0 = lift(fx) + 1.2 * s, fy1 = 5.2 * s
  let out = line(L * .02, 0, fx + 1, 0, 'w0') + line(L * .02, 1.1 * s, fx + 1, 1.1 * s, 'w0')
  out += path(stick.d, 'ns-f', `stroke-width:${r(2.2 * s + 1.05)}`)
  out += path(stick.d, 'ns-f', `stroke-width:${r(2.2 * s + .15)};stroke:var(--mu-brass)`)
  for (const q of stick.every(9 * s, L * .05, L * .74)) out += line(q.p[0], q.p[1] - .9 * s - .2, q.p[0] + 1.6, q.p[1] + .9 * s + .2, 'w0')
  for (let x = L * .76; x < L * .84; x += 1.1) out += line(x, lift(x) - 1.1 * s - .3, x + .5, lift(x) + 1.1 * s + .3, 'w0')
  const hy = lift(0)
  out += path(`M${r(L * .05)} ${r(lift(L * .05) - .8 * s)}C${r(L * .03)} ${r(hy - 1 * s)} ${r(3 * s)} ${r(hy - 6 * s)} ${r(-.8 * s)} ${r(hy - 7.2 * s)}L${r(-.2 * s)} ${r(hy - 5.4 * s)}L${r(1 * s)} ${r(1.8 * s)}L${r(L * .03)} ${r(1.8 * s)}L${r(L * .05)} ${r(lift(L * .05) + 1.2 * s)}Z`, 'w1 mu-amber')
  out += path(`M${r(.7 * s)} ${r(hy - 5.2 * s)}L${r(1.9 * s)} ${r(1.2 * s)}`, 'w0') + line(1 * s, 1.8 * s, L * .03, 1.8 * s, 'w1')
  const frog = `M${r(fx)} ${r(fy0)}L${r(fx + fw)} ${r(fy0)}L${r(fx + fw)} ${r(fy1 - 1.2 * s)}C${r(fx + fw * .7)} ${r(fy1 + .6 * s)} ${r(fx + fw * .35)} ${r(fy1 + .6 * s)} ${r(fx + 3 * s)} ${r(fy1 - .4 * s)}L${r(fx)} ${r(1.8 * s)}Z`
  out += `<clipPath id="${id}frog"><path d="${frog}"/></clipPath><path d="${frog}" class="w1 mu-ebony"/>` + hatch(`${id}frog`, [fx - 2, fy0 - 2, fw + 4, fy1 - fy0 + 4], 70, .7 * s + .25)
  const ex = fx + fw * .55, ey = (fy0 + fy1) / 2 - .4 * s
  out += circle(ex, ey, 2.2 * s + .4, 'w1 pf') + circle(ex, ey, 1.4 * s + .2, 'w0') + circle(ex, ey, .5 * s + .1, 'w0')
  out += path(`M${r(fx + 3.4 * s)} ${r(fy1 - .2 * s)}C${r(fx + fw * .4)} ${r(fy1 + .9 * s)} ${r(fx + fw * .7)} ${r(fy1 + .9 * s)} ${r(fx + fw - .6)} ${r(fy1 - .8 * s)}`, 'w0')
  out += rect(fx - .4, -.8 * s, 2.6 * s, 2.8 * s + .4, 'w1 mu-brass') + line(fx + .9 * s, -.8 * s, fx + .9 * s, 2.4 * s, 'w0')
  const bx = fx + fw + .6
  out += rect(bx, lift(bx) - .4, 2.2 * s, 2.6 * s + .8, 'w1 pf')
  out += rect(bx + 2.2 * s, lift(bx) - .6, L - bx - 2.2 * s, 2.6 * s + 1.2, 'w1 mu-brass', .8)
  for (let x = bx + 3.4 * s; x < L - 1; x += 1.3 * s + .3) out += line(x, lift(bx) - .2, x, lift(bx) + 2.6 * s + .4, 'w0')
  out += rect(L - 1.6 * s, lift(bx) - .2, 1.6 * s, 2.6 * s + .4, 'w0 pf')
  return out
}
