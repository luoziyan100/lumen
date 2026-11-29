/**
 * [INPUT]: check.js 的 same（声明同一个量）与 report；data.js 的 mark
 * [OUTPUT]: bars(el, rows, { max, format, src, sym }) → { update(rows) }；rows = [{ key, label, value, q?, sym? }]
 * [POS]: 对比条、概率条。默认规则写在这里，不写在页面里：
 *        数值紧贴条尾，不留一大段空白；「最看好」的高亮只在唯一最大时出现，打平时谁都不亮；
 *        数值的来路由 src 给（data.load 的结果、'calc:名字' 或其他 data-src 值），q 让它与画面上的同一个量对账。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { same, report } from './check.js'
import { mark } from './data.js'

const pct = v => `${(100 * v).toFixed(1)}%`

export function bars(el, rows, { max = 1, format = pct, src, sym } = {}) {
  if (!src) report('error', 'bars', '对比条缺 src：数值从哪来（data.load 的结果、"calc:名字" 或 "illus"）')
  el.classList.add('lm-bars')
  if (sym) el.dataset.sym = sym
  function update(next) {
    const top = Math.max(...next.map(r => r.value))
    const unique = next.filter(r => Math.abs(r.value - top) < 1e-9).length === 1
    el.replaceChildren(...next.flatMap(r => {
      const name = Object.assign(document.createElement('span'), { className: 'lm-bars-k', textContent: r.label ?? r.key })
      const track = Object.assign(document.createElement('span'), { className: 'lm-bars-track' })
      const bar = Object.assign(document.createElement('span'), { className: `lm-bars-bar${unique && r.value === top ? ' is-top' : ''}` })
      bar.style.width = `calc((100% - 56px) * ${Math.max(0, Math.min(1, r.value / max))})`
      if (r.sym) bar.dataset.sym = r.sym
      const val = Object.assign(document.createElement('span'), { className: 'lm-bars-v', textContent: format(r.value) })
      if (src?.path) mark(val, src)
      else if (typeof src === 'string') val.dataset.src = src
      track.append(bar, r.q ? same(val, r.q, r.value) : val)
      return [name, track]
    }))
  }
  update(rows)
  return { update }
}
