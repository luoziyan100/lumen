/**
 * [INPUT]: none
 * [OUTPUT]: VISUAL_GUIDE (the Lumen visual handbook, ≤10KB, returned by visual_guide); VISUAL_GUIDE_EXAMPLE (the example's page, answers and data, which the tests run through visual_write's static check)
 * [POS]: the Lumen edition of the stage's manual.md. Beliefs first, then the loop with run_code → visual_write → visual_look (the sandbox's python has only the standard library and node runs ES modules;
 *        the first version goes out once the page's numbers exist), the kit's parts, and one complete example.
 *        The example lives in code so the guide and the check cannot drift apart: visual.test.ts feeds it to checkVisualHtml
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */

const EXAMPLE_HTML = `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><title>一半一半地少</title></head>
<body>
<div class="lm-shell">
  <aside class="lm-side"><div id="legend"></div></aside>
  <main class="lm-main">
    <h1 class="lm-title">一半一半地少</h1>
    <p class="lm-sub" id="lead"></p>
    <div class="lm-stage"><div id="read" class="lm-sub"></div><div id="plot"></div></div>
  </main>
</div>
<script type="module">
import { stage, predict, legend, glyph, fold, pinned, params, handle, same, data } from '@lumen/kit'
import { plot } from '@lumen/kit/plot.js'

await stage.ready({ title: '半衰期' })
const run = await data.load('out/decay.json')
const { n, fast, slow, mid_p } = run.data
const $ = id => document.getElementById(id)
const b = v => Object.assign(document.createElement('b'), { textContent: v })
const mine = v => { const el = b(v); el.dataset.src = 'input'; return el }

$('lead').append('原文说：', pinned('每个原子每一步衰变的概率固定为 p', { page: 1, quote: '每个原子每一步衰变的概率固定为 p' }), '。拖动图上的时间线。')
const side = legend($('legend'), { rows: [
  { sym: 'fast', glyph: glyph.line({ color: 'accent' }), text: '衰变快的一组' },
  { sym: 'slow', glyph: glyph.line({ color: 'ink-2' }), text: '衰变慢的一组' },
  { sym: 'mid', glyph: glyph.line({ color: 'blue', width: 3 }), text: '你要猜的那组，揭晓后出现' },
  { sym: 'half', glyph: glyph.dash({ color: 'ink-3' }), text: '剩一半的高度' },
  { sym: 't', glyph: glyph.line({ color: 'ink' }), text: '时间线，拖它读数' },
] })
side.append(fold('每条线怎么来的', [data.mark(b(n), run), ' 个原子逐个掷骰子，每步掷一次。']))

const p = params(null, [{ name: 't', type: 'range', label: '第几步', min: 0, max: 40, step: 1, default: 0 }])
let shown = [{ id: 'fast', sym: 'fast', points: fast.curve, color: 'accent' }, { id: 'slow', sym: 'slow', points: slow.curve, color: 'ink-2' }]
const view = plot($('plot'), { src: run, height: 300, x: { domain: [0, 40], label: '步数' }, y: { domain: [0, n], label: '剩下的原子' }, series: shown, hlines: [{ y: n / 2, sym: 'half' }] })

function draw() {
  const t = p.values.t, at = s => s.points.find(q => q[0] === t)[1]
  view.update({ series: shown, vlines: [{ x: t, sym: 't', color: 'ink', dash: 'none', motion: 't' }], dots: shown.map(s => ({ x: t, y: at(s), color: s.color, q: s.id })) })
  const name = { fast: '快的', slow: '慢的', mid: '你猜的那组' }
  $('read').replaceChildren('第 ', mine(t), ' 步：', ...shown.flatMap(s => [name[s.id], ' 剩 ', same(data.mark(b(at(s)), run), s.id, at(s)), '　']))
}
handle(view.svg, { label: '拖动时间线', drag: pt => p.set('t', view.x.invert(pt.x)), tap: pt => p.set('t', view.x.invert(pt.x)) })
p.on(draw)
draw()

predict({
  id: 'half', kind: 'value', question: \`衰变概率 p = \${mid_p} 的那组，大约第几步剩下一半？\`, src: run,
  min: 0, max: 40, step: 1, unit: '步', moment: { params: { t: { from: 'answer' } } },
}).onReveal(r => { shown = [...shown, { id: 'mid', sym: 'mid', points: r.reveal.data.curve, color: 'blue', width: 3 }]; draw() })

stage.rendered()
</script>
</body>
</html>`

