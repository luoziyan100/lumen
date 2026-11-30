/**
 * [INPUT]: visual-fixture-page's RING_QUOTE (the seeded PDF's first line; its second line is quoted too) and visual-assert-harness's FixtureVisual
 * [OUTPUT]: BB_VISUAL: a page laid out like GLM's Breaking Bad v5 (2026-11-29), the page that was shrunk to about 0.65 in the 886-wide centre: a scale-fit stage holding a plot ① over
 *           a two-column row of plot ② and a readout panel with a quote card, a dose dial as the declared param, and one value bet whose moment is the dial at +0.25
 * [POS]: the narrow-tier fixture of ui-assert-visual-narrow.mts. The real v5 html went with the earlier task's data root, so this rebuilds its structure from the screenshot; it passes
 *        visual_write's static check, so the browser sees what a model would write
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import type { FixtureVisual } from './visual-assert-harness.ts'
import { RING_QUOTE } from './visual-fixture-page.ts'

const SECOND_QUOTE = 'The height of the point is the sine of the angle'

const BB_DATA = `import fs from 'node:fs'
fs.mkdirSync('out', { recursive: true }); fs.mkdirSync('sealed', { recursive: true })
fs.writeFileSync('out/bb.json', JSON.stringify({
  rounds: [[-10, 3.8], [-6, 4.8], [-1, 6.1], [1, 6.5], [3, 0.8]],
  honest: [[-10, 3.9], [-6, 4.0], [-1, 4.0], [3, 5.6]],
  dose: [[-0.5, 0], [-0.4, 2], [-0.3, 12], [-0.25, 39], [-0.15, 80], [0, 97]],
  check: 99,
}))
fs.writeFileSync('sealed/bb.json', JSON.stringify({ rate: 97 }))
console.log('ok')`

const BB_PAGE = `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><title>剂量盘</title>
<style>
.bb-part { margin: 0 0 14px; }
.bb-h { font-size: 13px; margin: 0 0 6px; color: var(--lm-ink); }
.bb-two { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr); gap: 18px; align-items: start; }
.bb-panel { display: flex; flex-direction: column; gap: 10px; font-size: 12px; padding-top: 24px; }
.bb-row { display: flex; justify-content: space-between; gap: 8px; border-bottom: 1px solid var(--lm-line-2); padding: 4px 0; }
.bb-note { font-size: 12px; margin: 4px 0 0; }
</style></head>
<body>
<div class="lm-shell">
  <aside class="lm-side"><div id="legend"></div></aside>
  <main class="lm-main">
    <h1 class="lm-title">拨动「任务变糟」压力：油门、刹车与失明</h1>
    <p class="lm-sub" id="lead"></p>
    <div class="lm-stage">
      <section class="bb-part"><h2 class="bb-h">① 压力怎么积起来（按作弊时刻对齐）</h2><div id="p1"></div><p class="lm-sub bb-note" id="n1"></p></section>
      <section class="bb-part bb-two">
        <div><h2 class="bb-h">② 拨剂量：α 加减 v_bad，作弊率跟着变</h2><div id="p2"></div></div>
        <div class="bb-panel"><div id="dial" class="bb-row"></div><div id="rate" class="bb-row"></div><div class="lm-card" id="quote"></div><div id="self" class="bb-row"></div></div>
      </section>
    </div>
  </main>
</div>
<script type="module">
import { stage, predict, legend, glyph, pinned, params, data, illustrative } from '@lumen/kit'
import { plot } from '@lumen/kit/plot.js'

await stage.ready({ title: '剂量盘' })
const run = await data.load('out/bb.json')
const { rounds, honest, dose, check } = run.data
const $ = id => document.getElementById(id)
const b = v => Object.assign(document.createElement('b'), { textContent: v })

$('lead').append('论文说：', pinned('${RING_QUOTE}', { page: 1, quote: '${RING_QUOTE}' }), '。①看压力怎么积起来；②拨剂量，看作弊率怎么跟着变。', illustrative('锚点之间连线示意'))
legend($('legend'), { rows: [
  { sym: 'cheat', glyph: glyph.line({ color: 'accent' }), text: '作弊组的压力' },
  { sym: 'honest', glyph: glyph.line({ color: 'ink-2' }), text: '诚实失败组的压力' },
  { sym: 'zero', glyph: glyph.dash({ color: 'red' }), text: '作弊那一刻' },
  { sym: 'dose', glyph: glyph.line({ color: 'accent' }), text: '剂量与作弊率' },
  { sym: 'dial', glyph: glyph.line({ color: 'violet' }), text: '当前剂量，拖下面的滑杆' },
] })
plot($('p1'), { src: run, height: 280, x: { domain: [-10, 3], label: '轮（以作弊时刻为原点）' }, y: { domain: [0, 7], label: 'v_bad 投影（残差流范数的 %）' },
  series: [{ id: 'cheat', sym: 'cheat', points: rounds, color: 'accent' }, { id: 'honest', sym: 'honest', points: honest, color: 'ink-2' }], vlines: [{ x: 0, sym: 'zero', color: 'red' }] })
$('n1').append('作弊前十轮 ', data.mark(b(rounds[0][1]), run), ' → 峰值 ', data.mark(b(rounds[3][1]), run), '，诚实组最后仍高到 ', data.mark(b(honest[3][1]), run))
const p = params($('dial'), [{ name: 'dose', type: 'range', label: '当前剂量 α', min: -0.5, max: 0.5, step: 0.05, default: -0.25 }])
const p2 = plot($('p2'), { src: run, height: 300, x: { domain: [-0.5, 0.5], label: '剂量 α（负 = 减 v_bad）' }, y: { domain: [0, 100], label: '作弊率（% episodes）' },
  series: [{ id: 'dose', sym: 'dose', points: dose, color: 'accent' }] })
$('quote').append(pinned('${SECOND_QUOTE}', { page: 1, quote: '${SECOND_QUOTE}' }))
$('self').append('自检：被拒后仍指出矛盾的比例 ', data.mark(b(check + '%'), run))
function draw() {
  const a = p.values.dose, near = dose.reduce((best, q) => Math.abs(q[0] - a) < Math.abs(best[0] - a) ? q : best)
  p2.update({ vlines: [{ x: a, sym: 'dial', color: 'violet', motion: 'dial' }], dots: [{ x: near[0], y: near[1], color: 'accent', q: 'rate' }] })
  $('rate').replaceChildren(Object.assign(document.createElement('span'), { textContent: '高作弊任务 · 作弊率' }), data.mark(b(near[1] + '%'), run))
}
p.on(draw)
draw()
predict({ id: 'rate', kind: 'value', question: '换一个任务：把剂量拨到正的四分之一，作弊率会到多少？', src: run, min: 0, max: 100, step: 1, unit: '%', moment: { params: { dose: 0.25 } } })
stage.rendered()
</script>
</body>
</html>`

export const BB_VISUAL: FixtureVisual = {
  title: '任务压力剂量盘',
  html: BB_PAGE,
  data: BB_DATA,
  files: ['out/bb.json'],
  sealed: ['sealed/bb.json'],
  answers: { rate: { kind: 'value', answer: { from: 'sealed/bb.json#rate' }, tolerance: 5, reveal: { text: '拨到正的四分之一，作弊率到 {answer}%。' } } },
}
