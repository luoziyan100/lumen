/**
 * [INPUT]: nothing; plain strings the fixture model hands to run_code and visual_write
 * [OUTPUT]: RING_QUOTE (the PDF's line the page pins), RING_DATA (the node script that writes out/ring.json and sealed/pick.json), RING_PAGE (a 3D + prediction page: a ring of sampled points,
 *           the current point as the one major object, the step as a declared param whose height reading is data-marked, one choice question whose moment is step 6, one illustrative mark in the lead so the floor and basis audits have a visible target), RING_ANSWERS (the sealed answer),
 *           BROKEN_PAGE (the same page with a runtime throw after stage.ready, for the failure line),
 *           THEME_PAGE (the same page plus a canvas painted with stage.color('red') and repainted on stage.on('theme'), an SVG filled with var(--lm-blue), and window.__born / __draws / __p
 *           so a light/dark switch can be seen to repaint in place instead of reloading)
 * [POS]: ui-assert-visuals.mts's visual, kept apart so the suite stays readable. It passes visual_write's static check, so the browser sees what a model would write
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
export const RING_QUOTE = 'A point on the circle turns with the angle theta'

export const RING_DATA = `import fs from 'node:fs'
fs.mkdirSync('out', { recursive: true }); fs.mkdirSync('sealed', { recursive: true })
const points = Array.from({ length: 12 }, (_, i) => [Math.cos(i * Math.PI / 6), Math.sin(i * Math.PI / 6)].map(v => Math.round(v * 1000) / 1000))
fs.writeFileSync('out/ring.json', JSON.stringify({ points }))
fs.writeFileSync('sealed/pick.json', JSON.stringify({ half_turn: 'zero' }))
console.log('ok')`

export const RING_PAGE = `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><title>圆上的点</title>
<style>#scene { height: 100%; min-height: 240px; border: 1px solid var(--lm-line); border-radius: 8px; }</style></head>
<body>
<div class="lm-shell">
  <aside class="lm-side"><div id="legend"></div></aside>
  <main class="lm-main">
    <h1 class="lm-title">圆上的点</h1>
    <p class="lm-sub" id="lead"></p>
    <div class="lm-stage" data-fit="fill"><div id="scene"></div></div>
    <div class="lm-dock"><div id="read" class="lm-sub"></div><div id="params"></div></div>
  </main>
</div>
<script type="module">
import { stage, predict, legend, glyph, pinned, params, data, illustrative } from '@lumen/kit'
import { scene3d } from '@lumen/kit/scene3d.js'

await stage.ready({ title: '圆上的点' })
const ring = await data.load('out/ring.json')
const pts = ring.data.points
const $ = id => document.getElementById(id)
const b = v => Object.assign(document.createElement('b'), { textContent: v })
$('lead').append(pinned('${RING_QUOTE}', { page: 1, quote: '${RING_QUOTE}' }), ' ', illustrative('点距为示意'))
legend($('legend'), { rows: [
  { sym: 'dot', glyph: glyph.dot({ color: 'accent' }), text: '当前的点' },
] })
const p = params($('params'), [{ name: 'step', type: 'range', label: '转到第几步', min: 0, max: 11, step: 1, default: 0 }])
const s = scene3d($('scene'), { camera: { position: [3, 2, 5] }, src: ring, ground: { size: 4, step: 0.25, y: -1.1 } })
for (const [x, y] of pts) s.sphere(0.035, { color: 'ink-3', at: [x, y, 0] })
const dot = s.track(s.major(s.sphere(0.09, { color: 'accent' }), '当前的点'), 'dot')
s.label(dot, '当前的点', { sym: 'dot', color: 'accent' })
function draw() {
  const i = p.values.step, at = pts[i]
  dot.position.set(at[0], at[1], 0)
  const step = b(String(i))
  step.dataset.src = 'input'
  $('read').replaceChildren('第 ', step, ' 步，高度 ', data.mark(b(at[1].toFixed(2)), ring))
}
p.on(draw)
draw()
predict({ id: 'half', kind: 'choice', question: '转到一半时，点的高度是多少？', moment: { params: { step: 6 } },
  options: [{ value: 'top', label: '最高' }, { value: 'zero', label: '回到零' }, { value: 'bottom', label: '最低' }] })
stage.rendered()
</script>
</body>
</html>`

export const RING_ANSWERS = {
  half: { kind: 'choice', answer: { from: 'sealed/pick.json#half_turn' }, reveal: { text: '转半圈回到水平线上，高度回到零。' }, secrets: ['回到水平线上'] },
}

export const BROKEN_PAGE = RING_PAGE.replace("const ring = await data.load('out/ring.json')", "const ring = await data.load('out/ring.json')\nif (ring) throw new Error('broken-on-purpose')")

export const THEME_PAGE = RING_PAGE.replace('\nstage.rendered()\n', `
const swatch = Object.assign(document.createElement('canvas'), { id: 'swatch', width: 24, height: 24 })
$('read').after(swatch)
swatch.insertAdjacentHTML('afterend', '<svg id="mark" width="24" height="24"><rect width="24" height="24" fill="var(--lm-blue)"/></svg>')
Object.assign(window, { __born: Math.random(), __draws: 0, __p: p })
function paint() {
  const pen = swatch.getContext('2d')
  pen.fillStyle = stage.color('red')
  pen.fillRect(0, 0, 24, 24)
  window.__draws++
}
paint()
stage.on('theme', paint)
stage.rendered()
`)
