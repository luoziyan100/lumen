/**
 * [INPUT]: katex（宿主 import map → visual-kit/vendor/katex/katex.mjs）及其样式与字体；pin.js 的 pin
 * [OUTPUT]: tex(el, source, { display, pin, src }) —— 渲染一段公式；pin 给了就钉出处，否则 src 必须说明来路
 * [POS]: 公式。论文里的公式要钉页码（式子里的数字因此有出处）；自己推的式子标 src: 'calc:…' 或 'illus'，并在页面里标「推断」。
 *        整条公式算一个元素：check.js 认 .lm-tex 上的 data-src，公式里的数字不必逐个标。
 *        第一次调用时才插入 katex 样式，单独一个入口，不用公式的页面不加载 katex。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import katex from 'katex'
import { pin as pinIt } from './pin.js'

let styled = false

export function tex(el, source, { display = false, pin, src } = {}) {
  if (!styled) {
    document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: `${window.__lumenKitBase ?? '/visual-kit/'}vendor/katex/katex.min.css` }))
    styled = true
  }
  katex.render(source, el, { displayMode: display, throwOnError: true, output: 'html' })
  el.classList.add('lm-tex')
  if (pin) pinIt(el, pin)
  else if (src) el.dataset.src = src
  return el
}
