/**
 * [INPUT]: d3（宿主 import map → /vendor/d3.mjs）；data.js 的 mark；check.js 的 report
 * [OUTPUT]: plot(el, opts) → { svg, x, y, update(patch) }
 *           opts = { src, height, x: { domain, label, type?, ticks?, format? }, y: {…}, series: [{ id, sym, points, color, width, dash, label, labelAt }],
 *                    dots: [{ x, y, sym, color, r, label, q, motion }]（q：这个点画的是哪个量，check.js 核对它与别处同名量一致）， vlines / hlines: [{ x|y, sym, color, dash, label, motion }], bands: [{ x0, x1, color }] }
 *           motion：给会随补间移动的点或竖线起名，写成 data-motion，look 在补间半程读它的位置（P14）
 * [POS]: 坐标图。按容器实际像素宽度画，容器变宽就重画，文字不随缩放变形。
 *        标签自动避让：按出现顺序逐个试 18 个候选位置，与已放好的标签、数据点、曲线经过的点、绘图区边界都不碰才落下；
 *        一个都放不下就隐藏并报 warning（那条线仍由读法栏说明），所以画面上不会出现重叠的标签。
 *        src 必填：data.load 的结果（数字算真实计算）、'illus'（示意）或 'calc:公式名'。颜色只用主题变量。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import * as d3 from 'd3'
import { mark } from './data.js'
import { report } from './check.js'

const col = c => (c ?? 'ink').startsWith('#') || c.startsWith('var(') ? c : `var(--lm-${c})`
const M = { l: 52, r: 26, t: 26, b: 40 }
const CANDIDATES = [[8, -8, 'start'], [8, 14, 'start'], [-8, -8, 'end'], [-8, 14, 'end'], [0, -12, 'middle'], [0, 20, 'middle'],
  [14, 3, 'start'], [-14, 3, 'end'], [18, -22, 'start'], [-18, -22, 'end'], [18, 30, 'start'], [-18, 30, 'end'],
  [0, -34, 'middle'], [0, 44, 'middle'], [0, -50, 'middle'], [0, 60, 'middle'], [0, -70, 'middle'], [0, 80, 'middle']]

export function plot(el, opts) {
  let o = { ...opts }
  el.classList.add('lm-plot')
  if (o.src?.path) mark(el, o.src)
  else if (typeof o.src === 'string') el.dataset.src = o.src
  else report('error', 'plot', '坐标图缺 src：传 data.load 的结果、"illus"（示意）或 "calc:公式名"')
  const svg = d3.select(el).append('svg').attr('class', 'lm-plot-svg')
  /** 来路只认直接包住数字的元素：轴刻度是 ui，轴名与标签带上整张图的 src。 */
  const stamp = sel => sel.attr('data-src', el.dataset.src ?? null).attr('data-file', el.dataset.file ?? null)
  const api = { svg: svg.node(), x: null, y: null, update(patch) { o = { ...o, ...patch }; draw() } }

  function draw() {
    const W = Math.max(240, el.clientWidth || 480), H = o.height ?? 280
    svg.attr('width', W).attr('height', H).attr('viewBox', `0 0 ${W} ${H}`)
    svg.selectAll('*').remove()
    const xs = (o.x.type === 'log' ? d3.scaleLog() : d3.scaleLinear()).domain(o.x.domain).range([M.l, W - M.r])
    const ys = (o.y.type === 'log' ? d3.scaleLog() : d3.scaleLinear()).domain(o.y.domain).range([H - M.b, M.t])
    api.x = xs; api.y = ys

    const gx = svg.append('g').attr('class', 'lm-axis').attr('transform', `translate(0,${H - M.b})`)
      .call(d3.axisBottom(xs).ticks(o.x.ticks ?? Math.max(3, Math.floor(W / 90))).tickFormat(o.x.format ?? null))
    const gy = svg.append('g').attr('class', 'lm-axis').attr('transform', `translate(${M.l},0)`)
      .call(d3.axisLeft(ys).ticks(o.y.ticks ?? 5).tickFormat(o.y.format ?? null))
    for (const g of [gx, gy]) { g.selectAll('text').attr('class', 'lm-tick').attr('data-src', 'ui'); g.selectAll('line,path').style('stroke', 'var(--lm-line)') }
    stamp(svg.append('text').attr('class', 'lm-axis-label').attr('x', (M.l + W - M.r) / 2).attr('y', H - 6).attr('text-anchor', 'middle').text(o.x.label ?? ''))
    stamp(svg.append('text').attr('class', 'lm-axis-label').attr('x', M.l - 6).attr('y', M.t - 10).attr('text-anchor', 'start').text(o.y.label ? `↑ ${o.y.label}` : ''))

    const plotArea = svg.append('g')
    for (const b of o.bands ?? []) plotArea.append('rect').attr('x', xs(b.x0)).attr('width', xs(b.x1) - xs(b.x0)).attr('y', M.t).attr('height', H - M.t - M.b)
      .style('fill', col(b.color ?? 'sunk')).attr('data-sym', b.sym ?? null)
    for (const v of o.vlines ?? []) plotArea.append('line').attr('x1', xs(v.x)).attr('x2', xs(v.x)).attr('y1', M.t).attr('y2', H - M.b)
      .style('stroke', col(v.color ?? 'ink-3')).style('stroke-dasharray', v.dash ?? '4 3').attr('data-sym', v.sym ?? null).attr('data-motion', v.motion ?? null)
    for (const h of o.hlines ?? []) plotArea.append('line').attr('x1', M.l).attr('x2', W - M.r).attr('y1', ys(h.y)).attr('y2', ys(h.y))
      .style('stroke', col(h.color ?? 'ink-3')).style('stroke-dasharray', h.dash ?? '4 3').attr('data-sym', h.sym ?? null)
    const line = d3.line().x(d => xs(d[0])).y(d => ys(d[1])).defined(d => Number.isFinite(d[1]))
    for (const s of o.series ?? []) plotArea.append('path').attr('d', line(s.points)).attr('fill', 'none')
      .style('stroke', col(s.color)).style('stroke-width', s.width ?? 2).style('stroke-dasharray', s.dash ?? null)
      .attr('data-sym', s.sym ?? null).attr('data-series', s.id ?? null)
    const dotBoxes = []
    for (const d of o.dots ?? []) {
      const r = d.r ?? 4
      plotArea.append('circle').attr('cx', xs(d.x)).attr('cy', ys(d.y)).attr('r', r).style('fill', col(d.color)).attr('data-sym', d.sym ?? null)
        .attr('data-q', d.q ?? null).attr('data-qv', d.q ? d.y : null).attr('data-motion', d.motion ?? null)
      dotBoxes.push({ x: xs(d.x) - r, y: ys(d.y) - r, w: 2 * r, h: 2 * r })
    }

    // ---- 标签避让 ----
    const labels = [
      ...(o.series ?? []).filter(s => s.label).map(s => {
        const pts = s.points.filter(p => Number.isFinite(p[1]))
        const at = s.labelAt !== undefined ? pts.reduce((a, p) => Math.abs(p[0] - s.labelAt) < Math.abs(a[0] - s.labelAt) ? p : a) : pts[pts.length - 1]
        return { text: s.label, px: xs(at[0]), py: ys(at[1]), color: s.color }
      }),
      ...(o.dots ?? []).filter(d => d.label).map(d => ({ text: d.label, px: xs(d.x), py: ys(d.y), color: d.color })),
      ...(o.vlines ?? []).filter(v => v.label).map(v => ({ text: v.label, px: xs(v.x), py: M.t + 4, color: v.color ?? 'ink-2' })),
      ...(o.hlines ?? []).filter(h => h.label).map(h => ({ text: h.label, px: W - M.r - 4, py: ys(h.y), color: h.color ?? 'ink-2' })),
    ]
    const lineBoxes = (o.series ?? []).flatMap(s => s.points.filter(p => Number.isFinite(p[1])).map(p => ({ x: xs(p[0]) - 1.5, y: ys(p[1]) - 1.5, w: 3, h: 3 })))
    const placed = [...dotBoxes, ...lineBoxes]
    const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
    const lg = svg.append('g')
    for (const L of labels) {
      const t = stamp(lg.append('text').attr('class', 'lm-label-svg').text(L.text).style('fill', col(L.color)))
      let ok = false
      for (const [dx, dy, anchor] of CANDIDATES) {
        t.attr('x', L.px + dx).attr('y', L.py + dy).attr('text-anchor', anchor)
        const b = t.node().getBBox(), box = { x: b.x - 2, y: b.y - 1, w: b.width + 4, h: b.height + 2 }
        const inside = box.x >= M.l && box.x + box.w <= W - M.r + 2 && box.y >= M.t - 2 && box.y + box.h <= H - M.b
        if (inside && !placed.some(p => hit(p, box))) { placed.push(box); ok = true; break }
      }
      if (!ok) { t.remove(); report('warning', 'label-hidden', `标签「${L.text}」找不到不重叠的位置，已隐藏；用读法栏说明这条线`) }
    }
  }
  draw()
  let pending
  new ResizeObserver(() => { cancelAnimationFrame(pending); pending = requestAnimationFrame(draw) }).observe(el)
  return api
}