const EXAMPLE_ANSWERS = {
  half: {
    kind: 'value', answer: { from: 'sealed/half.json#half_step' }, tolerance: 1,
    reveal: { text: '模拟里到第 {half_step} 步只剩 {left} 个原子。蓝线就是这次模拟：前面掉得快、后面掉得慢。', data: { from: 'sealed/half.json' } },
  },
}

export const VISUAL_GUIDE_EXAMPLE = {
  html: EXAMPLE_HTML,
  answers: EXAMPLE_ANSWERS,
  visible: { 'out/decay.json': JSON.stringify({ n: 1000, mid_p: 0.08, fast: { curve: [[0, 1000]] }, slow: { curve: [[0, 1000]] } }) },
  sealed: { 'sealed/half.json': JSON.stringify({ half_step: 8, left: 497, curve: [[0, 1000]] }) },
}

export const VISUAL_GUIDE = `# Lumen 可视化手册

你写一个 HTML 页面，宿主把它装进断网沙箱，占满中栏的「可视化」。每份材料一件，新的一版替换旧的，上一版留给用户回退。

## 一、信念

1. **一个贯穿到底的画面。** 论文的核心机制落在一个画面上，每个元素都在它上面发生。
2. **先猜再揭晓。** 题目卡在主画面旁边，押注与揭晓时两者同屏。松手就押，当场揭晓，画面走到题目问的那一刻。
3. **手要能改机制。** 拖、点、调的是数据或机制本身（换一个参数、关掉一个部件、喂进另一种输入），画面跟着算出来的结果变；只转视角、缩放不算。
4. **变化有过程。** 从一处到另一处要走过去，人看见中间才看得懂变化。
5. **控件长在它控制的东西上。** 侧栏只留画面里摸不到的量。
6. **安静的画面，翻得到的依据。** 来路藏在悬停与「依据」开关里；「推断」「示意」紧贴它修饰的东西，常显。
7. **数字有来路，同一个量处处同值。** 钉原文页码、来自 run_code 的真实计算，或标示意。
8. **少说。** 一种符号一句短话；长说明折起来。2D 说得清就不用 3D；上了 3D，要有地面、厚度和光。
9. **亲眼看过再交。** 每写一版就用 visual_look 看截图，对照自检报告改，看懂了再交。

## 二、工作循环

1. read_material 按页读原文，找那一个画面和一道值得猜的题。
2. 用 run_code 算数：产物用相对路径写进工作区（页面读的放 out/，答案放 sealed/）。记下返回的 runPath。python 只有标准库；node 是 ES 模块，用 import。算出页面要的数就先交一版，再按 visual_look 改。
3. visual_write({ itemId, title, html, files: [{ path: 'out/x.json', run }], sealedFiles: [{ path: 'sealed/y.json', run }], answers })。
4. visual_look({ itemId })：零错误、截图里看得懂，才算过。不过就改，再写一版。

## 三、kit（\`import … from '@lumen/kit'\`）

- 骨架：\`.lm-shell\` > \`.lm-side\`（读法）+ \`.lm-main\`（标题、\`.lm-stage\` 主画面、可选 \`.lm-dock\` 放步进条）。壳子按中栏大小排版，题目卡不写位置。3D 与画布的 \`.lm-stage\` 加 \`data-fit="fill"\`。中栏窄时页面原尺寸单列滚动、题目卡贴底，不缩小：不写死宽度，字号不小于 11px；题目问的那一处放在主画面上部。
- \`await stage.ready({title})\` 先行；画完调 \`stage.rendered()\`。清空元素用 \`el.replaceChildren()\`。页面单独一个进程：同步循环连续跑过 1 秒会被打断并报行号；一次长的同步计算（不含循环的深递归、大排序）没法打断，页面卡住画不出来，15 秒后判失败，挪进 run_code。
- 颜色只用主题变量：paper panel sunk ink ink-2 ink-3 line accent blue green red violet yellow，各色另有 -soft；数据系列用 blue green red violet yellow accent。CSS、style、SVG 的 fill / stroke 写 \`var(--lm-blue)\`；kit 参数写名字 \`'blue'\`；canvas 与 three.js 用 \`stage.color('blue')\` 取当前值，在 \`stage.on('theme', draw)\` 里重画（换明暗不重开页面）。写死的十六进制、rgb()、hsl()、颜色名一律拒收；transparent、currentColor、inherit 可用。
- \`legend(el, {rows})\`：row 为 \`{sym, glyph, text}\`；画面元素标同名 \`data-sym\`。\`fold(标题, 内容)\` 折起长说明。
- \`pinned(text, {page, quote})\`：引文照抄成字面量，至少 8 字，不跨行；服务按那一页核对。
- \`inferred(x)\`、\`illustrative(x)\`：放进画面里它修饰的那句话或标签。
- \`data.load(path)\` 读 files 里交来的文件（JSON 自动解析，带运行记录）；\`data.mark(el, run)\` 标真数据。
- \`predict(spec)\`：kind 为 choice（options）、value（min max step unit）、curve（x、y）。\`moment\` 必填：\`{step}\`、\`{params}\`、\`{camera}\`，值可写 \`{from: 'answer'}\`。真相只在 \`.onReveal(r => …)\` 里画。
- answers：\`{id: {kind, answer, tolerance?, reveal: {text, data}, secrets?, source?}}\`；值可写 \`{"from": "sealed/x.json#键"}\`。secrets 是揭晓前不许出现在页面和公开文件里的字。
- \`params(null, specs)\` → \`p.values.名\`、\`p.set(名, 值)\`；声明的每个参数都要读到。\`handle(el, {drag(pt), tap(pt)})\` 把画面元素变成控件。
- \`stepper(el, {steps, onStep(i, t)})\`：t∈[0,1) 是这一步走了多少，画 i 与 i+1 之间的插值。
- 会动的东西标 \`data-motion="名"\`（plot 的 dots/vlines 写 \`motion\`，3D 用 \`s.track(物体, 名)\`）。\`tween(ms, e => …)\` 400–900ms。
- \`bars(el, rows, {src, max, format})\`；\`same(el, 量名, 值)\`；\`calc(name, fn, {check: [{args: [x], expect: y}, …]})\`：check 是 run_code 用另一种写法算出的样本数组，不是函数。
- \`@lumen/kit/plot.js\`：\`plot(el, {src, x, y, series, dots, vlines, hlines})\` → \`{svg, x, y, update}\`。
- \`@lumen/kit/scene3d.js\`：\`scene3d(el, {camera, views, ground})\`。灯与地面由主题给；形体只用工厂 \`slab\`、\`tube\`、\`sphere\`、\`material(色, {opacity, glow})\`，**不要 new THREE.*Light / *Material**。\`major(物体, 名)\` 登记主要物体（标签避开它们；默认取景收紧到全部形体），\`label(物体, 文字)\` 带引线放旁边。
- \`@lumen/kit/math.js\`：\`tex(el, 式, {pin})\`。

来路只认直接包住数字的那个元素的 \`data-src\`：pin / data / calc:名 / illus / input / ui。

## 四、自检报告（visual_look）

errors 必须为空；warnings 逐条想一想。manipulations 列出每个参数和画面控件改的是 data 还是 view：至少一处要是 data。

## 五、范例

answers：

\`\`\`json
${JSON.stringify(EXAMPLE_ANSWERS, null, 1)}
\`\`\`

page.html：

\`\`\`html
${EXAMPLE_HTML}
\`\`\`
`
