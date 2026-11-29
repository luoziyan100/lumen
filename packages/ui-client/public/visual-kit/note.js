/**
 * [INPUT]: 无（只用 DOM）
 * [OUTPUT]: inferred(content) → <span class="lm-infer">；illustrative(content) → <span class="lm-illus" data-src="illus">
 * [POS]: 「推断」与「示意」的唯一写法。它们是底线：「依据」开关关着，也留一个常显的小上标，
 *        让人分得清哪句是论文说的、哪句是补的。上标只是一个浅色的字，不用彩色胶囊。
 *        示意里直接写的数字算有来路（illus）；推断不给数字放行，推断里的数仍要钉出处或来自计算。
 *        content 是字符串或节点；basis.js 在「依据」开着时给它们加框。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

function wrap(className, word, content) {
  const span = document.createElement('span')
  span.className = className
  span.append(content)
  const sup = document.createElement('sup')
  sup.className = 'lm-mark'
  sup.textContent = word
  span.append(sup)
  return span
}

export const inferred = content => wrap('lm-infer', '推断', content)

export function illustrative(content) {
  const span = wrap('lm-illus', '示意', content)
  span.dataset.src = 'illus'
  return span
}
