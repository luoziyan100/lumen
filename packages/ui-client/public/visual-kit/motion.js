/**
 * [INPUT]: stage.js 的 kit 根对象；浏览器的 prefers-reduced-motion
 * [OUTPUT]: tween(ms, step(e, k), { done }) → { cancel }、ease(k)、reduced()、probe(name, read)、motionRead()；
 *           登记 kit.motion = { hold(k | null), active(), read() } 给 look
 * [POS]: 全部补间的唯一时钟。揭晓跳到那一刻、3D 相机飞行、页面自己的过渡都走这里，所以：
 *        系统开着「减少动态效果」时一律直接到位；look 调 kit.motion.hold(0.5) 能把正在走和接下来开始的补间都停在半程，
 *        不靠 sleep 盲截。会动的东西用 data-motion="名字" 声明（3D 物体用 probe 登记投影位置），look 在中点读它们的位置与角度。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { kit } from './stage.js'

const running = new Set()
const probes = new Map()
let held = null

export const ease = k => k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2
export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** 走一段补间。ms 为 0 或减少动态效果时同步到位。 */
export function tween(ms, step, { done } = {}) {
  const t = { ms, step, done, t0: performance.now(), k: 0, off: false }
  const finish = () => { t.off = true; running.delete(t); step(1, 1); done?.() }
  if (!ms || reduced()) { finish(); return { cancel() {} } }
  running.add(t)
  const frame = now => {
    if (t.off) return
    if (held !== null) { t.k = held; t.t0 = now - held * ms }
    else t.k = Math.min(1, (now - t.t0) / ms)
    step(ease(t.k), t.k)
    if (t.k >= 1 && held === null) finish()
    else requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
  return { cancel() { t.off = true; running.delete(t) } }
}

/** 页面或组件登记一个会动的东西：read() 返回 [x, y, 角度] 的屏幕量。 */
export function probe(name, read) { probes.set(name, read) }

function readElement(el) {
  const r = el.getBoundingClientRect()
  let angle = 0
  if (el instanceof SVGLineElement) angle = Math.atan2(el.y2.baseVal.value - el.y1.baseVal.value, el.x2.baseVal.value - el.x1.baseVal.value)
  else {
    const m = el.getCTM?.()
    if (m) angle = Math.atan2(m.b, m.a)
  }
  return [r.left + r.width / 2, r.top + r.height / 2, angle]
}

export function motionRead() {
  const out = {}
  document.querySelectorAll('[data-motion]').forEach((el, i) => { out[el.dataset.motion + (out[el.dataset.motion] ? `#${i}` : '')] = readElement(el) })
  for (const [name, read] of probes) out[name] = read()
  return out
}

kit.motion = {
  hold(k) { held = k === null ? null : Math.max(0, Math.min(1, k)); if (held === null) for (const t of running) t.t0 = performance.now() - t.k * t.ms },
  active: () => running.size,
  read: motionRead,
}
