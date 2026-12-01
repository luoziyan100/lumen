/**
 * [INPUT]: Electron app/BrowserWindow/session/protocol/Menu/shell/dialog; connection.ts for discovery; protocols.ts and dist/widget-receiver.html for lumen:// and lumenwidget://; visual.ts and src/components/visual/receiver.html for lumenvisual://; ipc.ts for the bridge's handlers;
 *          crash.ts for what to do when the main renderer dies; locale.ts for that message's words
 * [OUTPUT]: the desktop process: one 1160×800 window with macOS sidebar vibrancy, close-to-hide, Dock reopen, ⌘Q quit; trusted-page navigation guard (frames: about:blank/srcdoc, the visual and widget receivers, and the dev origin when developing); the main renderer's death (render-process-gone, never a clean exit) loads the page again once and, when it dies again within 10 s, asks retry or quit (crash.ts, 2026-11-30); background discovery refresh
 * [POS]: the thin shell's entry. It never owns the Mastra service (launchd does); it finds it, hands the identity to the trusted top page only,
 *        and keeps every other page, frame and window out. An explicit data root gets its own persistent partition, as Tauri's per-root WebKit store did.
 *        IsolateSandboxedIframes is pinned on (Electron 45 already defaults to it): an opaque-origin widget runs in its own renderer, so `while (true) {}` there leaves this page answering.
 *        Every visual page and every widget has its own host (lumenvisual://v<16 hex>, lumenwidget://w<16 hex>), so each is its own site with its own renderer, apart from this page and from each other.
 *        A packaged app has no frame on lumen://app, so frames may load only those two receivers (Q1 of task 2026-11-30-lumen-sandbox-followup)
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { app, BrowserWindow, Menu, dialog, protocol, session, shell, type Session } from 'electron'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import { selectRoot, ServiceConnection, type Connection } from './connection.ts'
import { APP_ORIGIN, APP_SCHEME, PRIVILEGED_SCHEMES, WIDGET_SCHEME, WidgetScripts, appFile, externalUrl, isAppUrl, isWidgetReceiver, widgetResponse } from './protocols.ts'
import { registerBridge } from './ipc.ts'
import { crashAction } from './crash.ts'
import { nativeText } from './locale.ts'
import { isVisualReceiver, visualResponse } from './visual.ts'
import { VISUAL_SCHEME } from '../src/components/visual/frame.ts'

const here = path.dirname(fileURLToPath(import.meta.url))
const DEV_ORIGINS = ['http://localhost:5180', 'http://127.0.0.1:5180']
const devUrl = !app.isPackaged && process.env.LUMEN_DEV_URL && DEV_ORIGINS.includes(new URL(process.env.LUMEN_DEV_URL).origin) ? process.env.LUMEN_DEV_URL : undefined
const service = new ServiceConnection(selectRoot(process.argv.slice(1), process.env.LUMEN_MASTRA_HOME, process.env.HOME))
const widgets = new WidgetScripts()
let window: BrowserWindow | undefined
let latest: Connection = { baseUrl: '', token: '', error: '无法连接研究服务：正在发现服务' }
let quitting = false

protocol.registerSchemesAsPrivileged(PRIVILEGED_SCHEMES)
app.commandLine.appendSwitch('enable-features', 'IsolateSandboxedIframes')

function devPage(url: string): boolean {
  try { return devUrl !== undefined && DEV_ORIGINS.includes(new URL(url).origin) } catch { return false }
}

export function trustedPage(url: string): boolean {
  return isAppUrl(url) || devPage(url)
}

function push(connection: Connection) {
  latest = connection
  const contents = window?.webContents
  if (contents && !contents.isDestroyed() && trustedPage(contents.getURL())) contents.send('lumen:connection', connection)
}

function refresh(minGapMs: number) {
  if (!service.beginRefresh(minGapMs)) return
  void service.ready().then(push).finally(() => service.endRefresh())
}

function partitionSession(): Session {
  const root = service.isolatedRoot
  return root ? session.fromPartition(`persist:root-${createHash('sha256').update(root).digest('hex').slice(0, 16)}`) : session.defaultSession
}

function serve(target: Session) {
  const dist = path.join(app.getAppPath(), 'dist')
  const receiver = readFileSync(path.join(app.getAppPath(), 'src/components/visual/receiver.html'), 'utf8')
  const widgetReceiver = readFileSync(path.join(dist, 'widget-receiver.html'), 'utf8')
  target.protocol.handle(APP_SCHEME, async request => {
    const file = await appFile(dist, request.url)
    return new Response(file.body ? new Uint8Array(file.body) : null, { status: file.status, headers: file.headers })
  })
  target.protocol.handle(WIDGET_SCHEME, request => {
    const result = widgetResponse(widgets, widgetReceiver, request.url)
    return new Response(result.body ?? null, { status: result.status, headers: result.headers })
  })
  target.protocol.handle(VISUAL_SCHEME, async request => {
    const file = await visualResponse(dist, receiver, request.url)
    return new Response(file.body ? new Uint8Array(file.body) : null, { status: file.status, headers: file.headers })
  })
  target.setPermissionRequestHandler((contents, permission, grant, details) => {
    grant(['clipboard-sanitized-write', 'fullscreen'].includes(permission) && details.isMainFrame && trustedPage(details.requestingUrl))
  })
  target.setPermissionCheckHandler((_contents, permission, origin, details) => {
    return permission === 'clipboard-sanitized-write' && details.isMainFrame && trustedPage(origin)
  })
}

function external(url: string) {
  let href: string
  try { href = externalUrl(url) } catch { return }
  void shell.openExternal(href)
}

function guard(contents: Electron.WebContents) {
  contents.setWindowOpenHandler(({ url }) => { external(url); return { action: 'deny' } })
  contents.on('will-navigate', event => {
    if (trustedPage(event.url)) return
    event.preventDefault()
    external(event.url)
  })
  contents.on('will-frame-navigate', event => {
    if (event.isMainFrame) return
    const url = event.url
    if (url === 'about:blank' || url === 'about:srcdoc' || isVisualReceiver(url) || isWidgetReceiver(url) || devPage(url)) return
    event.preventDefault()
  })
  contents.on('will-attach-webview', event => event.preventDefault())
  contents.on('page-title-updated', event => event.preventDefault())
}

function menu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' }, { role: 'fileMenu' }, { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'togglefullscreen' }] },
    { role: 'windowMenu' },
  ]))
}

async function open() {
  const target = partitionSession()
  serve(target)
  window = new BrowserWindow({
    width: 1160, height: 800, minWidth: 720, minHeight: 480, title: 'Lumen', show: false,
    ...(process.platform === 'darwin' ? { vibrancy: 'sidebar' as const, visualEffectState: 'followWindow' as const, backgroundColor: '#00000000' } : {}),
    webPreferences: {
      preload: path.join(here, 'preload.cjs'), session: target,
      contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, allowRunningInsecureContent: false,
      backgroundThrottling: false, devTools: !app.isPackaged, spellcheck: true,
    },
  })
  window.once('ready-to-show', () => window?.show())
  window.on('close', event => { if (!quitting) { event.preventDefault(); window?.hide() } })
  window.on('focus', () => refresh(2000))
  window.webContents.on('did-start-navigation', details => {
    if (details.isMainFrame && !details.isSameDocument) void service.current().then(push)
  })
  // The main renderer dying (OOM, a crash, killed) leaves a blank window: load the page again once; a second death within the cooldown goes to the person (crash.ts).
  // Subframes (widgets, visuals) dying never reach here; their own frames handle that
  const crashes: number[] = []
  const gone = window // this window, even if a later reopen replaced the module's `window`
  const load = () => gone.loadURL(devUrl ?? `${APP_ORIGIN}/index.html`).then(() => refresh(0)).catch(() => {})
  window.webContents.on('render-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit' || quitting) return
    crashes.push(Date.now())
    console.error(`[shell] main renderer gone: ${details.reason} (${details.exitCode})`)
    if (crashAction(crashes) === 'reload') { void load(); return }
    void dialog.showMessageBox({ type: 'warning', buttons: [nativeText('retry'), nativeText('quit')], defaultId: 0, cancelId: 1,
      message: nativeText('crashMessage'), detail: nativeText('crashDetail').replace('{reason}', details.reason).replace('{code}', String(details.exitCode)) })
      .then(({ response }) => { if (response === 0) void load(); else app.quit() })
  })
  latest = await service.current()
  await window.loadURL(devUrl ?? `${APP_ORIGIN}/index.html`)
  refresh(0)
}

app.on('web-contents-created', (_event, contents) => guard(contents))
app.on('before-quit', () => { quitting = true })
app.on('activate', () => {
  refresh(500)
  if (!window) return
  if (window.isMinimized()) window.restore()
  window.show(); window.focus()
})
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })

registerBridge({ trustedPage, window: () => window, latest: () => latest, refresh: () => refresh(0), service, widgets })

void app.whenReady().then(() => { menu(); return open() })
