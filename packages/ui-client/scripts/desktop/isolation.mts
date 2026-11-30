/**
 * [INPUT]: the packaged test copy (APP), an isolated root already served by desktop-fixture.ts (ROOT), one run per Chromium switch set in MODES; Playwright's _electron driver
 * [OUTPUT]: isolation.json in OUT and one line per mode: the main frame's and the sandboxed widget frame's OS pids, renderer count and memory before/after,
 *           and how fast the main page answers (evaluate round trip, a timer, a view switch) while the widget runs `while (true) {}`
 * [POS]: E6's experiment, the main reason for leaving WKWebView. The loop goes through the product path: an opaque-origin receiver iframe (sandbox="allow-scripts")
 *        loading a lumenwidget: script registered through the bridge
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { _electron } from '/tmp/lumen-s0-pw/node_modules/playwright-core/index.mjs'
import { mkdirSync, writeFileSync } from 'node:fs'

const APP = process.env.APP ?? '/tmp/lumen-el-app/mac-arm64/LumenEl.app/Contents/MacOS/LumenEl'
const ROOT = process.env.ROOT ?? '/tmp/lumen-el-assert'
const OUT = process.env.OUT ?? '/tmp/lumen-el-isolation-out'
if (!ROOT.startsWith('/tmp/lumen-el-')) throw new Error('ROOT must be /tmp/lumen-el-*')
mkdirSync(OUT, { recursive: true })
const MODES: Record<string, string[]> = {
  default: [],
  'disable IsolateSandboxedIframes': ['--disable-features=IsolateSandboxedIframes'],
  'enable IsolateSandboxedIframes': ['--enable-features=IsolateSandboxedIframes'],
}

const timed = async <T>(work: () => Promise<T>, limit = 3000) => {
  const start = performance.now()
  const value = await Promise.race([work().then(() => 'ok', (error: Error) => `error: ${error.message.split('\n')[0]}`), new Promise(resolve => setTimeout(() => resolve('timeout'), limit))])
  return { ms: Math.round(performance.now() - start), value }
}

const report: Record<string, unknown> = {}
for (const [mode, args] of Object.entries(MODES)) {
  const app = await _electron.launch({ executablePath: APP, args: [`--mastra-data-root=${ROOT}`, ...args] })
  const userData = await app.evaluate(({ app }) => app.getPath('userData'))
  if (!userData.endsWith('/LumenEl')) throw new Error(`refusing userData ${userData}`)
  const page = await app.firstWindow()
  await page.waitForSelector('.reading-section', { timeout: 30_000 })
  await page.waitForTimeout(1500)
  const metrics = () => app.evaluate(({ app }) => app.getAppMetrics().map(m => ({ pid: m.pid, type: m.type, kb: m.memory.workingSetSize, cpu: Math.round(m.cpu.percentCPUUsage) })))
  const frames = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.mainFrame.framesInSubtree.map(frame => ({ url: frame.url, pid: frame.osProcessId, top: frame.parent === null })))
  const before = await metrics()
  const id = await page.evaluate(() => (window as unknown as { lumen: { putWidgetScript(code: string): Promise<string> } }).lumen.putWidgetScript('document.body.dataset.loop = "on"; while (true) {}'))
  await page.evaluate(async scriptId => {
    const frame = document.createElement('iframe')
    frame.setAttribute('sandbox', 'allow-scripts'); frame.id = 'loop-frame'; frame.src = '/widget-receiver.html'
    frame.style.cssText = 'position:fixed;left:0;bottom:0;width:10px;height:10px;opacity:0'
    const ready = new Promise<void>(resolve => window.addEventListener('message', function on(event) { if (event.source === frame.contentWindow && event.data?.type === 'lumen-widget:ready') { window.removeEventListener('message', on); resolve() } }))
    document.body.append(frame)
    await ready
    frame.contentWindow!.postMessage({ type: 'lumen-widget:finalize', html: `<script src="lumenwidget://localhost/${scriptId}.js"></script>`, generation: 1 }, '*')
  }, id)
  await page.waitForTimeout(1500)
  const loopFrames = await frames()
  const roundTrip: unknown[] = [], timer: unknown[] = []
  for (let i = 0; i < 5; i++) {
    roundTrip.push(await timed(() => page.evaluate(() => 1)))
    timer.push(await timed(() => page.evaluate(() => new Promise(resolve => setTimeout(resolve, 0)))))
  }
  const view = await timed(async () => {
    await page.locator('.studio-views:not(.studio-views-ghost) [role=tab]').nth(3).click({ timeout: 2500 })
    await page.waitForSelector('.concept-map', { timeout: 2500 })
  })
  const after = await metrics()
  const top = loopFrames.find(frame => frame.top)!, loop = loopFrames.find(frame => !frame.top && frame.url.includes('widget-receiver') && frame.pid !== undefined && !frame.url.includes('#'))
  const loopFramePids = loopFrames.filter(frame => !frame.top).map(frame => frame.pid)
  const kb = (list: { kb: number }[]) => list.reduce((sum, m) => sum + m.kb, 0)
  report[mode] = { args, topPid: top.pid, framePids: loopFramePids, ownProcess: loopFramePids.some(pid => pid !== top.pid),
    renderersBefore: before.filter(m => m.type === 'Tab').length, renderersAfter: after.filter(m => m.type === 'Tab').length,
    busy: after.filter(m => m.cpu > 80).map(m => ({ pid: m.pid, type: m.type, cpu: m.cpu })),
    memoryKbBefore: kb(before), memoryKbAfter: kb(after), roundTrip, timer, viewSwitch: view, loop: loop?.pid }
  console.log(mode, JSON.stringify(report[mode]))
  await app.close()
}
writeFileSync(`${OUT}/isolation.json`, JSON.stringify(report, null, 2))
