/**
 * [INPUT]: stage.js 的状态保存；check.js 的 report
 * [OUTPUT]: params(el | null, specs, { id }) → { values, on(fn), set(name, value) | set({ 名: 值 }) }；同时维护 window.lumenParams 并派发 lumen:params 事件；
 *           登记 moment 驱动 params，题目可以声明 moment = { params: {…} }
 * [POS]: 参数控件。形状照 Lumen 的 lumenParams（range / toggle / choice），校验规则照搬
 *        lumen/packages/mastra-service/src/studio/widget-check.ts 的 normalizeParams（最多 6 个、name 格式、取值范围），
 *        这样在这里写过的参数声明可以原样搬回 Lumen。值存在宿主，刷新后恢复。读数标 data-src="input"：那是人拧出来的，不是论文的数。
 *        el 传 null 就不画侧栏控件：量全部由画面里的 handle 拧，状态仍是同一份。程序写入的值按 step 对齐、夹在 min/max 之间。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { stage } from './stage.js'
import { report } from './check.js'
import { register } from './moment.js'

export const PARAM_LIMITS = { params: 6, label: 40, unit: 12, choices: { min: 2, max: 6 }, value: 40 }
const NAME = /^[a-z][a-zA-Z0-9]{0,31}$/

function validate(specs) {
  const L = PARAM_LIMITS, names = new Set()
  const bad = m => { report('error', 'params', m); return false }
  if (specs.length > L.params) bad(`声明了 ${specs.length} 个参数，最多 ${L.params} 个；只留最能牵动结果的几个`)
  return specs.filter(p => {
    const at = `参数「${p.name}」`
    if (!NAME.test(p.name ?? '')) return bad(`${at}的 name 不合格式；用小写字母开头的字母数字，最长 32 个字符`)
    if (names.has(p.name)) return bad(`${at}重名`)
    names.add(p.name)
    if (!p.label?.trim() || p.label.length > L.label) return bad(`${at}的 label 要 1–${L.label} 字`)
    if (p.type === 'toggle') return typeof p.default === 'boolean' || bad(`${at}的 default 要是 true 或 false`)
    if (p.type === 'range') {
      if (![p.min, p.max, p.step, p.default].every(Number.isFinite)) return bad(`${at}的 min/max/step/default 都要是有限数字`)
      if (!(p.min < p.max)) return bad(`${at}的 min 要小于 max`)
      if (!(p.step > 0)) return bad(`${at}的 step 要大于 0`)
      if (p.default < p.min || p.default > p.max) return bad(`${at}的 default 要在 ${p.min}–${p.max} 之间`)
      if (p.unit && p.unit.length > L.unit) return bad(`${at}的 unit 最多 ${L.unit} 字`)
      return true
    }
    if (p.type === 'choice') {
      const o = p.options ?? []
      if (o.length < L.choices.min || o.length > L.choices.max) return bad(`${at}要有 ${L.choices.min}–${L.choices.max} 个选项`)
      if (new Set(o.map(x => x.value)).size !== o.length) return bad(`${at}的选项 value 有重复`)
      if (!o.some(x => x.value === p.default)) return bad(`${at}的 default 不是任何一个选项的 value`)
      return true
    }
    return bad(`${at}的 type 只能是 range / toggle / choice`)
  })
}

const fmt = (p, v) => p.type === 'range' ? `${+Number(v).toFixed(6)}${p.unit ? ' ' + p.unit : ''}` : ''

export function params(el, specs, { id = 'params' } = {}) {
  const ok = validate(specs)
  const saved = stage.get(id, {})
  const values = Object.fromEntries(ok.map(p => [p.name, p.name in saved ? saved[p.name] : p.default]))
  const fns = new Set()
  const views = {}
  const changed = () => {
    stage.save(id, { ...values })
    window.lumenParams = { ...values }
    window.dispatchEvent(new CustomEvent('lumen:params', { detail: { ...values } }))
    for (const fn of fns) fn({ ...values })
  }
  function clamp(p, v) {
    if (p.type !== 'range') return v
    const n = Math.round((Number(v) - p.min) / p.step) * p.step + p.min
    return Math.min(p.max, Math.max(p.min, +n.toFixed(10)))
  }
  function set(patch) {
    let any = false
    for (const [name, v] of Object.entries(patch)) {
      const p = ok.find(x => x.name === name)
      if (!p) continue
      const next = clamp(p, v)
      if (values[name] === next) continue
      values[name] = next
      views[name]?.(next)
      any = true
    }
    if (any) changed()
  }

  if (el) {
    el.classList.add('lm-params')
    el.replaceChildren()
    for (const p of ok) el.append(control(p, values[p.name], v => set({ [p.name]: v }), view => { views[p.name] = view }))
  }
  window.lumenParams = { ...values }
  register('params', id, { go: patch => set(patch), read: () => ({ ...values }) })
  return {
    values,
    on(fn) { fns.add(fn); return () => fns.delete(fn) },
    /** 程序或画面内控件替人拧一下：和侧栏走同一条路，照样存进宿主、照样通知。可一次改几个。 */
    set(name, value) { typeof name === 'object' ? set(name) : set({ [name]: value }) },
  }
}

/** 侧栏里的一个控件。只放画面里摸不到的量。 */
function control(p, value, onInput, bindView) {
  const row = document.createElement('label')
  row.className = `lm-param lm-param-${p.type}`
  const name = document.createElement('span')
  name.className = 'lm-param-label'
  name.textContent = p.label
  row.append(name)
  if (p.type === 'range') {
    const input = Object.assign(document.createElement('input'), { type: 'range', min: p.min, max: p.max, step: p.step, value })
    const out = document.createElement('output')
    out.dataset.src = 'input'
    out.textContent = fmt(p, value)
    input.oninput = () => onInput(Number(input.value))
    bindView(v => { input.value = v; out.textContent = fmt(p, v) })
    row.append(input, out)
  } else if (p.type === 'toggle') {
    const input = Object.assign(document.createElement('input'), { type: 'checkbox', checked: value })
    input.onchange = () => onInput(input.checked)
    bindView(v => { input.checked = v })
    row.prepend(input)
  } else {
    const group = document.createElement('span')
    group.className = 'lm-seg'
    for (const o of p.options) {
      const b = Object.assign(document.createElement('button'), { type: 'button', textContent: o.label })
      b.dataset.src = 'input'
      b.setAttribute('aria-pressed', String(value === o.value))
      b.onclick = () => onInput(o.value)
      group.append(b)
    }
    bindView(v => { for (const [i, b] of [...group.children].entries()) b.setAttribute('aria-pressed', String(p.options[i].value === v)) })
    row.append(group)
  }
  return row
}
