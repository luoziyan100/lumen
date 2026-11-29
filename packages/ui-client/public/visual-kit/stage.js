/**
 * [INPUT]: 宿主（host/host.js）经 postMessage 发来的 lumen:init / theme / basis / revealed / error
 * [OUTPUT]: stage —— ready(meta)、get/save 页面状态、on(type, fn)、send、goto(page, quote)、rendered()、color(name)；
 *           window.__lumenKit 的根对象（组件把自检、预测、出处钉、数据、画面内控件、「那一刻」驱动登记在这里，look/look.mjs 从这里读）；
 *           kit.snapshot() 把参数与页面状态拍成一段文字，look 用它证明「手在画面上动过，状态真的变了」
 * [POS]: kit 与宿主之间的唯一通道。沙箱页面是不透明源，没有 localStorage，状态一律经这里存到宿主。
 *        消息协议与 host/host.js 一一对应，改一边必须改另一边。其他组件只依赖它，不直接 postMessage。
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

  /** 等宿主交回保存的状态；meta.title 显示在宿主顶栏。 */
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
  /** 首屏画完后调用一次：look 等它才截图，组件自检也在这时跑。 */
  async rendered() {
    await new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok)))
    if (document.fonts?.ready) await document.fonts.ready
    const { runChecks } = await import('./check.js')
    const result = runChecks()
    kit.rendered = true
    send('rendered', { errors: result.errors.map(r => r.message), warnings: result.warnings.map(r => r.message) })
  },
  /** 取一个主题变量的实际值（3D 材质、canvas 这类不能直接写 var() 的地方用）。 */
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

/** 「依据」开关：开着时 basis.js 给每个有来路的数字与标签显出来路；关着时页面保持安静。 */
function applyBasis(on) {
  document.documentElement.dataset.basis = on ? 'on' : 'off'
  emit('basis', { on })
}

function applyTheme(theme, css, notify) {
  if (!theme) return
  stage.theme = theme
  document.documentElement.dataset.theme = theme
  const style = document.getElementById('lumen-theme')
  if (style && css) style.textContent = css
  if (notify) emit('theme', { theme })
}

// ---- 不在宿主里（直接打开文件）时也能跑，只是状态不保存 ----
if (window.parent === window) setTimeout(() => resolveInit(stage), 0)
else send('hello')
