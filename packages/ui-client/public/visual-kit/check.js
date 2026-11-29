/**
 * [INPUT]: stage.js 的 kit 根对象（symbols、legends、pins、data 登记）；页面 DOM
 * [OUTPUT]: report(level, kind, message, detail)、same(el, q, v)、runChecks() → { errors, warnings, numbers, legend, same }、auditNumbers()、overlaps()、checkLayout()、checkSame()、holderOf(textNode)
 * [POS]: kit 的自检中心。组件在出错时调 report；rendered() 与 look 调 runChecks。四条自检：
 *        1. 读法栏：页面里出现的每个 data-sym 都要在某个读法栏里有一行说明（P4）；
 *        2. 版面：可见的 SVG 文字与 .lm-label 两两不重叠；组件登记进 kit.overlapChecks 的额外核对一并跑（scene3d 用它查标签压没压主要物体）；
 *           组件没被挤成一条缝，也没撑出画面；读法槽收起时 .lm-main 至少占可视宽度的 70%，宽档读法槽展开时主画面是面积最大的区域（P9）；
 *        3. 数字：只认直接包住数字的那个元素自己的 data-src（pin / data / calc / illus / input / ui）。
 *           外层容器打的标记不放行里面的数字（P7）；唯一例外是 KaTeX 公式，整条公式算一个元素，认 .lm-tex 上的标记；
 *        4. 同一个量：标了同一个 data-q 的元素，data-qv 的值必须一致（P8）。画在别处的点、写在标题里的数，指的是同一个量就要对得上。
 *        开发模式（宿主 ?dev=1）下 error 同时写进 console.error，所以缺说明会让 look 的「零控制台错误」直接失败。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { kit } from './stage.js'

const seen = new Set()

export function report(level, kind, message, detail = {}) {
  const key = `${level}|${kind}|${message}`
  if (seen.has(key)) return
  seen.add(key)
  kit.report.push({ level, kind, message, detail, at: Date.now() })
  if (kit.dev && level === 'error') console.error(`[lumen-kit] ${kind}: ${message}`)
}

addEventListener('securitypolicyviolation', e => {
  report('error', 'network', `被 CSP 拦下：${e.violatedDirective} → ${e.blockedURI}`, { blockedURI: e.blockedURI })
})
addEventListener('error', e => report('error', 'page', String(e.message ?? e)))
addEventListener('unhandledrejection', e => report('error', 'page', String(e.reason?.message ?? e.reason)))

// ---- 1. 读法栏覆盖 ----
export function checkLegend() {
  const used = new Set([...document.querySelectorAll('[data-sym]')].map(el => el.dataset.sym))
  const explained = new Set(kit.legends.flatMap(l => l.rows.map(r => r.sym)).filter(Boolean))
  const missing = [...used].filter(s => !explained.has(s))
  for (const sym of missing) report('error', 'legend', `符号「${sym}」出现在页面里，读法栏没有说明它`, { sym })
  const unused = [...explained].filter(s => !used.has(s))
  for (const sym of unused) report('warning', 'legend', `读法栏说明了「${sym}」，页面里没有用到`, { sym })
  return { used: [...used], explained: [...explained], missing }
}

// ---- 2. 标签不重叠 ----
function visible(el) {
  if (el.closest('details:not([open]) > :not(summary)')) return false
  for (let n = el; n && n.nodeType === 1; n = n.parentElement ?? n.parentNode) {
    const cs = getComputedStyle(n)
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false
  }
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0
}
export function overlaps() {
  const els = [...document.querySelectorAll('svg text, .lm-label')]
    .filter(el => !el.closest('.lm-legend, .lm-glyph, defs, [data-overlap-ok]') && el.textContent.trim() && visible(el))
  const boxes = els.map(el => ({ el, r: el.getBoundingClientRect() }))
  const found = []
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j]
    if (a.el.contains(b.el) || b.el.contains(a.el)) continue
    const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left)
    const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top)
    if (w > 1 && h > 1) found.push({ a: a.el.textContent.trim().slice(0, 40), b: b.el.textContent.trim().slice(0, 40), w: Math.round(w), h: Math.round(h) })
  }
  for (const o of found) report('error', 'overlap', `标签重叠：「${o.a}」与「${o.b}」（${o.w}×${o.h}px）`, o)
  for (const fn of kit.overlapChecks ?? []) for (const o of fn()) {
    found.push(o)
    report('error', 'overlap', `标签压住主要物体：「${o.a}」压在「${o.b}」上（${o.w}×${o.h}px）`, o)
  }
  return found
}

// ---- 2b. 组件看得见：没被挤成一条缝，也没撑出画面；主画面够宽 ----
export const MAIN_MIN = 0.7
export function checkLayout() {
  const found = []
  const width = document.documentElement.clientWidth
  const main = document.querySelector('.lm-main'), shellEl = document.querySelector('.lm-shell')
  const area = el => { if (!el || !visible(el)) return 0; const r = el.getBoundingClientRect(); return r.width * r.height }
  if (main && shellEl?.dataset.size === 'wide' && shellEl.dataset.side === 'open') {
    const others = [...shellEl.querySelectorAll(':scope > .lm-side, :scope > .lm-asks')].map(area)
    if (others.some(a => a >= area(main))) found.push('读法槽展开时，主画面不是面积最大的区域')
  } else if (main) {
    const share = main.getBoundingClientRect().width / width
    if (share < MAIN_MIN) found.push(`读法槽收起时主画面只占可视宽度的 ${Math.round(share * 100)}%，至少 ${MAIN_MIN * 100}%`)
  }
  for (const el of document.querySelectorAll('.lm-plot, .lm-scene3d, .lm-predict, .lm-legend, .lm-stepper, .lm-params')) {
    if (!visible(el) && el.getBoundingClientRect().width === 0 && (el.closest('[hidden]') || el.closest('.lm-shell[data-side=closed] > .lm-side'))) continue
    const r = el.getBoundingClientRect()
    const name = `${el.className.split(' ').find(c => c.startsWith('lm-'))}${el.id ? '#' + el.id : ''}`
    if (r.width < 40 || r.height < 20) found.push(`${name} 被挤成 ${Math.round(r.width)}×${Math.round(r.height)}px，看不见`)
    else if (r.right > width + 1) found.push(`${name} 右边超出画面 ${Math.round(r.right - width)}px`)
  }
  for (const m of found) report('error', 'layout', m)
  return found
}

// ---- 3. 数字可追溯 ----
/** 一个数 = 前后都不贴拉丁字母的数字串；3D、2D、p1 这类名字不算数。 */
const NUMBER = /(?<![A-Za-z])\d+(?:[.,]\d+)*(?![A-Za-z])/
const KINDS = new Set(['pin', 'data', 'calc', 'illus', 'input', 'ui'])
export function auditNumbers() {
  const out = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const p = node.parentElement
      if (!p || p.closest('script, style, .katex-mathml, [hidden], .lm-tip, .lm-basis')) return NodeFilter.FILTER_REJECT
      return NUMBER.test(node.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT
    },
  })
  for (let node; (node = walker.nextNode());) {
    const holder = holderOf(node)
    const raw = holder?.dataset.src ?? ''
    const kind = raw.split(':')[0]
    const entry = { text: node.nodeValue.trim().slice(0, 80), kind: KINDS.has(kind) ? kind : 'none', ref: raw.slice(kind.length + 1) || undefined }
    if (kind === 'pin') entry.ref = `p.${holder.dataset.page}「${holder.dataset.quote}」`
    if (kind === 'data') entry.ref = holder.dataset.file
    out.push(entry)
    if (entry.kind === 'none') report('error', 'number', `数字没有来路：「${entry.text}」。给直接包住它的元素钉出处、用 data.mark 标真数据，或标示意；外层容器的标记不算`, entry)
  }
  return out
}

