/**
 * [INPUT]: stage.js 的 on('basis') 与 kit 根对象；check.js 的 holderOf 与 NUMBER 规则（经 auditNumbers 同一判定）
 * [OUTPUT]: 无导出；副作用：宿主「依据」开着时在页面上画来路框与贴片，并登记 kit.basisAudit()（含贴片压字清单）与 kit.quietAudit()（含底线 floorOk）给 look 用
 * [POS]: 「依据」开关的页面半边。关着时页面安静：出处钉没有虚线、底色和页码，只留「推断」「示意」的小上标。
 *        开着时，每个直接包住数字的 pin / data / calc / illus 元素、每段推断与示意，都套一个细框，角上写来路：
 *        p7（原文第 7 页）、算（compute 输出）、式（页面公式）、示意、推断。框画在一层 fixed 叠层上，不动页面排版，
 *        SVG 文字和 3D 标签也一样能框住。滚动、缩放、播放时跟着重画。
 *        贴片小半号，从框的右上角外、右侧、下方、左侧依次试位，取第一个不压可见文字、不压别的贴片的位置。
 *        底线：页面用过推断/示意，首屏可见区里至少要有一个常显标记（quietAudit.floorOk），全收进折叠就不算。
 *        ui / input 是控件刻度与人拧的值，不加框。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { kit, stage } from './stage.js'
import { holderOf } from './check.js'

const NUMBER = /(?<![A-Za-z])\d+(?:[.,]\d+)*(?![A-Za-z])/
const SHOWN = new Set(['pin', 'data', 'calc', 'illus'])
let layer, timer, on = false

function shown(el) {
  if (el.closest('details:not([open]) > :not(summary)')) return false
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
    const cs = getComputedStyle(n)
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false
  }
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth
}

/** 该显出来路的元素：直接包住数字的有来路元素，加上每段推断与示意。 */
function targets() {
  const out = new Map()
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode: n => n.parentElement && !n.parentElement.closest('script, style, .lm-basis, .lm-tip, [hidden]') && NUMBER.test(n.nodeValue)
      ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT,
  })
  for (let n; (n = walker.nextNode());) {
    const h = holderOf(n)
    const kind = h?.dataset.src.split(':')[0]
    if (h && SHOWN.has(kind)) out.set(h, kind)
  }
  for (const el of document.querySelectorAll('.lm-infer')) out.set(el, 'infer')
  for (const el of document.querySelectorAll('.lm-illus')) out.set(el, 'illus')
  for (const el of document.querySelectorAll('.lm-pinned')) out.set(el, 'pin')
  return out
}

const TAG = { data: () => '算', calc: () => '式', illus: () => '示意', infer: () => '推断', pin: el => `p${el.dataset.page}` }

/** 视口里每段可见文字的行框（依据叠层自己的除外）：贴片要躲开它们。 */
function textRects() {
  const out = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode: n => n.nodeValue.trim() && n.parentElement && !n.parentElement.closest('script, style, .lm-basis, .lm-tip, [hidden]') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT,
  })
  const range = document.createRange()
  for (let n; (n = walker.nextNode());) {
    if (!shown(n.parentElement)) continue
    if (n.parentElement instanceof SVGElement) { out.push(n.parentElement.getBoundingClientRect()); continue }
    range.selectNodeContents(n)
    for (const r of range.getClientRects()) if (r.width > 0 && r.height > 0) out.push(r)
  }
  return out
}
const hit = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5

/** 贴片候选位：框的右上角外、右侧、下方、左侧、左上角外；取第一个不压字、不压别的贴片的位置。 */
function place(r, w, h) {
  return [
    { left: r.right - w + 1, top: r.top - h - 1 },
    { left: r.right + 3, top: r.top },
    { left: r.right - w + 1, top: r.bottom + 1 },
    { left: r.left - w - 3, top: r.top },
    { left: r.left - 1, top: r.top - h - 1 },
    { left: r.right + 3, top: r.bottom - h },
  ].map(p => ({ ...p, right: p.left + w, bottom: p.top + h }))
}

