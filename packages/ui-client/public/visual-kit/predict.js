/**
 * [INPUT]: stage.js 的 send / on / predictions（宿主交回的押注与揭晓记录）与 kit 登记；check.js 的 report；pin.js 的 pin；
 *          data.js 的 mark；moment.js 的 goMoment / checkMoment
 * [OUTPUT]: predict(spec) 或 predict(el, spec) → { status, onReveal(fn), open() }；spec = { id, kind: 'choice'|'value'|'curve', question, moment, src?, ... }
 *           choice：options [{ value, label }]；value：min/max/step/unit；curve：x { domain, label, grid? }（grid 缺省为定义域上均匀 21 点；窄档画板压矮成 320×130，给主画面让高度）、y { domain, label }；
 *           moment：这道题问的是主画面的哪一刻（见 moment.js），必填；值可以写 { from: 'answer' } 或 { from: 'data.键' }，揭晓时换成真值；
 *           题目里有数字时给 src
 * [POS]: 轻打赌。没有「锁定」也没有「揭晓」按钮：点下选项、放开滑块、画完曲线，就算押注，宿主立刻判定并揭晓。
 *        答案只在宿主的 sealed/answers.json，押注之前页面根本没有它（P2）。
 *        揭晓时先跑页面的 onReveal（画真相、亮对比），再把主画面带到题目声明的那一刻（P6）。状态在宿主，刷新后停在原处。
 *        题目卡默认住在壳子的题目槽里（不传 el 时自动放进去）；槽里一次只展开一道，其余收成一行，点开切换。
 *        押下与揭晓时请壳子把该看的放进视口（shell.focus），揭晓的一句结论同时贴到主画面角上（tiny 档才显出来）。
 *        __lumenKit.predictions[id] 给 look 用：open() 展开这道；autoGuess() 走真实控件押一次；momentCheck() 按声明核对主画面。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { kit, stage } from './stage.js'
import { report } from './check.js'
import { pin } from './pin.js'
import { mark as markData } from './data.js'
import { goMoment, checkMoment, validMoment } from './moment.js'
import { shell } from './shell.js'

const NS = 'http://www.w3.org/2000/svg'
const fmtNum = v => String(+Number(v).toPrecision(4))

const cards = []
function activate(card) {
  for (const c of cards) c.el.classList.toggle('is-folded', c !== card)
}

export function predict(el, spec) {
  if (!(el instanceof Element)) { spec = el ?? spec; el = document.createElement('div'); shell.asks.append(el) }
  const { id, kind, question, moment } = spec
  if (!id || !['choice', 'value', 'curve'].includes(kind)) report('error', 'predict', `预测「${id}」的 kind 只能是 choice / value / curve`)
  if (!validMoment(moment)) report('error', 'predict', `预测「${id}」没有声明它问的那一刻：给 moment = { step } / { params } / { camera }`)
  const saved = stage.predictions[id]
  let status = saved?.revealed ? 'revealed' : 'open'
  let resolved = null
  const revealFns = new Set()

  el.classList.add('lm-predict')
  el.dataset.predict = id
  el.innerHTML = `<div class="lm-predict-head"><span class="lm-chip">先猜</span><span class="lm-predict-q"></span></div>
    <div class="lm-predict-body"></div>
    <div class="lm-predict-result" hidden></div>`
  const q = el.querySelector('.lm-predict-q')
  q.textContent = question
  if (spec.src?.path) markData(q, spec.src)
  else if (typeof spec.src === 'string') q.dataset.src = spec.src
  const body = el.querySelector('.lm-predict-body')
  const resultEl = el.querySelector('.lm-predict-result')
  const card = { el, id }
  cards.push(card)
  el.querySelector('.lm-predict-head').addEventListener('click', () => { if (el.classList.contains('is-folded')) { activate(card); shell.fit() } })
  const firstOpen = cards.find(c => !stage.predictions[c.id]?.revealed) ?? cards[0]
  activate(firstOpen)

  // ---- 三种押法：控件松手即押注 ----
  const bet = g => {
    if (status !== 'open' || g === null) return
    status = 'betting'
    input.disable(true)
    stage.send('bet', { id, kind, question, guess: g })
  }
  const input = kind === 'choice' ? choiceInput(body, spec, bet) : kind === 'value' ? valueInput(body, spec, bet) : curveInput(body, spec, bet)

  function describe(g) {
    if (g === null || g === undefined) return ''
    if (kind === 'choice') return spec.options.find(o => o.value === g)?.label ?? g
    if (kind === 'value') return `${fmtNum(g)}${spec.unit ? ' ' + spec.unit : ''}`
    return '你画的那条线'
  }

  stage.on('error', m => { if (m.id === id) { report('error', 'predict', `预测「${id}」：${m.message}`); status = 'open'; input.disable(false) } })
  stage.on('revealed', m => { if (m.id === id) showResult(m, true) })

  function showResult(m, fresh) {
    status = 'revealed'
    input.set(m.guess)
    input.disable(true)
    input.showAnswer?.(m.answer)
    resultEl.hidden = false
    resultEl.className = `lm-predict-result ${m.correct ? 'is-right' : 'is-wrong'}`
    resultEl.innerHTML = '<div class="lm-predict-verdict"></div><div class="lm-predict-why"></div>'
    const verdict = resultEl.children[0]
    verdict.dataset.src = 'ui'
    verdict.textContent = kind === 'curve' ? (m.correct ? '✓ 形状对了。实线是真的。' : '✗ 差得有点远。实线是真的。')
      : `${m.correct ? '✓ 猜对了' : '✗ 没猜中'}：${describe(m.answer)}${m.correct ? '' : `（你押 ${describe(m.guess)}）`}`
    const why = resultEl.children[1]
    why.textContent = m.reveal?.text ?? ''
    const src = m.source ?? {}
    for (const node of [verdict, why]) {
      if (src.kind === 'data') { node.dataset.src = 'data'; node.dataset.file = src.file }
      else if (src.kind === 'illus') node.dataset.src = 'illus'
    }
    if (src.kind === 'pin') for (const node of [verdict, why]) pin(node, { page: src.page, quote: src.quote })
    const payload = { id, ...m }
    for (const fn of revealFns) fn(payload)
    resolved = resolveMoment(moment, m)
    shell.result(verdict.textContent, m.correct)
    if (fresh) {
      activate(card)
      queueMicrotask(() => { if (resolved) goMoment(resolved); shell.focus(el, 'reveal') })
    }
  }

  kit.predictions[id] = {
    id, kind, question, moment,
    get status() { return status },
    open() { activate(card); shell.fit(); shell.focus(el, 'bet') },
    card: () => el,
    result: () => resultEl,
    autoGuess() { if (status === 'open') input.auto() },
    momentCheck: () => checkMoment(resolved ?? moment ?? {}),
  }
  if (status === 'revealed') showResult({ ...saved.revealed, guess: saved.guess }, false)
  return {
    get status() { return status },
    open() { activate(card) },
    onReveal(fn) {
      revealFns.add(fn)
      if (status === 'revealed' && saved?.revealed) queueMicrotask(() => fn({ id, ...saved.revealed, guess: saved.guess }))
    },
  }
}

/** moment 里的 { from: 'answer' } / { from: 'data.键' } 在揭晓时换成真值：问「哪一刻」的题，揭晓才知道是哪一刻。 */
function resolveMoment(moment, m) {
  if (!moment) return null
  const walk = v => {
    if (v && typeof v === 'object' && typeof v.from === 'string') {
      if (v.from === 'answer') return m.answer
      return v.from.replace(/^data\./, '').split('.').reduce((o, k) => o?.[k], m.reveal?.data)
    }
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]))
    return v
  }
  return walk(moment)
}