/** 直接包住这段文字的元素；公式里的数字认整条公式。 */
export function holderOf(node) {
  const p = node.parentElement
  if (p.closest('.katex')) return p.closest('.lm-tex[data-src]')
  return p.hasAttribute('data-src') ? p : null
}

// ---- 4. 同一个量处处一致 ----
/** 声明 el 显示的是量 q，数值是 v；同名的量处处要相等。 */
export function same(el, q, v) {
  el.dataset.q = q
  el.dataset.qv = String(v)
  return el
}

export function checkSame() {
  const groups = new Map()
  for (const el of document.querySelectorAll('[data-q]')) {
    if (el.closest('[hidden]')) continue
    const v = Number(el.dataset.qv)
    if (!Number.isFinite(v)) { report('error', 'same', `「${el.dataset.q}」标了 data-q，却没有数值 data-qv`); continue }
    if (!groups.has(el.dataset.q)) groups.set(el.dataset.q, [])
    groups.get(el.dataset.q).push({ v, text: (el.textContent || el.getAttribute('aria-label') || el.tagName).trim().slice(0, 30) })
  }
  const out = []
  for (const [q, list] of groups) {
    const lo = Math.min(...list.map(x => x.v)), hi = Math.max(...list.map(x => x.v))
    const ok = hi - lo <= 1e-6 * Math.max(1, Math.abs(hi))
    out.push({ q, count: list.length, ok })
    if (!ok) report('error', 'same', `同一个量「${q}」在两处不一致：${list.map(x => `${x.text}=${+x.v.toPrecision(6)}`).join('，')}`, { q, list })
  }
  return out
}

export function runChecks() {
  const legend = checkLegend()
  overlaps()
  checkLayout()
  const numbers = auditNumbers()
  const same = checkSame()
  return summary({ legend, numbers, same })
}

function summary(extra = {}) {
  const errors = kit.report.filter(r => r.level === 'error')
  const warnings = kit.report.filter(r => r.level === 'warning')
  return { errors, warnings, ...extra }
}

kit.check = () => {
  seen.clear()
  kit.report = kit.report.filter(r => !['legend', 'overlap', 'number', 'layout', 'same'].includes(r.kind))
  for (const r of kit.report) seen.add(`${r.level}|${r.kind}|${r.message}`)
  return runChecks()
}
