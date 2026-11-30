/**
 * [INPUT]: 宿主（Lumen 的 src/components/visual/VisualView.tsx）经 postMessage 发来的 lumen:init / theme / basis / revealed / error
 * [OUTPUT]: stage —— ready(meta)、get/save 页面状态、on(type, fn)、send、goto(page, quote)、rendered()、color(name)；
 *           window.__lumenKit 的根对象（组件把自检、预测、出处钉、数据、画面内控件、「那一刻」驱动登记在这里，页内自检 audit.js 从这里读）；
 *           color(name) 取当前主题变量的实际值（canvas、three.js 用）；on('theme') 只在宿主发来的明暗真的变了时触发，页面不重开、在这里重画；
 *           kit.snapshot() 把参数与页面状态拍成一段文字；kit.setBasis(on) 供自检临时开关「依据」；
 *           init 带 audit: true 时，rendered() 先跑 audit.js 的页内自检，把报告随 lumen:rendered 交给宿主（宿主每版只要一次）
 * [POS]: kit 与宿主之间的唯一通道。沙箱页面是不透明源，没有 localStorage，状态一律经这里存到宿主。
 *        消息协议与 VisualView.tsx 的 Stage 一一对应，改一边必须改另一边。其他组件只依赖它，不直接 postMessage。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

const listeners = new Map()
let resolveInit
const init = new Promise(ok => { resolveInit = ok })
let saveTimer

export const kit = (window.__lumenKit ??= {
  rendered: false, report: [], predictions: {}, pins: [], data: [], symbols: new Map(), legends: [], handles: [], moments: {},
  dev: window.__lumenDev === true,
})
kit.snapshot = () => JSON.stringify({ params: window.lumenParams ?? null, state: stage.state })

export const stage = {
  state: {},
  predictions: {},
  theme: document.documentElement.dataset.theme ?? 'light',
  get dev() { return kit.dev },

  ready(meta = {}) {
    if (meta.title) send('meta', { title: meta.title })
    return init
  },
  get(key, fallback) { return key in stage.state ? stage.state[key] : fallback },
  save(key, value) {
    stage.state[key] = value
    clearTimeout(saveTimer)
    saveTimer = setTimeout(() => send('state', { state: stage.state }), 120)
  },
  on(type, fn) {
    if (!listeners.has(type)) listeners.set(type, new Set())
    listeners.get(type).add(fn)
    return () => listeners.get(type).delete(fn)
  },
  send,
  goto(page, quote) { send('goto', { page, quote }) },
  fullscreen() { send('fullscreen') },
  async rendered() {
    await new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok)))
    if (document.fonts?.ready) await document.fonts.ready
    const { runChecks } = await import('./check.js')
    const result = runChecks()
    kit.rendered = true
    const report = kit.audit ? await (await import('./audit.js')).audit() : undefined
    send('rendered', { errors: result.errors.map(r => r.message), warnings: result.warnings.map(r => r.message), report })
  },
  color(name) {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name.startsWith('--') ? name : `--lm-${name}`).trim()
    return v || '#888'
  },
}

function send(type, body = {}) {
  if (window.parent !== window) window.parent.postMessage({ type: `lumen:${type}`, ...body }, '*')
}

function emit(type, msg) { for (const fn of listeners.get(type) ?? []) fn(msg) }

addEventListener('message', e => {
  if (e.source !== window.parent || typeof e.data?.type !== 'string' || !e.data.type.startsWith('lumen:')) return
  const msg = e.data, type = msg.type.slice(6)
  if (type === 'init') {
    stage.state = msg.state ?? {}
    stage.predictions = msg.predictions ?? {}
    kit.files = msg.files ?? {}
    kit.dev = kit.dev || msg.dev === true
    kit.audit = msg.audit === true
    applyTheme(msg.theme, msg.css, false)
    applyBasis(msg.basis === true)
    resolveInit(stage)
    emit('init', {})
  } else if (type === 'theme') {
    applyTheme(msg.theme, msg.css, true)
  } else if (type === 'basis') {
    applyBasis(msg.on === true)
  } else {
    emit(type, msg)
  }
})

kit.setBasis = on => applyBasis(on === true)
function applyBasis(on) {
  document.documentElement.dataset.basis = on ? 'on' : 'off'
  emit('basis', { on })
}

function applyTheme(theme, css, notify) {
  if (!theme) return
  const changed = theme !== stage.theme
  stage.theme = theme
  document.documentElement.dataset.theme = theme
  const style = document.getElementById('lumen-theme')
  if (style && css) style.textContent = css
  if (notify && changed) emit('theme', { theme })
}

if (window.parent === window) setTimeout(() => resolveInit(stage), 0)
else send('hello')
