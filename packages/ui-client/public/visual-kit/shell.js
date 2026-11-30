/**
 * [INPUT]: stage.js 的状态保存与 kit 根对象；页面里的 .lm-shell 骨架（.lm-side / .lm-main 内 .lm-stage 与 .lm-dock / .lm-asks）
 * [OUTPUT]: SHELL（尺寸阈值）、shell.size、shell.focus(card, phase)、shell.result(text, ok)、shell.fit()；kit.shell 给页内自检读主画面、题目槽与结果条
 * [POS]: 页面壳子：看的东西和押的东西同时在眼前。按壳子自己的容器尺寸（将来是 Lumen 中栏）切四档，页面不自己判断：
 *        wide  读法槽 | 主画面 | 题目槽，三栏一屏，页面不滚；
 *        mid   读法槽收成抽屉，主画面 | 题目槽两栏一屏；
 *        narrow 单列可滚：主画面让出展开的题目卡的高度（揭晓后只让出结果的高度；最多占视口 58%），够矮就连同底槽（步进条）贴顶，押注与揭晓时把题目卡滚到它正下方；
 *               不贴顶时，押注与揭晓把主画面顶边滚到视口顶，题目卡或结果仍露不全，再往下滚到它的底边刚好露出；
 *        narrow 与 tiny 把题目槽挪进 .lm-main 的末尾：贴顶的主画面只在自己的父元素里贴得住，题目卡得和它同在一个父元素里。
 *        tiny  小于 700×500，只求能用：单列可滚、不贴顶、不缩到看不清；押下后把主画面滚进视口，结果以一行短句排在主画面正下方（不压画面里的标题），主画面让出它的高度。
 *        主画面两种填法：data-fit="fill"（3D、画布：直接给高度；里面的固定高度内容放不下时撑高，不裁不压）与默认的 scale（SVG 与 HTML：整体等比缩到放得下，最小 0.6 倍，再小就滚；wide / mid 档放得下时在给的高度里垂直居中，不留一截空底）。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { kit, stage } from './stage.js'

export const SHELL = { wide: { w: 1180, h: 640 }, mid: { w: 900, h: 500 }, tiny: { w: 700, h: 500 }, pinShare: 0.58, minScale: 0.6, tinyShare: 0.72 }

const q = sel => document.querySelector(sel)
let root, side, main, pin, stageEl, dock, asks, fitBox, noteEl, toggle
let size = null

function sizeOf(w, h) {
  if (w < SHELL.tiny.w || h < SHELL.tiny.h) return 'tiny'
  if (w >= SHELL.wide.w && h >= SHELL.wide.h) return 'wide'
  if (w >= SHELL.mid.w && h >= SHELL.mid.h) return 'mid'
  return 'narrow'
}

function build() {
  root = q('.lm-shell')
  if (!root || root.dataset.shell) return false
  root.dataset.shell = 'on'
  side = root.querySelector(':scope > .lm-side')
  main = root.querySelector(':scope > .lm-main')
  stageEl = main?.querySelector('.lm-stage')
  dock = main?.querySelector('.lm-dock')
  asks = root.querySelector(':scope > .lm-asks') ?? root.appendChild(Object.assign(document.createElement('aside'), { className: 'lm-asks' }))
  if (stageEl) {
    pin = document.createElement('div')
    pin.className = 'lm-pin'
    stageEl.before(pin)
    pin.append(stageEl)
    if (dock) pin.append(dock)
    if (stageEl.dataset.fit !== 'fill') {
      fitBox = document.createElement('div')
      fitBox.className = 'lm-fit'
      fitBox.append(...stageEl.childNodes)
      stageEl.append(fitBox)
    }
    noteEl = document.createElement('div')
    noteEl.className = 'lm-stage-note'
    noteEl.hidden = true
    stageEl.after(noteEl)
  }
  if (side) {
    toggle = Object.assign(document.createElement('button'), { type: 'button', className: 'lm-btn lm-side-toggle', textContent: '读法' })
    toggle.dataset.src = 'ui'
    toggle.onclick = () => setSide(root.dataset.side !== 'open', true)
    main?.prepend(toggle)
  }
  new ResizeObserver(nextFrame(layout)).observe(document.documentElement)
  if (fitBox) new ResizeObserver(nextFrame(fit)).observe(fitBox)
  if (dock) new ResizeObserver(nextFrame(fit)).observe(dock)
  new ResizeObserver(nextFrame(() => { if (size === 'narrow') fit() })).observe(asks)
  layout()
  return true
}

function nextFrame(fn) {
  let pending = 0
  return () => { cancelAnimationFrame(pending); pending = requestAnimationFrame(() => fn()) }
}

function setSide(open, byUser) {
  root.dataset.side = open ? 'open' : 'closed'
  toggle?.setAttribute('aria-pressed', String(open))
  if (byUser) stage.save('shell:side', open)
  fit()
}

function layout() {
  const w = document.documentElement.clientWidth, h = window.innerHeight
  const next = sizeOf(w, h)
  if (next !== size) {
    size = next
    root.dataset.size = size
    if (size === 'narrow' || size === 'tiny') main?.append(asks)
    else root.append(asks)
    const saved = stage.get('shell:side', null)
    setSide(size === 'wide' ? saved !== false : false, false)
  }
  fit()
}

function fit() {
  if (!stageEl) return
  const h = window.innerHeight
  const dockH = dock ? dock.offsetHeight + 8 : 0
  let avail
  if (size === 'wide' || size === 'mid') {
    const r = main.getBoundingClientRect(), head = stageEl.parentElement.getBoundingClientRect().top - r.top
    avail = main.clientHeight - head - dockH - 16
  } else if (size === 'narrow') {
    const card = asks.querySelector(':scope > .lm-predict:not(.is-folded)'), res = card?.querySelector('.lm-predict-result:not([hidden])')
    avail = Math.min(h * SHELL.pinShare, h - (res ? res.offsetHeight + 16 : card?.offsetHeight ?? 0) - 24) - dockH
  } else avail = h * SHELL.tinyShare - dockH - (noteEl && !noteEl.hidden ? noteEl.offsetHeight + 8 : 0)
  avail = Math.max(160, Math.floor(avail))
  if (!fitBox) {
    stageEl.style.height = `${avail}px`
    if (stageEl.scrollHeight > stageEl.clientHeight + 1) stageEl.style.height = `${stageEl.scrollHeight}px`
  } else {
    fitBox.style.transform = ''
    fitBox.style.marginTop = ''
    stageEl.style.height = ''
    const natural = fitBox.scrollHeight
    const s = Math.max(SHELL.minScale, Math.min(1, avail / Math.max(1, natural)))
    fitBox.style.transform = s < 1 ? `scale(${s})` : ''
    const spare = (size === 'wide' || size === 'mid') && s === 1 ? avail - natural : 0
    if (spare > 24) fitBox.style.marginTop = `${Math.floor(spare / 2)}px`
    stageEl.style.height = s < 1 ? `${Math.ceil(natural * s)}px` : spare > 24 ? `${avail}px` : ''
  }
  const pinH = pin.offsetHeight
  root.dataset.sticky = size === 'narrow' && pinH <= h * (SHELL.pinShare + 0.04) ? 'on' : 'off'
  document.documentElement.style.scrollPaddingTop = root.dataset.sticky === 'on' ? `${pinH + 8}px` : ''
}

function focus(card, phase) {
  if (!card) return
  if (size === 'wide' || size === 'mid') { card.scrollIntoView({ block: 'nearest' }); return }
  if (size === 'narrow') {
    const target = phase === 'reveal' ? card.querySelector('.lm-predict-result') ?? card : card
    if (root.dataset.sticky === 'on') { target.scrollIntoView({ block: 'nearest' }); return }
    const top = pin.getBoundingClientRect().top + scrollY - 4
    const bottom = target.getBoundingClientRect().bottom + scrollY + 8
    scrollTo({ top: Math.max(0, Math.max(top, Math.min(bottom - innerHeight, top + pin.offsetHeight * 0.5))) })
    if (target.getBoundingClientRect().bottom > innerHeight) scrollTo({ top: Math.max(0, bottom - innerHeight) })
    return
  }
  if (phase === 'bet') card.scrollIntoView({ block: 'nearest' })
  else scrollTo({ top: Math.max(0, pin.getBoundingClientRect().top + scrollY - 4) })
}

function result(text, ok) {
  if (!noteEl) return
  noteEl.hidden = false
  noteEl.className = `lm-stage-note ${ok ? 'is-right' : 'is-wrong'}`
  noteEl.textContent = text
  noteEl.dataset.src = 'ui'
  fit()
}

export const shell = {
  get size() { return size },
  get asks() { build(); return asks },
  focus, result, fit,
}

kit.shell = {
  get size() { return size },
  stage: () => stageEl,
  asks: () => asks,
  note: () => noteEl,
  pin: () => pin,
}

stage.on('init', () => { if (root && size === 'wide') setSide(stage.get('shell:side', true) !== false, false) })

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build)
else build()
