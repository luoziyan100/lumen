/**
 * [INPUT]: stage.js 的 kit 根对象（kit.moments 登记表）；motion.js 的 tween
 * [OUTPUT]: register(kind, id, { go, read })、goMoment(moment, { ms })、checkMoment(moment) → { ok, parts }、readMoment(moment)
 * [POS]: 「那一刻」的唯一调度点。一道题问的是主画面的某一刻：步进条停在哪一步、参数取什么值、相机朝哪看。
 *        步进条、参数、3D 场景各自登记驱动；predict 揭晓时调 goMoment 把主画面带到那一刻，look 用 checkMoment 按声明核对（P6）。
 *        去那一刻是补间，不是瞬移：步进条走最后一步（离得更远就先落到目标前一步，再走完这一步，免得 700ms 里刷过几十步看不清），数值参数插值过去，相机由 scene3d 自己飞，三者共用一段 700ms 的时钟；
 *        开关和选项类参数在起点就切换（它们没有中间值）；起点已经等于终点的部分不动。减少动态效果时直接到位。
 *        moment 形状：{ step: 位置, stepper?: id }、{ params: { 名: 值 } }、{ camera: 视角名, scene?: id }，三者可以并用。
 *        页面揭晓时重建步进条也没关系：同 id 后登记的驱动覆盖先登记的，揭晓后的调度总落在最新的那一个上。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { kit } from './stage.js'
import { tween } from './motion.js'

const KINDS = ['step', 'params', 'camera']
export const MOMENT_MS = 700
const STEP_SPAN = 1

export function register(kind, id, driver) {
  (kit.moments[kind] ??= {})[id] = driver
}

function drivers(moment) {
  const out = []
  if (moment.step !== undefined) out.push(['step', moment.stepper ?? 'steps', moment.step])
  if (moment.params) out.push(['params', 'params', moment.params])
  if (moment.camera !== undefined) out.push(['camera', moment.scene ?? 'scene', moment.camera])
  return out
}

export function validMoment(moment) {
  return !!moment && typeof moment === 'object' && Object.keys(moment).some(k => KINDS.includes(k))
}

const num = v => typeof v === 'number' && Number.isFinite(v)
const lerp = (a, b, e) => a + (b - a) * e

export function goMoment(moment, { ms = MOMENT_MS } = {}) {
  let stepFrom = null, stepTo = null, stepDrv = null, numFrom = {}, numTo = {}, paramDrv = null
  for (const [kind, id, want] of drivers(moment)) {
    const d = kit.moments[kind]?.[id]
    if (!d) continue
    if (kind === 'camera') { d.go(want, { ms }); continue }
    if (kind === 'step') {
      const from = d.read()
      if (num(from) && from !== want) { stepFrom = Math.abs(want - from) > STEP_SPAN ? want - Math.sign(want - from) * STEP_SPAN : from; stepTo = want; stepDrv = d }
      continue
    }
    const now = d.read(), jump = {}
    for (const [k, v] of Object.entries(want)) {
      if (num(v) && num(now[k])) { if (now[k] !== v) { numFrom[k] = now[k]; numTo[k] = v } }
      else if (now[k] !== v) jump[k] = v
    }
    if (Object.keys(jump).length) d.go(jump)
    paramDrv = d
  }
  const keys = Object.keys(numTo)
  if (!stepDrv && !keys.length) return
  tween(ms, e => {
    if (stepDrv) stepDrv.go(lerp(stepFrom, stepTo, e))
    if (keys.length) paramDrv.go(Object.fromEntries(keys.map(k => [k, e === 1 ? numTo[k] : lerp(numFrom[k], numTo[k], e)])))
  })
}

/** 按声明读出各驱动此刻的值（look 在补间的起点、中点、终点各读一次）。 */
export function readMoment(moment) {
  return drivers(moment).map(([kind, id]) => ({ kind, id, got: kit.moments[kind]?.[id]?.read() ?? null }))
}

const close = (a, b) => num(a) && num(b) ? Math.abs(a - b) <= 0.011 * Math.max(1, Math.abs(b)) : a === b

export function checkMoment(moment) {
  const parts = drivers(moment).map(([kind, id, want]) => {
    const d = kit.moments[kind]?.[id]
    if (!d) return { kind, id, want, got: null, ok: false, why: `没有登记 ${kind}「${id}」的驱动` }
    const got = d.read()
    const ok = kind === 'params' ? Object.entries(want).every(([k, v]) => close(got?.[k], v)) : close(got, want)
    return { kind, id, want, got, ok }
  })
  return { ok: parts.length > 0 && parts.every(p => p.ok), parts }
}
