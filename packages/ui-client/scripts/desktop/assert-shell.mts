/**
 * [INPUT]: a packaged test copy of the shell (APP, never the formal identity: the script refuses a userData that is not LumenEl), an isolated root (ROOT, /tmp/lumen-el-* only)
 *          served by desktop-fixture.ts which this script starts and restarts; Playwright's _electron driver (main-process evaluate, frames)
 * [OUTPUT]: PASS/FAIL lines and shell-assert.json in OUT: storage location; trust (the top page has window.lumen and the identity, the sandboxed widget frame has neither and cannot reach parent);
 *           the widget origin (the receiver only on lumenwidget://w<16 hex> with the receiver's CSP header, registered scripts only on localhost with ACAO *, other hosts and paths 404, frames reach only the receiver, a registered id asked on the widget's own host never runs);
 *           the frame walk (reading with its widget and the PDF split, every view, settings, a conversation widget, the workspace HTML preview: will-frame-navigate blocks nothing but the probes);
 *           the visual origin (receiver, kit, listed vendor files and a KaTeX font answer 200 with ACAO null, the rest 404; a frame loads only the receiver; visualSnapshot gives a PNG of the asked rectangle);
 *           bridge refusals (paths, .., ids, sizes, non-http links) with no dialog or system open reached; navigation and window.open kept out and handed to the browser;
 *           CSP (header equals the Tauri CSP, injected inline script and eval blocked, lumenwidget: scripts run in the widget); window title, title bar buttons (read through System Events), theme and native dialog language;
 *           lifecycle (close hides, reopen through `open` shows, the quit Apple event ends the process); the retry entry when the service is down, then a restarted service with a new token
 * [POS]: the packaged-app half of the shell's security and parity evidence (the unit half is tests/electron-shell.test.ts). Main-process stubs replace only
 *        shell.openExternal, shell.openPath and dialog.showSaveDialog, so nothing leaves the machine and nothing is written outside OUT
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { _electron } from '/tmp/lumen-s0-pw/node_modules/playwright-core/index.mjs'
import { spawn, execFileSync, type ChildProcess } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const APP = process.env.APP ?? '/tmp/lumen-el-app/mac-arm64/LumenEl.app/Contents/MacOS/LumenEl'
const ROOT = process.env.ROOT ?? '/tmp/lumen-el-assert'
const OUT = process.env.OUT ?? '/tmp/lumen-el-assert-out'
if (!ROOT.startsWith('/tmp/lumen-el-')) throw new Error('ROOT must be /tmp/lumen-el-*')
mkdirSync(OUT, { recursive: true })
const TAURI_CSP = "default-src 'self'; connect-src 'self' http://127.0.0.1:*; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net; style-src-attr 'unsafe-inline'; style-src-elem 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net; font-src 'self' data: https://fonts.gstatic.com https://cdn.jsdelivr.net; script-src 'self' lumenwidget:; frame-src 'self' lumenvisual: lumenwidget:"
const results: { name: string; ok: boolean; detail?: unknown }[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ' ' + JSON.stringify(detail).slice(0, 300)}`) }

let fixture: ChildProcess | undefined
process.once('exit', () => fixture?.kill('SIGTERM'))
async function startFixture() {
  const script = fileURLToPath(new URL('./desktop-fixture.ts', import.meta.url))
  fixture = spawn(process.execPath, ['--experimental-strip-types', script, ROOT], { stdio: ['ignore', 'pipe', 'inherit'] })
  await new Promise<void>((resolve, reject) => {
    fixture!.stdout!.on('data', chunk => { if (String(chunk).includes('ready')) resolve() })
    fixture!.once('exit', code => reject(new Error(`fixture exited ${code}`)))
  })
}
async function stopFixture() {
  if (!fixture) return
  const gone = new Promise(resolve => fixture!.once('exit', resolve))
  fixture.kill('SIGTERM'); await gone; fixture = undefined
}
const discovery = () => JSON.parse(readFileSync(`${ROOT}/mastra-service.json`, 'utf8')) as { baseUrl: string; token: string }

async function launch() {
  const app = await _electron.launch({ executablePath: APP, args: [`--mastra-data-root=${ROOT}`] })
  const userData = await app.evaluate(({ app }) => app.getPath('userData'))
  if (!userData.endsWith('/Application Support/LumenEl')) { await app.close(); throw new Error(`refusing: userData ${userData} is not the test copy's`) }
  await app.evaluate(({ shell, dialog }) => {
    const record = globalThis as unknown as { opened: string[]; openedPaths: string[]; saves: unknown[] }
    record.opened = []; record.openedPaths = []; record.saves = []
    shell.openExternal = async (url: string) => { record.opened.push(url) }
    shell.openPath = async (path: string) => { record.openedPaths.push(path); return '' }
    dialog.showSaveDialog = (async (...args: unknown[]) => { record.saves.push(args.at(-1)); return { canceled: true, filePath: '' } }) as typeof dialog.showSaveDialog
  })
  const page = await app.firstWindow()
  await app.evaluate(({ BrowserWindow }) => {
    const record = globalThis as unknown as { blocked: string[] }
    record.blocked = []
    BrowserWindow.getAllWindows()[0]!.webContents.on('will-frame-navigate', event => { if (!event.isMainFrame && event.defaultPrevented) record.blocked.push(event.url) })
  })
  return { app, page, userData }
}
const blockedFrames = (app: Awaited<ReturnType<typeof launch>>['app']) => app.evaluate(() => (globalThis as unknown as { blocked: string[] }).blocked.slice())
const recorded = (app: Awaited<ReturnType<typeof launch>>['app']) => app.evaluate(() => {
  const record = globalThis as unknown as { opened: string[]; openedPaths: string[]; saves: { title?: string }[] }
  return { opened: record.opened, openedPaths: record.openedPaths, saves: record.saves.map(save => save?.title ?? null) }
})

await startFixture()
let { app, page, userData } = await launch()
const errors: string[] = []
page.on('pageerror', error => errors.push(String(error)))
await page.waitForSelector('.reading-section', { timeout: 30_000 })
check('storage: userData is the test copy, isolated root uses its own partition', userData.endsWith('/LumenEl'), userData)
check('storage: partition', await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.session.storagePath ?? '').then(path => path.includes('/Partitions/root-')), null)

// ---- Trust: identity only in the top page ----
const top = await page.evaluate(() => { const shell = (window as unknown as { lumen?: { connection(): { baseUrl: string; token: string } } }).lumen; return { type: typeof shell, keys: shell ? Object.keys(shell).sort() : [], connection: shell?.connection() } })
check('trust: top page has window.lumen with the whitelist only', top.type === 'object' && top.keys.join() === 'connection,onConnection,openExternal,openLibraryItem,openWorkspaceFile,pickSkillPackage,putWidgetScript,refreshConnection,saveDiagnosticFile,saveWorkspaceFile,setLocale,setWindowTheme,setWindowTitle,visualSnapshot', top.keys)
check('trust: top page identity equals the private discovery', top.connection?.token === discovery().token && top.connection?.baseUrl === discovery().baseUrl)
check('trust: no Node or Electron in the page', await page.evaluate(() => typeof (window as unknown as { require?: unknown }).require === 'undefined' && typeof (window as unknown as { process?: unknown }).process === 'undefined'))
await page.waitForFunction(() => document.querySelectorAll('iframe').length > 0, null, { timeout: 15_000 })
const receiver = () => page.frames().find(frame => frame !== page.mainFrame() && frame.url().includes('widget-receiver'))
for (let wait = 0; !receiver() && wait < 75; wait++) await page.waitForTimeout(200)
const widget = receiver()
check('trust: the widget frame is the sandboxed receiver on a one-time lumenwidget://w<16 hex> host', !!widget && /^lumenwidget:\/\/w[0-9a-f]{16}\/widget-receiver\.html$/.test(widget.url()), widget?.url())
if (widget) {
  await widget.waitForSelector('#g', { timeout: 15_000 })
  const inside = await widget.evaluate(() => {
    let parentShell = 'unreachable', topShell = 'unreachable'
    try { parentShell = typeof (parent as unknown as { lumen?: unknown }).lumen } catch {}
    try { topShell = typeof (top as unknown as { lumen?: unknown }).lumen } catch {}
    return { own: typeof (window as unknown as { lumen?: unknown }).lumen, identity: typeof (window as unknown as { __LUMEN_MASTRA__?: unknown }).__LUMEN_MASTRA__, parentShell, topShell, origin: self.origin }
  })
  const leaked = await widget.evaluate(token => document.documentElement.outerHTML.includes(token), discovery().token)
  check('trust: widget has no window.lumen, no identity, cannot reach parent or top', inside.own === 'undefined' && inside.identity === 'undefined' && inside.parentShell === 'unreachable' && inside.topShell === 'unreachable' && inside.origin === 'null' && !leaked, inside)
  await widget.evaluate(() => { const input = document.getElementById('g') as HTMLInputElement; input.value = '7'; input.dispatchEvent(new Event('input', { bubbles: true })) })
  check('CSP: the widget\'s inline script runs through lumenwidget:', await widget.evaluate(() => document.getElementById('v')!.textContent) === '7')
  const probe = await page.evaluate(() => (window as unknown as { lumen: { putWidgetScript(code: string): Promise<string> } }).lumen.putWidgetScript(
    "var d=document.body.dataset;try{eval('1');d.ev='allowed'}catch(e){d.ev='blocked'}var s=document.createElement('script');s.textContent='document.body.dataset.inl=\\'ran\\'';document.body.appendChild(s);d.probe='done'"))
  const injected = await widget.evaluate(async id => {
    await new Promise<void>(resolve => { const s = document.createElement('script'); s.src = `lumenwidget://localhost/${id}.js`; s.onload = () => resolve(); s.onerror = () => resolve(); document.body.append(s) })
    await new Promise(resolve => setTimeout(resolve, 200))
    return { probe: document.body.dataset.probe ?? null, inline: document.body.dataset.inl ?? null, evalBlocked: document.body.dataset.ev === 'blocked' }
  }, probe)
  check('CSP: in the widget a script inserted at run time and eval stay blocked (no unsafe-inline/eval added)', injected.probe === 'done' && injected.inline === null && injected.evalBlocked, injected)
}

// ---- Bridge refusals: nothing reaches a dialog or the system opener ----
const refusals = await page.evaluate(async () => {
  const shell = (window as unknown as { lumen: Record<string, (...args: unknown[]) => Promise<unknown>> }).lumen
  const attempt = async (work: () => Promise<unknown>) => { try { await work(); return 'accepted' } catch (error) { return String((error as Error).message) } }
  return {
    libraryDotDot: await attempt(() => shell.openLibraryItem!('../catalog.sqlite')),
    librarySlash: await attempt(() => shell.openLibraryItem!('a/b')),
    libraryUnknown: await attempt(() => shell.openLibraryItem!('00000000-0000-0000-0000-000000000000')),
    workspaceHost: await attempt(() => shell.openWorkspaceFile!({ topicId: 'hpc', taskId: 'seed', path: '/etc/passwd', scope: 'workspace' })),
    workspaceDotDot: await attempt(() => shell.openWorkspaceFile!({ topicId: 'hpc', taskId: 'seed', path: '../../mastra-service.json', scope: 'workspace' })),
    workspaceType: await attempt(() => shell.openWorkspaceFile!({ topicId: 'hpc', taskId: 'seed', path: 7, scope: 'workspace' })),
    saveTooBig: await attempt(() => shell.saveWorkspaceFile!('a.bin', new Uint8Array(25 * 1024 * 1024 + 1))),
    saveNotBytes: await attempt(() => shell.saveWorkspaceFile!('a.bin', 'AAEC')),
    diagnosticTooBig: await attempt(() => shell.saveDiagnosticFile!('d.json', `"${'x'.repeat(8 * 1024 * 1024)}"`)),
    diagnosticNotJson: await attempt(() => shell.saveDiagnosticFile!('d.json', 'nope')),
    externalFile: await attempt(() => shell.openExternal!('file:///etc/passwd')),
    externalScript: await attempt(() => shell.openExternal!('javascript:alert(1)')),
    widgetTooBig: await attempt(() => shell.putWidgetScript!('x'.repeat(256 * 1024 + 1))),
    themeType: await attempt(() => shell.setWindowTheme!('dark')),
    snapshotNegative: await attempt(() => shell.visualSnapshot!({ x: -1, y: 0, width: 10, height: 10 })),
    snapshotHuge: await attempt(() => shell.visualSnapshot!({ x: 0, y: 0, width: 4097, height: 10 })),
    snapshotNaN: await attempt(() => shell.visualSnapshot!({ x: 0, y: 0, width: NaN, height: 10 })),
  }
})
check('bridge: every bad argument is refused', Object.values(refusals).every(value => value !== 'accepted'), refusals)
const afterRefusals = await recorded(app)
check('bridge: no dialog, no system open, no browser after refusals', afterRefusals.saves.length === 0 && afterRefusals.openedPaths.length === 0 && afterRefusals.opened.length === 0, afterRefusals)
const library = await page.evaluate(async () => {
  const id = (await (await fetch(`${(window as unknown as { lumen: { connection(): { baseUrl: string } } }).lumen.connection().baseUrl}/lumen/library`, { headers: { Authorization: `Bearer ${(window as unknown as { lumen: { connection(): { token: string } } }).lumen.connection().token}` } })).json()).items[0].id as string
  await (window as unknown as { lumen: { openLibraryItem(id: string): Promise<void> } }).lumen.openLibraryItem(id)
  return id
})
const opened = await recorded(app)
check('bridge: a real library id opens exactly library/<id>/<file>', opened.openedPaths.length === 1 && [`${ROOT}/library/${library}/`, `/private${ROOT}/library/${library}/`].some(prefix => opened.openedPaths[0]!.startsWith(prefix)), opened.openedPaths)
await page.evaluate(() => (window as unknown as { lumen: { saveDiagnosticFile(n: string, c: string): Promise<unknown> } }).lumen.saveDiagnosticFile('../../d.json', '{"ok":true}'))
check('bridge: a valid diagnostic save opens the dialog, cancel writes nothing', (await recorded(app)).saves.length === 1)

// ---- Visual origin: lumenvisual://v<16 hex> serves the receiver and the listed kit only; frames reach only the receiver ----
const HOST = 'lumenvisual://v0123456789abcdef', KIT = `${HOST}/visual-kit/`
const served = await app.evaluate(async ({ BrowserWindow }, urls) => {
  const session = BrowserWindow.getAllWindows()[0]!.webContents.session
  return Promise.all(urls.map(async url => { const answer = await session.fetch(url); return { url, status: answer.status, acao: answer.headers.get('access-control-allow-origin') } }))
}, [`${HOST}/visual-receiver.html`, `${KIT}stage.js`, `${KIT}kit.css`, `${KIT}vendor/three/three.module.js`, `${KIT}vendor/d3.mjs`, `${KIT}vendor/katex/fonts/KaTeX_Main-Regular.woff2`,
  `${KIT}CLAUDE.md`, `${KIT}vendor/katex/katex.js`, `${KIT}../index.html`, `${KIT}%2e%2e/index.html`, `${HOST}/index.html`, 'lumenvisual://other/visual-receiver.html', 'lumenvisual://localhost/visual-receiver.html'])
check('visual: the receiver, kit files, listed vendor files, the d3 shell and a KaTeX font answer 200 with Access-Control-Allow-Origin: null', served.slice(0, 6).every(answer => answer.status === 200 && answer.acao === 'null'), served.slice(0, 6))
check('visual: unlisted files, other vendor files, .., other paths, localhost and other hosts answer 404', served.slice(6).every(answer => answer.status === 404), served.slice(6))
await page.evaluate(urls => urls.forEach(url => { const frame = document.createElement('iframe'); frame.sandbox.add('allow-scripts'); frame.src = url; frame.className = 'probe-visual'; document.body.append(frame) }),
  [`${HOST}/visual-receiver.html`, `${KIT}stage.js`, 'lumenvisual://localhost/visual-receiver.html'])
await page.waitForTimeout(1500)
const visualFrames = page.frames().map(frame => frame.url()).filter(url => url.startsWith('lumenvisual:'))
await page.evaluate(() => document.querySelectorAll('.probe-visual').forEach(frame => frame.remove()))
check('visual: a frame may load the receiver on a v<16 hex> host and nothing else on lumenvisual: (not localhost)', visualFrames.length === 1 && visualFrames[0] === `${HOST}/visual-receiver.html`, visualFrames)
const shot = await page.evaluate(() => (window as unknown as { lumen: { visualSnapshot(rect: object): Promise<string> } }).lumen.visualSnapshot({ x: 10, y: 20, width: 300, height: 200 }))
const png = Buffer.from(shot, 'base64'), scale = await app.evaluate(({ screen, BrowserWindow }) => screen.getDisplayMatching(BrowserWindow.getAllWindows()[0]!.getBounds()).scaleFactor)
check('visual: visualSnapshot returns a PNG of exactly the asked rectangle', png.subarray(1, 4).toString() === 'PNG' && png.readUInt32BE(16) === 300 * scale && png.readUInt32BE(20) === 200 * scale, { width: png.readUInt32BE(16), height: png.readUInt32BE(20), scale })

// ---- Widget origin: the receiver only on lumenwidget://w<16 hex>, registered scripts only on localhost; frames reach only the receiver ----
const WHOST = 'lumenwidget://w0123456789abcdef'
const scriptId = await page.evaluate(() => (window as unknown as { lumen: { putWidgetScript(code: string): Promise<string> } }).lumen.putWidgetScript('document.body.dataset.registered = location.href'))
const widgetServed = await app.evaluate(async ({ BrowserWindow }, urls) => {
  const session = BrowserWindow.getAllWindows()[0]!.webContents.session
  return Promise.all(urls.map(async url => { const answer = await session.fetch(url); return { url, status: answer.status, acao: answer.headers.get('access-control-allow-origin'), csp: answer.headers.get('content-security-policy') } }))
}, [`${WHOST}/widget-receiver.html`, `lumenwidget://localhost/${scriptId}.js`,
  'lumenwidget://localhost/widget-receiver.html', `${WHOST}/${scriptId}.js`, `${WHOST}/index.html`, `${WHOST}/widget-receiver.html?x=1`, `lumenwidget://other/${scriptId}.js`, 'lumenwidget://localhost/99999.js', 'lumen://app/widget-receiver.html'])
const [receiverAnswer, scriptAnswer] = widgetServed
check('widget: the receiver answers 200 on a w<16 hex> host with the CSP lumen://app gave it (the Tauri CSP plus its own script hash)', receiverAnswer!.status === 200 && /script-src 'self' lumenwidget: 'sha256-[A-Za-z0-9+/=]+';/.test(receiverAnswer!.csp ?? '') && receiverAnswer!.csp!.replace(/ 'sha256-[A-Za-z0-9+/=]+'/g, '') === TAURI_CSP, receiverAnswer)
check('widget: a registered script answers 200 on localhost with Access-Control-Allow-Origin *', scriptAnswer!.status === 200 && scriptAnswer!.acao === '*', scriptAnswer)
check('widget: the receiver on localhost, a script on a w host, other paths, a query, other hosts, an unknown id and lumen://app/widget-receiver.html answer 404', widgetServed.slice(2).every(answer => answer.status === 404), widgetServed.slice(2))
const widgetProbes = ['lumen://app/index.html', `lumenwidget://localhost/${scriptId}.js`, `${WHOST}/index.html`, 'lumenwidget://localhost/widget-receiver.html']
const blockedBefore = (await blockedFrames(app)).length
await page.evaluate(urls => urls.forEach(url => { const frame = document.createElement('iframe'); frame.sandbox.add('allow-scripts'); frame.src = url; frame.className = 'probe-widget'; document.body.append(frame) }),
  [`${WHOST}/widget-receiver.html`, ...widgetProbes])
await page.waitForTimeout(1500)
const probeFrames = page.frames().filter(frame => frame !== page.mainFrame()).map(frame => frame.url()).filter(url => url.startsWith('lumenwidget:') || url.startsWith('lumen:')).filter(url => url !== widget?.url())
await page.evaluate(() => document.querySelectorAll('.probe-widget').forEach(frame => frame.remove()))
const probesBlocked = (await blockedFrames(app)).slice(blockedBefore)
check('widget: a frame may load the receiver on a w<16 hex> host and nothing else (not lumen://app, not a script, not localhost); the guard blocked each probe', probeFrames.length === 1 && probeFrames[0] === `${WHOST}/widget-receiver.html` && widgetProbes.every(url => probesBlocked.includes(url)), { probeFrames, probesBlocked })
if (widget) {
  const ran = await widget.evaluate(async id => {
    const own = location.href.replace(/\/widget-receiver\.html$/, '')
    for (const src of [`${own}/${id}.js`, 'lumenwidget://localhost/99999.js']) await new Promise<void>(resolve => { const s = document.createElement('script'); s.src = src; s.onload = () => resolve(); s.onerror = () => resolve(); document.body.append(s) })
    return document.body.dataset.registered ?? null
  }, scriptId)
  check('widget: a registered id asked on the widget\'s own host and an unregistered id never run', ran === null, { ran })
}

// ---- Frame walk: no product frame is blocked (Q1: packaged frames reach only the two receivers) ----
const tabs = await page.locator('.studio-views:not(.studio-views-ghost) [role=tab]').count()
const frameReady = async (selector: string) => { for (let wait = 0; wait < 50; wait++) { for (const frame of page.frames()) if (await frame.evaluate(s => document.querySelector(s)?.getAttribute('data-ready') === '1', selector).catch(() => false)) return frame.url(); await page.waitForTimeout(200) } return null }
let chatFrame: string | null = null, previewFrame: string | null = null
try {
  if (!(await page.locator('.composer-input').isVisible())) { await page.locator('.sprite-orb').focus(); await page.keyboard.press('Enter') }
  await page.waitForSelector('.composer-input', { state: 'visible' })
  await page.fill('.composer-input', 'WIDGET'); await page.press('.composer-input', 'Enter')
  await page.waitForSelector('.mw-transcript .widget-frame iframe', { timeout: 30_000 })
  chatFrame = await frameReady('#c')
  await page.locator('.mw-transcript a', { hasText: '预览' }).click()
  previewFrame = await frameReady('#p')
  await page.locator('.reader-actions .reader-action').last().click()
  await page.locator('.reading-section .source-chip').first().evaluate(chip => (chip as HTMLElement).click())
  await page.waitForSelector('.reader-actions', { timeout: 15_000 }); await page.waitForTimeout(1500)
  await page.locator('.reader-actions .reader-action').last().click()
  for (let i = 0; i < tabs; i++) { await page.locator('.studio-views:not(.studio-views-ghost) [role=tab]').nth(i).click(); await page.waitForTimeout(1200) }
  await page.locator('button.studio-item', { hasText: /设置|Settings/ }).click(); await page.waitForTimeout(1200); await page.keyboard.press('Escape')
} catch (error) {
  await page.screenshot({ path: `${OUT}/frame-walk-failure.png` })
  check('frames: the walk ran to the end', false, String(error).slice(0, 300))
}
const probeUrls = new Set([`${KIT}stage.js`, 'lumenvisual://localhost/visual-receiver.html', ...widgetProbes])
const walked = (await blockedFrames(app)).filter(url => !probeUrls.has(url))
const seen = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.mainFrame.framesInSubtree.filter(frame => frame.parent).map(frame => frame.url))
check('frames: a conversation widget and the workspace HTML preview draw on their own w<16 hex> hosts', [chatFrame, previewFrame].every(url => !!url && /^lumenwidget:\/\/w[0-9a-f]{16}\/widget-receiver\.html$/.test(url)) && chatFrame !== previewFrame, { chatFrame, previewFrame })
check('frames: from launch through reading, the PDF split, every view, settings, the conversation widget and the HTML preview, the guard blocked nothing but the probes', walked.length === 0, { walked, tabs, seen })

// ---- Navigation and new windows ----
await page.evaluate(() => { location.href = 'https://example.com/navigate' })
await page.waitForTimeout(800)
const openedNow = await page.evaluate(() => [window.open('https://example.com/popup'), window.open('file:///etc/passwd')].map(value => value === null))
await page.waitForTimeout(500)
const external = (await recorded(app)).opened
check('navigation: the window stays on lumen://app', page.url().startsWith('lumen://app/'), page.url())
check('navigation: off-site navigation and window.open go to the system browser, file: goes nowhere', external.includes('https://example.com/navigate') && external.includes('https://example.com/popup') && !external.some(url => url.startsWith('file:')) && openedNow.every(Boolean), external)
check('navigation: still one window', await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length) === 1)

// ---- CSP in the running page ----
const csp = await page.evaluate(async () => {
  const header = (await fetch('/index.html')).headers.get('content-security-policy')
  const violations: string[] = []
  document.addEventListener('securitypolicyviolation', event => violations.push(event.violatedDirective))
  const inline = document.createElement('script'); inline.textContent = 'window.__inline = 1'; document.head.append(inline)
  let evalBlocked = false
  try { (0, eval)('1') } catch { evalBlocked = true }
  const shell = (window as unknown as { lumen: { putWidgetScript(code: string): Promise<string> } }).lumen
  const id = await shell.putWidgetScript('window.__fromScheme = 1')
  await new Promise<void>(resolve => { const s = document.createElement('script'); s.src = `lumenwidget://localhost/${id}.js`; s.onload = () => resolve(); s.onerror = () => resolve(); document.head.append(s) })
  await new Promise(resolve => setTimeout(resolve, 200))
  return { header, inline: (window as unknown as { __inline?: number }).__inline ?? null, evalBlocked, scheme: (window as unknown as { __fromScheme?: number }).__fromScheme ?? null, violations }
})
check('CSP: the header equals tauri.conf.json\'s csp', csp.header === TAURI_CSP, csp.header)
check('CSP: in the top page injected inline script and eval are blocked', csp.inline === null && csp.evalBlocked && csp.violations.includes('script-src-elem'), { ...csp, header: undefined })
check('CSP: the top page also carries the build\'s meta CSP (script-src \'self\'), so lumenwidget: runs only in widget frames, as under Tauri', csp.scheme === null, { scheme: csp.scheme })

// ---- Title, theme, native language ----
check('window: title follows the topic', await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getTitle()) === '海马与认知地图 — Lumen')
const shellPid = await app.evaluate(() => process.pid)
const buttons = execFileSync('/usr/bin/osascript', ['-e', `tell application "System Events" to get subrole of buttons of window 1 of (first process whose unix id is ${shellPid})`]).toString()
check('window: the macOS title bar keeps close, minimize and full screen buttons', ['AXCloseButton', 'AXMinimizeButton', 'AXFullScreenButton'].every(role => buttons.includes(role)), buttons.trim())
await page.evaluate(() => (window as unknown as { lumen: { setWindowTheme(d: boolean): Promise<void> } }).lumen.setWindowTheme(true))
const dark = await app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)
await page.evaluate(() => (window as unknown as { lumen: { setWindowTheme(d: boolean): Promise<void> } }).lumen.setWindowTheme(false))
check('window: theme follows the appearance', dark === 'dark' && await app.evaluate(({ nativeTheme }) => nativeTheme.themeSource) === 'light')
await page.evaluate(() => (window as unknown as { lumen: { setWindowTitle(t: string): Promise<void> } }).lumen.setWindowTitle('长'.repeat(200)))
check('window: title cut at 120 characters', [...await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getTitle())].length === 120)
for (const locale of ['zh', 'en']) {
  await page.evaluate(id => (window as unknown as { lumen: { setLocale(id: string): Promise<void> } }).lumen.setLocale(id), locale)
  await page.evaluate(() => (window as unknown as { lumen: { saveDiagnosticFile(n: string, c: string): Promise<unknown> } }).lumen.saveDiagnosticFile('d.json', '{}'))
}
const titles = (await recorded(app)).saves.slice(-2)
check('native: dialog titles follow the UI language', titles[0] === '保存到本机' && titles[1] === 'Save a copy', titles)

// ---- Lifecycle ----
const pid = await app.evaluate(() => process.pid)
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close())
await page.waitForTimeout(500)
check('lifecycle: closing the window hides it, the process stays', await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length === 1 && !BrowserWindow.getAllWindows()[0]!.isVisible()) && process.kill(pid, 0))
const bundle = APP.replace(/\/Contents\/MacOS\/[^/]+$/, '')
execFileSync('/usr/bin/open', [bundle])
await page.waitForTimeout(1500)
check('lifecycle: reopening (open → Dock reopen event) shows the window', await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isVisible()))
const closed = new Promise(resolve => app.process().once('exit', resolve))
execFileSync('/usr/bin/osascript', ['-e', `tell application id "com.lumen.studio.eltest" to quit`])
const quit = await Promise.race([closed.then(() => true), new Promise(resolve => setTimeout(() => resolve(false), 8000))])
check('lifecycle: the quit Apple event (⌘Q path) ends the shell process', quit === true)
check('lifecycle: the service outlives the shell', !!fixture && fixture.exitCode === null)

// ---- Service down: the retry entry, then a new service with a new token ----
const oldToken = discovery().token
await stopFixture()
;({ app, page } = await launch())
await page.waitForSelector('[role=alert] button', { timeout: 20_000 })
const alert = await page.locator('[role=alert]').innerText()
check('retry: with the service down the page shows the error and a retry button', alert.length > 0, alert.slice(0, 120))
await startFixture()
check('retry: the restarted service has a new token', discovery().token !== oldToken)
await page.locator('[role=alert] button').click()
await page.waitForSelector('.reading-section', { timeout: 30_000 })
check('retry: retry reads the current private token and opens the workbench', await page.evaluate(token => (window as unknown as { lumen: { connection(): { token: string } } }).lumen.connection().token === token, discovery().token))
await app.close()
await stopFixture()

check('no page errors', errors.length === 0, errors)
writeFileSync(`${OUT}/shell-assert.json`, JSON.stringify(results, null, 2))
const failed = results.filter(result => !result.ok)
console.log(failed.length ? `FAILED ${failed.length}/${results.length}` : `ALL PASS ${results.length}`)
process.exit(failed.length ? 1 : 0)
