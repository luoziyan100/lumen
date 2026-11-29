/**
 * [INPUT]: stage.js 的 kit 登记（legends）
 * [OUTPUT]: legend(el, { title, rows }) —— 读法栏；glyph —— 画小图例的助手（line / dash / dot / ring / box / arrow / text / svg）；
 *           fold(title, body) → <details>：长说明默认折起，点开才看；LEGEND_LIMIT
 * [POS]: 「怎么看这张图」。一行 = 一个符号 + 一句话，照 5190 左栏「怎么看这座塔」的写法。
 *        页面给画面里的元素标 data-sym="名字"，读法栏的 row.sym 用同一个名字；check.js 据此报「声明了符号却没说明」（P4）。
 *        row 可以只有 heading（分组小标题）。text 可以是字符串，也可以是节点（例如含出处钉的句子）；
 *        说明里有数字时给 row.src（data.load 的结果或 'illus' 等），数字才有来路。
 *        一种符号一行短句：中文不超过 20 字，英文不超过 60 个字符，超了就报 error（开发模式下进控制台，look 直接失败）。
 *        模型规则、推导这类长话不进读法栏，放进 fold，默认折起。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { kit } from './stage.js'
import { mark } from './data.js'
import { report } from './check.js'

export const LEGEND_LIMIT = { zh: 20, en: 60 }
const CJK = /[\u3400-\u9fff]/

/** 一行读法有多长：去掉推断/示意的小上标；含中文按去空白后的字数，纯英文按字符数。 */
function measure(text) {
  let t = text
  if (typeof text !== 'string') {
    const c = text.cloneNode(true)
    for (const m of c.querySelectorAll?.('.lm-mark') ?? []) m.remove()
    t = c.textContent
  }
  if (CJK.test(t)) return { n: [...t.replace(/\s+/g, '')].length, limit: LEGEND_LIMIT.zh, unit: '字' }
  return { n: t.replace(/\s+/g, ' ').trim().length, limit: LEGEND_LIMIT.en, unit: '个字符' }
}

const NS = 'http://www.w3.org/2000/svg'
const col = c => (c ?? 'ink').startsWith('#') || c.startsWith('var(') || c.startsWith('rgb') ? c : `var(--lm-${c})`

function svg(inner, w = 28, h = 14) {
  const s = document.createElementNS(NS, 'svg')
  s.setAttribute('viewBox', `0 0 ${w} ${h}`)
  s.setAttribute('width', String(w))
  s.setAttribute('height', String(h))
  s.innerHTML = inner
  return s
}

export const glyph = {
  line: ({ color = 'ink', width = 2, dash = '' } = {}) => svg(`<line x1="2" y1="7" x2="26" y2="7" stroke="${col(color)}" stroke-width="${width}" stroke-dasharray="${dash}" stroke-linecap="round"/>`),
  dash: ({ color = 'ink', width = 2 } = {}) => glyph.line({ color, width, dash: '4 3' }),
  dot: ({ color = 'ink', r = 4 } = {}) => svg(`<circle cx="14" cy="7" r="${r}" fill="${col(color)}"/>`),
  ring: ({ color = 'ink', r = 4.5, width = 1.5 } = {}) => svg(`<circle cx="14" cy="7" r="${r}" fill="none" stroke="${col(color)}" stroke-width="${width}"/>`),
  box: ({ fill = 'accent-soft', stroke = 'accent' } = {}) => svg(`<rect x="3" y="2" width="22" height="10" rx="2" fill="${col(fill)}" stroke="${col(stroke)}"/>`),
  arrow: ({ color = 'ink', width = 2 } = {}) => svg(`<line x1="3" y1="7" x2="22" y2="7" stroke="${col(color)}" stroke-width="${width}"/><path d="M20 3 L26 7 L20 11 Z" fill="${col(color)}"/>`),
  text: (t, { color = 'ink', bg = 'none' } = {}) => {
    const span = document.createElement('span')
    span.className = 'lm-glyph-text'
    span.textContent = t
    span.style.color = col(color)
    if (bg !== 'none') span.style.background = col(bg)
    return span
  },
  svg: (markup, w, h) => svg(markup, w, h),
}

export function legend(el, { title = '怎么看这张图', rows = [] } = {}) {
  el.classList.add('lm-legend')
  el.replaceChildren()
  const h = document.createElement('h3')
  h.textContent = title
  el.append(h)
  for (const row of rows) {
    if (row.heading) {
      const g = document.createElement('h4')
      g.textContent = row.heading
      el.append(g)
      continue
    }
    const div = document.createElement('div')
    div.className = 'lm-legend-row'
    if (row.sym) div.dataset.legendFor = row.sym
    const g = document.createElement('span')
    g.className = 'lm-glyph'
    if (row.glyph) g.append(typeof row.glyph === 'function' ? row.glyph() : row.glyph)
    const t = document.createElement('span')
    t.className = 'lm-legend-text'
    t.append(row.text ?? '')
    const len = measure(row.text ?? '')
    if (len.n > len.limit) report('error', 'legend-long', `读法栏「${row.sym ?? ''}」这一行 ${len.n} ${len.unit}，超过 ${len.limit}：一种符号一句短话，长说明放进 fold`, { sym: row.sym, n: len.n })
    if (row.src?.path) mark(t, row.src)
    else if (typeof row.src === 'string') t.dataset.src = row.src
    div.append(g, t)
    el.append(div)
  }
  kit.legends.push({ el, rows })
  return el
}

/** 长说明默认折起：模型规则、推导、来龙去脉。 */
export function fold(title, body) {
  const d = document.createElement('details')
  d.className = 'lm-fold'
  const sm = document.createElement('summary')
  sm.textContent = title
  d.append(sm)
  const inner = document.createElement('div')
  inner.className = 'lm-fold-body'
  for (const part of [].concat(body)) inner.append(part)
  d.append(inner)
  return d
}
