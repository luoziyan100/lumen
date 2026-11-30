/**
 * [INPUT]: stage.js 的 stage.goto 与 kit 登记；tip.js 的悬停层；check.js 的 report
 * [OUTPUT]: pin(target, { page, quote })、pinned(text, { page, quote }) → <span>
 * [POS]: 出处钉。钉上之后，直接写在目标里的数字算「有出处」（data-src="pin"）。默认安静：正文里没有虚线、底色和页码上标；
 *        悬停或键盘聚焦才显示第几页与引文，点击或回车发出「落回第 N 页」。宿主「依据」开着时，basis.js 才把页码显在画面上。
 *        每个钉登记在 __lumenKit.pins，引文是字面量，visual_write 的静态检查用论文逐页原文按 quoteFound 规则（NFKC、忽略空白）核对它确实在那一页。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { kit, stage } from './stage.js'
import { tip } from './tip.js'
import { report } from './check.js'

const QUOTE_MIN = 8

function card(page, quote) {
  const div = document.createElement('div')
  div.innerHTML = '<div class="lm-tip-k"></div><div class="lm-tip-q"></div><div class="lm-tip-hint">点击落回原文这一页</div>'
  div.firstChild.textContent = `原文第 ${page} 页`
  div.children[1].textContent = `「${quote}」`
  return div
}

export function pin(target, { page, quote }) {
  if (!Number.isInteger(page) || page < 1) report('error', 'pin', `出处钉的页码要是正整数：${page}`)
  const q = String(quote ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim()
  if (q.length < QUOTE_MIN) report('error', 'pin', `出处钉的引文太短（${q.length} 字），至少 ${QUOTE_MIN} 字才核对得了：「${q}」`)
  target.dataset.src = 'pin'
  target.dataset.page = String(page)
  target.dataset.quote = q
  target.classList.add('lm-pinned')
  kit.pins.push({ page, quote: q, text: target.textContent.trim().slice(0, 60) })
  if (!(target instanceof SVGElement)) target.tabIndex = 0
  tip(target, () => card(page, q))
  target.addEventListener('click', e => { e.stopPropagation(); stage.goto(page, q) })
  target.addEventListener('keydown', e => { if (e.key === 'Enter') stage.goto(page, q) })
  return target
}

export function pinned(text, ref) {
  const span = document.createElement('span')
  span.textContent = text
  return pin(span, ref)
}
