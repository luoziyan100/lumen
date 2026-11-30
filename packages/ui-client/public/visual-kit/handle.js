/**
 * [INPUT]: stage.js 的 kit 登记（kit.handles）
 * [OUTPUT]: handle(target, { drag(pt, start, e), tap(pt, e), label }) → target
 * [POS]: 控件长在它控制的东西上。主画面里的元素（SVG 图形、HTML 块、3D 画布）声明成拖拽柄或点击目标，
 *        回调里调 params.set / stage.save，状态就和侧栏参数走同一份 lumenParams 与宿主保存，刷新照样恢复。
 *        pt 是目标自己的坐标：SVG 元素用所在 svg 的用户坐标，HTML 元素用相对自身左上角的像素。
 *        按下后移动超过 3px 算拖，否则算点。目标带 data-handle，页内自检 audit.js 据此派发指针事件操弄一次，核对改的是数据还是视图（W1）。
 *        键盘：可聚焦，回车等于点一下。页内自检（audit.js）派发合成指针事件，没有真实指针可捕获，捕获失败照常走拖拽。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { kit } from './stage.js'

function local(target, e) {
  if (target instanceof SVGElement) {
    const svg = target.ownerSVGElement ?? target
    const m = svg.getScreenCTM()?.inverse()
    if (m) { const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m); return { x: p.x, y: p.y } }
  }
  const r = target.getBoundingClientRect()
  return { x: e.clientX - r.left, y: e.clientY - r.top }
}

export function handle(target, { drag, tap, label } = {}) {
  target.dataset.handle = drag ? 'drag' : 'tap'
  target.classList.add(drag ? 'lm-handle-drag' : 'lm-handle-tap')
  if (label) target.setAttribute('aria-label', label)
  target.setAttribute('tabindex', '0')
  let start = null, moved = false
  target.addEventListener('pointerdown', e => {
    start = local(target, e); moved = false
    try { target.setPointerCapture?.(e.pointerId) } catch { }
    e.preventDefault()
  })
  target.addEventListener('pointermove', e => {
    if (!start) return
    const pt = local(target, e)
    if (!moved && Math.hypot(pt.x - start.x, pt.y - start.y) < 3) return
    moved = true
    drag?.(pt, start, e)
  })
  const end = e => {
    if (start && !moved) tap?.(start, e)
    start = null
  }
  target.addEventListener('pointerup', end)
  target.addEventListener('pointercancel', () => { start = null })
  target.addEventListener('keydown', e => { if (e.key === 'Enter') tap?.({ x: 0, y: 0 }, e) })
  kit.handles.push({ el: target, kind: target.dataset.handle, label: label ?? '' })
  return target
}
