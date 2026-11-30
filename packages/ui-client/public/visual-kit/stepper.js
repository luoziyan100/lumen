/**
 * [INPUT]: stage.js 的状态保存；moment.js 的 register 与 MOMENT_MS；motion.js 的 tween
 * [OUTPUT]: stepper(el, { id, steps, ms, onStep(i, t, pos, cause) }) → { go(pos), play(), pause(), get index, get pos }
 * [POS]: 步进条：播放、暂停、单步、拖动、倍速，照 5190「3D 真身」底栏。
 *        位置是连续量 pos ∈ [0, n-1]：整数部分是第几步，小数部分是这一步走了多少，onStep(i, t, pos, cause) 每帧拿到它，动画因此能停在半步。
 *        cause 说明这次为什么回调：init（开页）、play（播放中）、step（单步）、drag（拖动）、go（程序跳转）、moment（揭晓后跳到题目问的那一刻）、button（播放键或倍速，位置没变）；
 *        导览类页面只在 play / step / drag 时改画面，开页与按倍速时不覆盖人自己拧的值。
 *        拖动条先读出拖到的值再暂停（暂停会重画，先暂停就把拖到的值冲回原位）。
 *        单步按钮不瞬移：用 motion 的补间从当前位置走到下一步（MOMENT_MS），中间每帧照样回调，所以画面的变化有过程；拖动跟手，不补间。
 *        停下的位置存进宿主，刷新后回到原处。计数文字与倍速按钮各自标 data-src="ui"。登记 moment 驱动 step（按 id），题目可以声明 moment = { step }。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { stage } from './stage.js'
import { register, MOMENT_MS } from './moment.js'
import { tween } from './motion.js'

const SPEEDS = [0.5, 1, 2]

export function stepper(el, { id = 'steps', steps, ms = 1600, onStep }) {
  const n = steps.length
  let pos = Math.min(n - 1, Math.max(0, Number(stage.get(id, 0)) || 0))
  let speed = 1, playing = false, raf = 0, prevT = 0
  el.classList.add('lm-stepper')
  el.innerHTML = `<button type="button" class="lm-btn lm-play" aria-label="播放">▶</button>
    <button type="button" class="lm-btn" data-d="-1" aria-label="上一步">‹</button>
    <button type="button" class="lm-btn" data-d="1" aria-label="下一步">›</button>
    <input type="range" min="0" max="${n - 1}" step="0.01" aria-label="拖动到某一步">
    <span class="lm-step-label" data-src="ui"></span>
    <span class="lm-seg">${SPEEDS.map(s => `<button type="button" data-src="ui" data-speed="${s}">${s}×</button>`).join('')}</span>`
  const playBtn = el.querySelector('.lm-play'), range = el.querySelector('input'), label = el.querySelector('.lm-step-label')

  function render(cause = 'init') {
    const i = Math.min(n - 1, Math.floor(pos + 1e-9)), t = pos - i
    range.value = String(pos)
    label.textContent = `${i + 1} / ${n}　${steps[i]}`
    playBtn.textContent = playing ? '❚❚' : '▶'
    playBtn.setAttribute('aria-label', playing ? '暂停' : '播放')
    for (const b of el.querySelectorAll('[data-speed]')) b.setAttribute('aria-pressed', String(Number(b.dataset.speed) === speed))
    onStep?.(i, t, pos, cause)
  }
  function go(p, cause = 'go') { pos = Math.min(n - 1, Math.max(0, p)); stage.save(id, Math.round(pos * 100) / 100); render(cause) }
  function tick(now) {
    const dt = prevT ? now - prevT : 0
    prevT = now
    const next = pos + dt / ms * speed
    if (next >= n - 1) { go(n - 1, 'play'); pause(); return }
    go(next, 'play')
    raf = requestAnimationFrame(tick)
  }
  function play() { if (pos >= n - 1) go(0, 'play'); playing = true; prevT = 0; raf = requestAnimationFrame(tick); render('button') }
  function pause() { playing = false; cancelAnimationFrame(raf); render('button') }

  playBtn.onclick = () => playing ? pause() : play()
  let walk = null
  for (const b of el.querySelectorAll('[data-d]')) b.onclick = () => {
    pause()
    walk?.cancel()
    const from = pos, to = Math.min(n - 1, Math.max(0, Number(b.dataset.d) > 0 ? Math.floor(pos + 1e-9) + 1 : Math.ceil(pos - 1e-9) - 1))
    if (to !== from) walk = tween(MOMENT_MS, e => go(from + (to - from) * e, 'step'), { done: () => { walk = null } })
  }
  range.oninput = () => { const v = Number(range.value); pause(); walk?.cancel(); go(v, 'drag') }
  for (const b of el.querySelectorAll('[data-speed]')) b.onclick = () => { speed = Number(b.dataset.speed); render('button') }
  register('step', id, { go: p => { pause(); go(p, 'moment') }, read: () => pos })
  render()
  return { go, play, pause, get index() { return Math.floor(pos + 1e-9) }, get pos() { return pos } }
}