let chipReport = []
function draw() {
  layer ??= Object.assign(document.body.appendChild(document.createElement('div')), { className: 'lm-basis' })
  layer.replaceChildren()
  chipReport = []
  if (!on) return
  const texts = textRects(), chips = []
  for (const [el, kind] of targets()) {
    if (!shown(el)) continue
    const r = el.getBoundingClientRect()
    const box = document.createElement('div')
    box.className = `lm-basis-box is-${kind}`
    Object.assign(box.style, { left: `${r.left - 2}px`, top: `${r.top - 1}px`, width: `${r.width + 4}px`, height: `${r.height + 2}px` })
    box.__for = el
    const tag = document.createElement('span')
    tag.className = `lm-basis-chip is-${kind}`
    tag.textContent = TAG[kind](el)
    layer.append(box, tag)
    const w = tag.offsetWidth, h = tag.offsetHeight
    const spots = place(new DOMRect(r.left - 2, r.top - 1, r.width + 4, r.height + 2), w, h)
    const clash = p => texts.filter(t => hit(p, t)).length + chips.filter(c => hit(p, c)).length
    let best = spots[0], bestN = clash(best)
    for (const p of spots) { const n = clash(p); if (n < bestN) { best = p; bestN = n } if (n === 0) break }
    Object.assign(tag.style, { left: `${best.left}px`, top: `${best.top}px` })
    chips.push(best)
    if (bestN) chipReport.push({ kind, text: el.textContent.trim().slice(0, 30), overlaps: bestN })
  }
}

function set(next) {
  on = next
  clearInterval(timer)
  draw()
  if (on) timer = setInterval(draw, 400)
}
stage.on('basis', m => set(m.on))
addEventListener('scroll', () => on && draw(), true)
addEventListener('resize', () => on && draw())

/** look 用：开着时，每个可见的目标都有一个框。 */
kit.basisAudit = () => {
  draw()
  const boxes = new Set([...(layer?.children ?? [])].map(b => b.__for))
  const list = [...targets()].filter(([el]) => shown(el))
  const missing = list.filter(([el]) => !boxes.has(el)).map(([el, kind]) => ({ kind, text: el.textContent.trim().slice(0, 40) }))
  return { on, targets: list.length, boxed: list.length - missing.length, missing, chipOverlaps: chipReport }
}

/** look 用：关着时，有来路的元素没有虚线，行内的也没有底色（卡片自己的面不算胶囊）；推断与示意的小上标仍然看得见，而且不是胶囊。 */
kit.quietAudit = () => {
  const noisy = []
  for (const [el, kind] of targets()) {
    if (!shown(el) || kind === 'infer' || kind === 'illus') continue
    const cs = getComputedStyle(el)
    const line = cs.textDecorationLine !== 'none'
    const bg = cs.display === 'inline' && !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(cs.backgroundColor)
    if (line || bg) noisy.push({ kind, text: el.textContent.trim().slice(0, 40), line, bg })
  }
  const marks = [...document.querySelectorAll('.lm-infer, .lm-illus')].filter(shown).map(el => {
    const sup = el.querySelector(':scope > .lm-mark'), cs = sup && getComputedStyle(sup)
    const visible = !!sup && shown(sup)
    const capsule = !!cs && (!/^(transparent|rgba\(0, 0, 0, 0\))$/.test(cs.backgroundColor) || cs.borderStyle !== 'none' && parseFloat(cs.borderWidth) > 0)
    return { kind: el.classList.contains('lm-infer') ? 'infer' : 'illus', text: el.textContent.trim().slice(0, 40), visible, capsule }
  })
  const used = document.querySelectorAll('.lm-infer, .lm-illus').length
  const inView = marks.filter(m => m.visible && !m.capsule).length
  return { on, noisy, marks, used, inView, floorOk: used === 0 || inView > 0, layerEmpty: !(layer?.children.length) }
}