// ---- 选一个 ----
function choiceInput(body, spec, onChange) {
  const wrap = document.createElement('div')
  wrap.className = 'lm-choice'
  const buttons = spec.options.map(o => {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: o.label })
    b.dataset.value = o.value
    b.dataset.src = 'input'
    b.onclick = () => { set(o.value); onChange(o.value) }
    wrap.append(b)
    return b
  })
  body.append(wrap)
  let current = null
  function set(v) { current = v; for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.value === v)) }
  return {
    set,
    disable(d) { for (const b of buttons) b.disabled = d },
    auto() { buttons[0].click() },
    showAnswer(a) { for (const b of buttons) b.classList.toggle('is-answer', b.dataset.value === a) },
  }
}

// ---- 拖一个值 ----
function valueInput(body, spec, onChange) {
  const wrap = document.createElement('div')
  wrap.className = 'lm-value'
  const input = Object.assign(document.createElement('input'), { type: 'range', min: spec.min, max: spec.max, step: spec.step ?? (spec.max - spec.min) / 100 })
  const out = document.createElement('output')
  out.dataset.src = 'input'
  out.textContent = '拖动，松手即押'
  const marks = document.createElement('div')
  marks.className = 'lm-value-ends'
  marks.innerHTML = '<span data-src="ui"></span><span data-src="ui"></span>'
  marks.children[0].textContent = fmtNum(spec.min)
  marks.children[1].textContent = `${fmtNum(spec.max)}${spec.unit ? ' ' + spec.unit : ''}`
  input.oninput = () => { out.textContent = `${fmtNum(input.value)}${spec.unit ? ' ' + spec.unit : ''}` }
  input.onchange = () => onChange(Number(input.value))
  wrap.append(input, out, marks)
  body.append(wrap)
  return {
    set(v) { if (v === null || v === undefined) return; input.value = v; out.textContent = `${fmtNum(v)}${spec.unit ? ' ' + spec.unit : ''}` },
    disable(d) { input.disabled = d },
    auto() { input.value = spec.min + (spec.max - spec.min) * 0.3; input.oninput(); input.onchange() },
  }
}

