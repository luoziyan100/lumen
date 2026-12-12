/**
 * [INPUT]: 依赖 line.ts 的坐标舍入、黄铜填色与版画笔刷，接收 gramophone.ts 的喇叭轴线。
 * [OUTPUT]: hornSvg 绘制号角，hornAt 给出支架接点和半径。
 * [POS]: 留声机的声管与花瓣口。管身沿三维曲线扫掠，内胆与外壁共用口沿。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 * [PROTOCOL]: Update this header on change, then check AGENTS.md
 */
import { path, r, type Pt } from './line.ts'

type V3 = [number, number, number]
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k]
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a: V3) => mul(a, 1 / Math.hypot(a[0], a[1], a[2]))

export interface HornSpine { from: Pt; mouth: V3; axis: V3; rise: number; reach: number }

const PETALS = 10, PER_PETAL = 4, ROWS = 28, COLS = PETALS * PER_PETAL
const LIGHT = unit([-.5, -.7, -.5])
const radius = (t: number) => 3.6 + 4 * t + 76 * t ** 3.6

function model(spine: HornSpine) {
  const p0: V3 = [spine.from[0], spine.from[1], 0], p1 = add(p0, [0, -spine.rise, 0])
  const axis = unit(spine.axis), p3 = spine.mouth, p2 = sub(p3, mul(axis, spine.reach))
  const at = (t: number): V3 => { const u = 1 - t; return add(add(mul(p0, u * u * u), mul(p1, 3 * u * u * t)), add(mul(p2, 3 * u * t * t), mul(p3, t * t * t))) }
  const tangent = (t: number) => { const u = 1 - t; return unit(add(add(mul(sub(p1, p0), 3 * u * u), mul(sub(p2, p1), 6 * u * t)), mul(sub(p3, p2), 3 * t * t))) }
  const ts = Array.from({ length: ROWS + 1 }, (_, i) => 1 - (1 - i / ROWS) ** 1.6)
  let n: V3 = unit(cross(tangent(0), [0, 0, 1]))
  const frames = ts.map(t => { const T = tangent(t); n = unit(sub(n, mul(T, dot(n, T)))); return { c: at(t), n, b: cross(T, n) } })
  const point = (i: number, j: number): V3 => {
    const t = ts[i]!, th = j / COLS * Math.PI * 2, bulge = Math.abs(Math.sin(th * PETALS / 2))
    const rr = radius(t) * (1 + (.04 * t * t + .07 * t ** 14) * (bulge - .55)), f = frames[i]!
    return add(f.c, add(mul(f.n, Math.cos(th) * rr), mul(f.b, Math.sin(th) * rr)))
  }
  return { at, ts, frames, point }
}

/** A spine point (screen) and the horn's radius there, t in 0..1 */
export function hornAt(spine: HornSpine, t: number) {
  const m = model(spine), p = m.at(t)
  return { p: [p[0], p[1]] as Pt, radius: radius(t) }
}

/* ============================================================
   喇叭内胆 · 从口沿沿轴线退入喉管，花瓣的暗面用渐短的排线
   ============================================================ */
function bell(spine: HornSpine, lip: (index: number) => V3) {
  const depthVector = mul(unit(spine.axis), 38)
  const point = (i: number, depth: number) => {
    const center = sub(spine.mouth, mul(depthVector, (1 - depth) * (1 - .23 * depth)))
    const p = add(center, mul(sub(lip(i), spine.mouth), depth))
    return `${r(p[0])} ${r(p[1])}`
  }
  const ring = (depth: number) => 'M' + Array.from({ length: COLS * 8 }, (_, i) => point(i / 8, depth)).join('L') + 'Z'
  const ray = (i: number, end: number) => `M${point(i, .085)}Q${point(i, end * .48)} ${point(i, end)}`
  let body = path(ring(1), 'mu-brass w2') + path(ring(.964), 'w1 pf')
  for (let petal = 0; petal < PETALS; petal++) {
    const start = petal * PER_PETAL, light = Math.cos(2 * Math.PI * (petal + .5) / PETALS)
    const lipArc = Array.from({ length: PER_PETAL * 8 + 1 }, (_, i) => point(start + i / 8, .964))
    body += path(`M${point(start, 0)}L${lipArc.join('L')}Z`, 'ns mu-brass', `opacity:${r(.14 + .12 * light)}`)
    body += path(ray(start, .964), 'w1')
    body += path(ray(start + .09, .964), 'w0 gr-inlay')
    let hatching = ''
    for (let j = 1; j < 20; j++) {
      const u = j / 20, i = start + u * PER_PETAL
      const edge = (1 - Math.sin(Math.PI * u)) ** 2
      const length = .28 + edge * .56 + light * .1 + (j % 3) * .045
      hatching += ray(i, length)
    }
    body += path(hatching, 'w0')
  }
  return body + path(ring(.92), 'w0 gr-inlay') + path(ring(.14), 'w1 mu-brass') + path(ring(.105), 'w1 gr-throat')
}

