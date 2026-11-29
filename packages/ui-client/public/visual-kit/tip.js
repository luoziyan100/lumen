/**
 * [INPUT]: 无（只用 DOM）
 * [OUTPUT]: tip(target, content) —— 给元素挂悬停说明；content 是字符串、节点或返回它们的函数
 * [POS]: kit 唯一的悬停层，出处钉（引文）与真数据（运行记录）共用；一页只有一个浮层元素
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
let layer

function show(target, content) {
  layer ??= Object.assign(document.body.appendChild(document.createElement('div')), { className: 'lm-tip', role: 'tooltip' })
  const body = typeof content === 'function' ? content() : content
  layer.replaceChildren(typeof body === 'string' ? document.createTextNode(body) : body)
  layer.hidden = false
  const r = target.getBoundingClientRect(), t = layer.getBoundingClientRect()
  const left = Math.min(Math.max(8, r.left + r.width / 2 - t.width / 2), innerWidth - t.width - 8)
  const top = r.bottom + 8 + t.height < innerHeight ? r.bottom + 6 : r.top - t.height - 6
  layer.style.left = `${left}px`
  layer.style.top = `${Math.max(8, top)}px`
}
function hide() { if (layer) layer.hidden = true }

export function tip(target, content) {
  target.addEventListener('pointerenter', () => show(target, content))
  target.addEventListener('pointerleave', hide)
  target.addEventListener('focus', () => show(target, content))
  target.addEventListener('blur', hide)
}