// ---- 画一条猜测曲线 ----
function curveInput(body, spec, onChange) {
  const W = 320, H = shell.size === 'narrow' || shell.size === 'tiny' ? 130 : 180, m = { l: 34, r: 10, t: 10, b: 30 }
  const [x0, x1] = spec.x.domain, [y0, y1] = spec.y.domain
  const grid = spec.x.grid ?? Array.from({ length: 21 }, (_, k) => x0 + (x1 - x0) * k / 20)
  const sx = x => m.l + (x - x0) / (x1 - x0) * (W - m.l - m.r)
  const sy = y => H - m.b - (y - y0) / (y1 - y0) * (H - m.t - m.b)
  const iy = py => y0 + (H - m.b - py) / (H - m.t - m.b) * (y1 - y0)
  const svg = document.createElementNS(NS, 'svg')
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`)
  svg.classList.add('lm-curve')
  svg.innerHTML = `<rect x="${m.l}" y="${m.t}" width="${W - m.l - m.r}" height="${H - m.t - m.b}" class="lm-curve-bg"/>
    <text x="${m.l - 4}" y="${m.t + 8}" text-anchor="end" class="lm-axis-t"></text>
    <text x="${m.l - 4}" y="${H - m.b}" text-anchor="end" class="lm-axis-t"></text>
    <text x="${m.l}" y="${H - m.b + 13}" class="lm-axis-t"></text>
    <text x="${W - m.r}" y="${H - m.b + 13}" text-anchor="end" class="lm-axis-t"></text>
    <text x="${(m.l + W - m.r) / 2}" y="${H - 4}" text-anchor="middle" class="lm-axis-label"></text>
    <polyline class="lm-curve-answer" fill="none"/><polyline class="lm-curve-guess" fill="none"/>
    <text class="lm-curve-hint" x="${(m.l + W - m.r) / 2}" y="${(m.t + H - m.b) / 2}" text-anchor="middle">一笔画出你猜的形状，松手即押</text>`
  const t = svg.querySelectorAll('text')
  for (const n of t) n.dataset.src = 'ui'
  t[0].textContent = fmtNum(y1); t[1].textContent = fmtNum(y0); t[2].textContent = fmtNum(x0); t[3].textContent = fmtNum(x1)
  t[4].textContent = spec.x.label ?? ''
  const cap = document.createElement('div')
  cap.className = 'lm-curve-ylabel'
  cap.textContent = `纵轴：${spec.y.label ?? ''}`
  cap.dataset.src = 'ui'
  body.append(cap, svg)
  const ys = grid.map(() => null)
  let disabled = false, drawing = false, last = -1
  const guessLine = svg.querySelector('.lm-curve-guess'), hint = svg.querySelector('.lm-curve-hint')

  function filled() {
    const known = ys.map((y, i) => [i, y]).filter(([, y]) => y !== null)
    if (known.length < 2) return null
    return ys.map((y, i) => {
      if (y !== null) return y
      const before = known.filter(([k]) => k < i).pop(), after = known.find(([k]) => k > i)
      if (!before) return after[1]
      if (!after) return before[1]
      return before[1] + (after[1] - before[1]) * (i - before[0]) / (after[0] - before[0])
    })
  }
  function draw() {
    const f = filled()
    hint.style.display = ys.some(y => y !== null) ? 'none' : ''
    guessLine.setAttribute('points', (f ?? ys).map((y, i) => y === null ? '' : `${sx(grid[i])},${sy(y)}`).filter(Boolean).join(' '))
  }
  function at(e) {
    const r = svg.getBoundingClientRect()
    const px = (e.clientX - r.left) / r.width * W, py = (e.clientY - r.top) / r.height * H
    let i = 0
    for (let k = 1; k < grid.length; k++) if (Math.abs(sx(grid[k]) - px) < Math.abs(sx(grid[i]) - px)) i = k
    const y = Math.min(y1, Math.max(y0, iy(py)))
    if (last >= 0 && last !== i) {
      const a = Math.min(last, i), b = Math.max(last, i), ya = ys[last]
      for (let k = a + 1; k < b; k++) ys[k] = ya + (y - ya) * (k - last) / (i - last)
    }
    ys[i] = y
    last = i
    draw()
  }
  svg.addEventListener('pointerdown', e => { if (disabled) return; drawing = true; last = -1; svg.setPointerCapture(e.pointerId); at(e) })
  svg.addEventListener('pointermove', e => { if (drawing && !disabled) at(e) })
  const covered = () => ys.filter(y => y !== null).length >= Math.ceil(grid.length / 2)
  svg.addEventListener('pointerup', () => { if (drawing) { drawing = false; if (covered()) onChange({ x: [...grid], y: filled() }) } })
  return {
    set(g) { if (g?.y) { g.y.forEach((y, i) => { ys[i] = y }); draw() } },
    disable(d) { disabled = d; svg.classList.toggle('is-locked', d) },
    auto() { grid.forEach((_, i) => { ys[i] = y0 + (y1 - y0) * (0.8 - 0.6 * i / (grid.length - 1)) }); draw(); onChange({ x: [...grid], y: filled() }) },
    showAnswer(a) {
      if (!a?.x) return
      svg.querySelector('.lm-curve-answer').setAttribute('points', a.x.map((x, i) => `${sx(x)},${sy(Math.min(y1, Math.max(y0, a.y[i])))}`).join(' '))
    },
  }
}