interface Quad { depth: number; body: string }

export function hornSvg(spine: HornSpine) {
  const { ts, frames, point } = model(spine)
  const grid = ts.map((_, i) => Array.from({ length: COLS + 1 }, (_, j) => point(i, j % COLS)))
  const xy = (p: V3) => `${r(p[0])} ${r(p[1])}`
  const lerp = (a: V3, b: V3, k: number) => add(a, mul(sub(b, a), k))
  const face = (i: number, j: number) => {
    const a = grid[i]![j]!, b = grid[i]![j + 1]!, c = grid[i + 1]![j + 1]!, d = grid[i + 1]![j]!
    const centre = mul(add(add(a, b), add(c, d)), .25), mid = lerp(frames[i]!.c, frames[i + 1]!.c, .5)
    let nrm = unit(cross(sub(add(b, c), add(a, d)), sub(add(d, c), add(a, b))))
    if (dot(nrm, sub(centre, mid)) < 0) nrm = mul(nrm, -1)
    return { a, b, c, d, centre, nrm, outside: nrm[2] < 0 }
  }
  const faces = ts.slice(0, -1).map((_, i) => Array.from({ length: COLS }, (_, j) => face(i, j)))
  const seam = (j: number) => j % PER_PETAL === 0
  const quads: Quad[] = []
  faces.forEach((row, i) => row.forEach((q, j) => {
    // 内胆遮住管壁背面，只有朝向观察者的面片需要输出。
    if (!q.outside) return
    let body = `<path d="M${xy(q.a)}L${xy(q.b)}L${xy(q.c)}L${xy(q.d)}Z" class="pf pw w0"/>`
    const light = Math.max(0, dot(q.nrm, LIGHT))
    const shade = (1 - light) * .74
    const room = Math.hypot(q.a[0] - q.d[0], q.a[1] - q.d[1]) / 1.9
    const lines = Math.min(4, Math.floor(shade * 4.6), Math.floor(room))
    for (let k = 0; k < lines; k++) {
      const f = (k + .5) / lines
      body += `<path d="M${xy(lerp(q.a, q.d, f))}L${xy(lerp(q.b, q.c, f))}" class="w0"/>`
    }
    const left = row[(j + COLS - 1) % COLS]!, right = row[(j + 1) % COLS]!
    const edge = (p: V3, s: V3, cls: string) => `<path d="M${xy(p)}L${xy(s)}" class="${cls}"/>`
    if (seam(j)) body += edge(q.a, q.d, (j / PER_PETAL) % 2 ? 'w1' : 'w0') + ((j / PER_PETAL) % 2 ? '' : edge(lerp(q.a, q.b, .12), lerp(q.d, q.c, .12), 'w0'))
    if (!left.outside) body += edge(q.a, q.d, 'w2')
    if (!right.outside) body += edge(q.b, q.c, 'w2')
    const below = faces[i - 1]?.[j], above = faces[i + 1]?.[j]
    if (!below?.outside) body += edge(q.a, q.b, 'w1')
    if (above && !above.outside) body += edge(q.d, q.c, 'w1')
    if (i > 0 && i < ROWS / 2 && i % 4 === 0) body += edge(q.a, q.b, 'w1')
    quads.push({ depth: q.centre[2], body })
  }))
  return quads.sort((x, y) => y.depth - x.depth).map(q => q.body).join('') + bell(spine, i => point(ROWS, i))
}
