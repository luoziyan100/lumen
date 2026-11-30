/**
 * [INPUT]: stage.js 的 kit 登记（moments、predictions、handles、shell、motion、setBasis、basisAudit、quietAudit）；check.js 的 report 与 runChecks
 * [OUTPUT]: audit() → 自检报告：size（容器与档位）、errors / warnings（文字）、numbers（来路分布与缺来路的数）、legend、overlaps、same、
 *           motion（步进条半步时有没有东西停在两端之间）、screen（每道未揭晓的题押注那一屏主画面与题目卡是否同时完整；已揭晓的看结果；narrow 与 tiny 档题目卡贴底，主画面顶边露在卡片上方即过，下部被盖住记 warning）、
 *           type（字号底线：.lm-shell 里看得见的字按实际渲染大小不小于 TYPE_FLOOR_PX = 11px，上标、依据贴片、提示层不算；小了记 warning）、
 *           floor（「依据」关着时安静、推断/示意的常显上标、首屏底线）、basis（「依据」开着时每项都有框）、manipulations（每个参数、每个画面控件、相机改的是 data 还是 view）
 * [POS]: 舞台离线眼睛 look.mjs 的页内版（Lumen 里没有 Playwright 眼睛，检查全在页内），visual_look 经宿主把它交给模型。只在宿主说这一版还没自检过时跑一次，不押注（押注是用户的动作），
 *        跑时页面用 clip-path 隐身：visibility 会继承给每个元素，可见性判断（底线、依据）就全判成看不见，
 *       
 *        动过的参数、相机、「依据」与滚动全部复原。分类规则：一次操弄后，带 data / calc 来路的数或 same() 登记的量变了算 data；只有画面（DOM、补间位置、相机）变了算 view；都没变算 none。
 *        至少一处要是 data（W1），否则记 error
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { kit } from './stage.js'
import { report, runChecks } from './check.js'

const frames = (n = 2) => new Promise(ok => { const step = k => k ? requestAnimationFrame(() => step(k - 1)) : ok(); step(n) })
const wait = ms => new Promise(ok => setTimeout(ok, ms))
const moved = (a, b) => !!a && !!b && (Math.hypot(a[0] - b[0], a[1] - b[1]) > 2 || Math.abs(a[2] - b[2]) > 0.02)

function hash(text) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619) }
  return (h >>> 0).toString(36)
}

function dataPrint() {
  const parts = []
  for (const el of document.querySelectorAll('[data-src^="data"], [data-src^="calc"]')) parts.push(el.textContent.trim())
  for (const el of document.querySelectorAll('[data-q]')) parts.push(`${el.dataset.q}=${el.dataset.qv}`)
  return hash(parts.join('|'))
}

function viewPrint() {
  const cams = Object.values(kit.moments.camera ?? {}).map(d => { try { return JSON.stringify(d.read()) } catch { return '' } })
  return hash(document.body.innerHTML + JSON.stringify(kit.motion?.read?.() ?? {}) + cams.join('|'))
}

const prints = () => ({ data: dataPrint(), view: viewPrint() })
const effect = (a, b) => a.data !== b.data ? 'data' : a.view !== b.view ? 'view' : 'none'

function paramValues() {
  return Object.entries(kit.moments.params ?? {}).map(([id, d]) => [id, d, d.read()])
}

function alternative(spec, value) {
  if (!spec) return typeof value === 'boolean' ? !value : undefined
  if (spec.type === 'toggle') return !value
  if (spec.type === 'choice') return spec.options.find(o => o.value !== value)?.value
  return value === spec.max ? spec.min : spec.max
}

async function manipulations() {
  const out = []
  const restore = paramValues()
  for (const [id, driver, values] of restore) for (const name of Object.keys(values)) {
    const spec = driver.specs?.find(s => s.name === name), next = alternative(spec, values[name])
    if (next === undefined) continue
    const before = prints()
    driver.go({ [name]: next })
    await frames(); await wait(60)
    out.push({ kind: 'param', name: id === 'params' ? name : `${id}.${name}`, label: spec?.label ?? name, effect: effect(before, prints()) })
    driver.go({ [name]: values[name] })
    await frames()
  }
  for (const h of kit.handles.filter(h => !h.camera).slice(0, 6)) {
    const r = h.el.getBoundingClientRect()
    if (!r.width || !r.height) continue
    const at = h.at?.() ?? { x: r.left + r.width / 2, y: r.top + r.height / 2 }, before = prints()
    h.hold?.(true)
    const fire = (type, x, y) => h.el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1, isPrimary: true }))
    fire('pointerdown', at.x, at.y)
    if (h.kind === 'drag') for (let k = 1; k <= 6; k++) fire('pointermove', at.x + k * Math.min(8, r.width / 12), at.y)
    fire('pointerup', at.x + (h.kind === 'drag' ? 6 * Math.min(8, r.width / 12) : 0), at.y)
    h.hold?.(false)
    await frames(); await wait(60)
    out.push({ kind: 'handle', name: h.label || h.el.id || h.el.tagName.toLowerCase(), label: h.label, effect: effect(before, prints()) })
    for (const [, driver, values] of restore) driver.go(values)
    await frames()
  }
  for (const id of Object.keys(kit.moments.camera ?? {})) out.push({ kind: 'camera', name: id, label: '转动视角', effect: 'view' })
  if (!out.length) report('error', 'manipulate', '画面里没有可以直接操弄的东西：用 handle 把画面元素变成控件，或用 params 声明能改机制的量')
  else if (!out.some(m => m.effect === 'data')) report('error', 'manipulate', `所有操弄都只改视图（${out.map(m => `${m.label || m.name}：${m.effect}`).join('，')}）；至少一处要改数据或干预机制，画面跟着算出来的结果变`)
  for (const m of out) if (m.effect === 'none' && m.kind !== 'camera') report('warning', 'manipulate', `「${m.label || m.name}」动了之后画面没有任何变化`)
  return out
}

async function stepperMotion() {
  const d = Object.values(kit.moments.step ?? {})[0]
  if (!d || !kit.motion) return null
  const p0 = d.read(), tries = []
  for (const a of [0, 1, 2]) {
    d.go(a); await frames(); const A = kit.motion.read()
    d.go(a + 0.5); await frames(); const M = kit.motion.read()
    d.go(a + 1); await frames(); const B = kit.motion.read()
    if (d.read() < a + 1 - 1e-6) break
    tries.push(Object.keys(M).filter(k => A[k] && B[k] && moved(M[k], A[k]) && moved(M[k], B[k])))
  }
  d.go(p0); await frames()
  const ok = !tries.length || tries.some(keys => keys.length > 0)
  if (!ok) report('error', 'motion', '步进条走到半步时，画面上没有一个标了 data-motion 的东西停在两端之间：画 i 与 i+1 之间的插值，给会动的东西标 data-motion')
  return { steps: tries.length, moving: [...new Set(tries.flat())], ok }
}

async function screens() {
  const full = el => { if (!el || el.hidden) return false; const r = el.getBoundingClientRect(); return r.height > 0 && r.top >= -2 && r.left >= -2 && r.bottom <= innerHeight + 2 && r.right <= innerWidth + 2 }
  const out = [], active = Object.values(kit.predictions).find(p => !p.card?.()?.classList.contains('is-folded'))
  for (const [id, p] of Object.entries(kit.predictions)) {
    const revealed = p.status === 'revealed'
    if (!revealed) p.open?.()
    await frames(); await wait(120)
    const stageEl = kit.shell?.stage?.() ?? document.querySelector('.lm-stage')
    const other = revealed ? (kit.shell?.size === 'tiny' ? full(kit.shell.note()) : full(p.result?.())) : full(p.card?.())
    let stageOk = full(stageEl), under = false
    if ((kit.shell?.size === 'narrow' || kit.shell?.size === 'tiny') && stageEl) {
      const r = stageEl.getBoundingClientRect(), slot = kit.shell.asks().getBoundingClientRect().top
      stageOk = r.top >= -2 && r.top < slot - 80
      under = r.bottom > slot + 2
      if (stageOk && under) report('warning', 'screen', `窄栏下题目「${id}」${revealed ? '揭晓' : '押注'}那一屏，主画面下部在题目卡后面，要滚着看：主画面再紧凑些，题目问的那一处放在上部`)
    }
    out.push({ id, phase: revealed ? 'reveal' : 'bet', stage: stageOk, other, ok: stageOk && other, ...(under ? { under } : {}) })
    if (!(stageOk && other)) report('error', 'screen', `题目「${id}」${revealed ? '揭晓' : '押注'}那一屏，主画面${stageOk ? '' : '没有完整露出'}${stageOk || other ? '' : '，'}${other ? '' : `${revealed ? '结果' : '题目卡'}没有完整露出`}：缩小主画面或改用壳子的题目槽`)
    scrollTo(0, 0)
    document.querySelector('.lm-main')?.scrollTo?.(0, 0)
  }
  active?.open?.()
  scrollTo(0, 0)
  return out
}

function floor() {
  const q = kit.quietAudit?.()
  if (!q) return null
  if (!q.floorOk) report('error', 'floor', `页面用了推断/示意（${q.used} 处），首屏却看不到一个常显标记：标记放在它修饰的东西旁边，不进折叠`)
  for (const n of q.noisy) report('error', 'floor', `「依据」关着，「${n.text}」仍画着${n.line ? '虚线' : ''}${n.bg ? '底色' : ''}`)
  for (const m of q.marks) if (!m.visible || m.capsule) report('error', 'floor', `${m.kind === 'infer' ? '推断' : '示意'}「${m.text}」${m.visible ? '的上标是胶囊' : '没有常显小上标'}`)
  return { used: q.used, inView: q.inView, floorOk: q.floorOk, noisy: q.noisy.length }
}

async function basis() {
  if (!kit.setBasis || !kit.basisAudit) return null
  const was = document.documentElement.dataset.basis === 'on'
  kit.setBasis(true); await frames(); await wait(60)
  const b = kit.basisAudit()
  kit.setBasis(was); await frames()
  if (b.missing.length) report('error', 'basis', `「依据」开着，${b.missing.length} 项没显出来路：${b.missing.slice(0, 3).map(m => m.text).join('；')}`)
  for (const c of b.chipOverlaps ?? []) report('warning', 'basis', `依据贴片压在字上：${c.kind}「${c.text}」`)
  return { targets: b.targets, boxed: b.boxed, missing: b.missing.length }
}

export const TYPE_FLOOR_PX = 11

function typeFloor() {
  const small = [], walker = document.createTreeWalker(document.querySelector('.lm-shell') ?? document.body, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement, text = node.textContent.trim()
    if (!text || !el || el.closest('.lm-mark, .lm-basis-chip, .lm-tip, .lm-side-toggle')) continue
    const box = el.getBoundingClientRect()
    if (!box.width || !box.height) continue
    let scale = 1
    if (el instanceof SVGGraphicsElement) { const b = el.getBBox(); scale = b.height ? box.height / b.height : 1 }
    else { const fit = el.closest('.lm-fit'); if (fit?.offsetWidth) scale = fit.getBoundingClientRect().width / fit.offsetWidth }
    const px = Math.round(parseFloat(getComputedStyle(el).fontSize) * scale * 10) / 10
    if (px < TYPE_FLOOR_PX - 0.05) small.push({ text: text.slice(0, 24), px })
  }
  if (small.length) report('warning', 'type', `${small.length} 处字小于 ${TYPE_FLOOR_PX}px，读不清：${small.slice(0, 3).map(s => `「${s.text}」${s.px}px`).join('、')}；正文与坐标刻度至少 ${TYPE_FLOOR_PX}px，不写死宽度与 viewBox 缩放`)
  return { floor: TYPE_FLOOR_PX, small: small.length, samples: small.slice(0, 5) }
}

export async function audit() {
  const root = document.documentElement, cloak = root.style.clipPath
  const scroll = [scrollX, scrollY]
  root.style.clipPath = 'inset(100%)'
  let parts
  try {
    const quiet = floor()
    const type = typeFloor()
    const motion = await stepperMotion()
    const manipulate = await manipulations()
    const screen = await screens()
    const boxes = await basis()
    parts = { floor: quiet, type, motion, manipulations: manipulate, screen, basis: boxes }
  } catch (error) {
    report('error', 'audit', `自检没能跑完：${error?.message ?? error}`)
    parts = {}
  } finally {
    scrollTo(scroll[0], scroll[1])
    root.style.clipPath = cloak
    await frames()
  }
  const checks = runChecks()
  const tally = {}
  for (const n of checks.numbers) tally[n.kind] = (tally[n.kind] ?? 0) + 1
  return {
    audit: true,
    size: { w: innerWidth, h: innerHeight, tier: kit.shell?.size ?? null },
    errors: checks.errors.map(r => `${r.kind}：${r.message}`),
    warnings: checks.warnings.map(r => `${r.kind}：${r.message}`),
    numbers: { total: checks.numbers.length, byKind: tally, missing: checks.numbers.filter(n => n.kind === 'none').map(n => n.text).slice(0, 12) },
    legend: { missing: checks.legend.missing, used: checks.legend.used.length },
    same: checks.same,
    ...parts,
  }
}
