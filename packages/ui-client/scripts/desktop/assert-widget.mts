/**
 * [INPUT]: a packaged test copy of the shell (APP, the script refuses a userData that is not LumenEl), an isolated root (ROOT, /tmp/lumen-el-* only) served by widget-fixture.ts,
 *          which this script starts; Playwright's _electron driver (main-process evaluate, frames); ps for a renderer's life
 * [OUTPUT]: PASS/FAIL lines and widget-assert.json in OUT: three reading widgets run in three renderers apart from each other and from the page; with one stuck in fib(60) the other two
 *           answer within 2 s and a widget opened with 「打开」 draws within 3 s; the stuck renderer is gone after its frame unloads (seconds recorded); ten widgets opened and closed
 *           settle back to the starting renderer count within 15 s; a widget that throws on the 5th line of its page reports that line and column of the page as written (the registered script is padded; V8 points at the property it read, column 6),
 *           with that line marked > in the failure line's title (2026-11-30, page-error-feedback). Observations (recorded, never failed): renderer memory with three widgets open
 * [POS]: the packaged-app proof that one stuck widget breaks only itself (task 2026-11-30-lumen-sandbox-followup, W1) and that a page error comes back in the model's own coordinates (2026-11-30-lumen-page-error-feedback); the protocol, CSP and navigation checks stay in assert-shell.mts
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { _electron, type Frame } from '/tmp/lumen-s0-pw/node_modules/playwright-core/index.mjs'
import { spawn, execFileSync, type ChildProcess } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const APP = process.env.APP ?? '/tmp/lumen-el-app/mac-arm64/LumenEl.app/Contents/MacOS/LumenEl'
const ROOT = process.env.ROOT ?? '/tmp/lumen-el-widget-assert'
const OUT = process.env.OUT ?? '/tmp/lumen-el-widget-assert-out'
if (!ROOT.startsWith('/tmp/lumen-el-')) throw new Error('ROOT must be /tmp/lumen-el-*')
mkdirSync(OUT, { recursive: true })
const results: { name: string; ok: boolean; detail?: unknown }[] = []
const observed: Record<string, unknown> = {}
const check = (name: string, ok: boolean, detail?: unknown) => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ' ' + JSON.stringify(detail).slice(0, 400)}`) }
const observe = (name: string, detail: unknown) => { observed[name] = detail; console.log(`OBSERVE ${name} ${JSON.stringify(detail).slice(0, 400)}`) }
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
const within = <T,>(work: Promise<T>, ms: number) => Promise.race([work, sleep(ms).then(() => undefined)]).catch(() => undefined)

const fixture: ChildProcess = spawn(process.execPath, ['--experimental-strip-types', fileURLToPath(new URL('./widget-fixture.ts', import.meta.url)), ROOT], { stdio: ['ignore', 'pipe', 'inherit'] })
process.once('exit', () => fixture.kill('SIGTERM'))
await new Promise<void>((resolve, reject) => {
  fixture.stdout!.on('data', chunk => { if (String(chunk).includes('ready')) resolve() })
  fixture.once('exit', code => reject(new Error(`fixture exited ${code}`)))
})

const app = await _electron.launch({ executablePath: APP, args: [`--mastra-data-root=${ROOT}`] })
const userData = await app.evaluate(({ app }) => app.getPath('userData'))
if (!userData.endsWith('/Application Support/LumenEl')) { await app.close(); fixture.kill('SIGTERM'); throw new Error(`refusing: userData ${userData} is not the test copy's`) }
const page = await app.firstWindow()
await page.evaluate(() => localStorage.setItem('lumen:locale.v1', JSON.stringify({ version: 1, locale: 'zh' })))

const press = (label: string) => page.evaluate(l => (document.querySelector(`.studio-views:not(.studio-views-ghost) [role=tab][aria-label="${l}"]`) as HTMLElement).click(), label)
async function openTopic(name: string) {
  await page.reload()
  await page.locator('.studio-topics .topic', { hasText: name }).click()
  await page.waitForSelector('.studio-views [role=tab]')
  await press('概念图'); await sleep(500)
}
const mainPid = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.mainFrame.osProcessId)
const childPids = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.mainFrame.framesInSubtree.filter(frame => frame.parent !== null).map(frame => ({ url: frame.url, pid: frame.osProcessId })))
const renderers = () => app.evaluate(({ app }) => app.getAppMetrics().filter(metric => metric.type === 'Tab').map(metric => ({ pid: metric.pid, kb: metric.memory.workingSetSize })))
const alive = (pid: number) => { try { execFileSync('ps', ['-p', String(pid)]); return true } catch { return false } }
async function until(ok: () => Promise<boolean>, ms: number) { for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await ok()) return true; return false }
async function reclaimed(pid: number): Promise<number | null> { for (let second = 1; second <= 30; second++) { await sleep(1000); if (!alive(pid)) return second } return null }
async function answers(): Promise<number | null> { const start = performance.now(); return (await within(page.evaluate(() => 1), 2000)) === 1 ? Math.round(performance.now() - start) : null }

/** Widget frames by the name in their bar, read from the parent page so a stuck child cannot hold the lookup */
async function frameOf(name: string): Promise<Frame | undefined> {
  for (const frame of page.frames()) {
    if (frame === page.mainFrame()) continue
    const owner = await within(frame.frameElement().then(element => element.evaluate(el => el.closest('.reading-widget')?.querySelector('.reading-widget-name')?.textContent ?? '')), 1000)
    if (owner === name) return frame
  }
}
/** Pid per widget name: the page lists its iframes in order with their src, the main process lists child frames with url and pid */
async function pidsByName(): Promise<Record<string, number>> {
  const shown = await page.evaluate(() => [...document.querySelectorAll('iframe.widget-iframe')].map(frame => ({ name: frame.closest('.reading-widget')?.querySelector('.reading-widget-name')?.textContent ?? '', src: (frame as HTMLIFrameElement).src })))
  const frames = await childPids()
  const unique = new Set(shown.map(item => item.src)).size === shown.length
  return Object.fromEntries(shown.map((item, i) => [item.name, (unique ? frames.find(frame => frame.url === item.src) : frames[i])?.pid ?? 0]))
}
async function ready(name: string, ms: number): Promise<number | null> {
  const start = performance.now()
  const done = await until(async () => {
    const frame = await frameOf(name)
    return !!frame && (await within(frame.evaluate(() => document.getElementById('ok')?.dataset.ready === '1'), 500)) === true
  }, ms)
  return done ? Math.round(performance.now() - start) : null
}
async function respond(name: string): Promise<number | null> {
  const frame = await frameOf(name)
  if (!frame) return null
  const start = performance.now()
  return (await within(frame.evaluate(() => document.getElementById('ok')?.dataset.ready ?? ''), 2000)) === '1' ? Math.round(performance.now() - start) : null
}
const openIdle = (title: string) => page.locator('.reading-widget-idle', { hasText: title }).getByRole('button', { name: '打开' }).click()

try {
  // ---- Memory with three working widgets open ----
  await openTopic('十个小实验')
  const before = await renderers()
  await press('解读'); await page.waitForSelector('.reading-section', { timeout: 15_000 })
  for (const name of ['第1个', '第2个', '第3个']) await ready(name, 10_000)
  await sleep(1000)
  const three = await renderers()
  const sum = (rows: { kb: number }[]) => rows.reduce((total, row) => total + row.kb, 0)
  observe('memory: renderers and their working set with three widgets open vs none', { none: { count: before.length, kb: sum(before) }, three: { count: three.length, kb: sum(three) }, deltaKb: sum(three) - sum(before) })

  // ---- Ten widgets opened, then closed ----
  const tenPids: unknown[] = []
  for (let i = 4; i <= 10; i++) { await openIdle(`第${i}个`); tenPids.push({ i, ms: await ready(`第${i}个`, 5000) }) }
  const ten = await pidsByName()
  const tenRenderers = (await renderers()).length
  await press('概念图'); await sleep(15_000)
  const settled = (await renderers()).length
  check('ten widgets: each in its own renderer', new Set(Object.values(ten)).size === 10 && !Object.values(ten).includes(0), { ten, opened: tenPids, renderersOpen: tenRenderers })
  check('ten widgets: 15 s after closing the renderer count is back to the start', settled <= before.length, { before: before.length, settled })

  // ---- One stuck, the others answer ----
  await openTopic('卡住的小实验')
  await press('解读'); await page.waitForSelector('.reading-section', { timeout: 15_000 })
  await ready('甲', 10_000); await ready('乙', 10_000)
  await sleep(1500)
  const pids = await pidsByName(), main = await mainPid()
  check('three widgets: renderers differ from each other and from the page', new Set([pids['卡住'], pids['甲'], pids['乙'], main]).size === 4 && !Object.values(pids).includes(0), { ...pids, main, frames: await childPids(), renderers: await renderers() })
  const page1 = await answers(), a = await respond('甲'), b = await respond('乙')
  check('stuck: the page answers and the other two widgets answer within 2 s', page1 !== null && a !== null && b !== null, { pageMs: page1, 甲: a, 乙: b })
  await openIdle('丙')
  const opened = await ready('丙', 3000)
  check('stuck: a widget opened with 打开 draws within 3 s', opened !== null, { ms: opened, pid: (await pidsByName())['丙'] })
  const stuck = pids['卡住'] ?? 0
  await press('概念图')
  const gone = stuck && stuck !== main ? await reclaimed(stuck) : null
  check('stuck: its renderer is gone after its frame unloads', gone !== null, { pid: stuck, seconds: gone })

  // ---- A script error on a known line reports the page's own line and column, with the code there (2026-11-30, page-error-feedback) ----
  await openTopic('报错的小实验')
  await page.evaluate(() => { const box = window as unknown as { __diag: unknown[] }; box.__diag = []; addEventListener('message', event => { if (event.data?.type === 'lumen-widget:diag' && event.data.kind === 'error') box.__diag.push(event.data) }) })
  await press('解读')
  const shown = await until(() => page.evaluate(() => !!document.querySelector('.reading-widget-failed')), 10_000)
  const title = await page.evaluate(() => document.querySelector('.reading-widget-failed')?.getAttribute('title') ?? null)
  const diag = await page.evaluate(() => (window as unknown as { __diag: { src: string; line: number; column: number }[] }).__diag)
  // THROWS reads a property of null on the 5th line of the page; V8 points at the property (column 6): the registered script is padded to the page's coordinates
  check('runtime error: the failure line shows within 10 s and carries the error, 位置：第 5 行第 6 列 and that line marked >', shown && !!title?.includes('boom') && title.includes('位置：第 5 行第 6 列') && /^> 5 \| null\.boom;$/m.test(title), title)
  check('runtime error: the receiver names the registered script and the page\'s own coordinates', diag.length === 1 && diag[0]!.src.startsWith('lumenwidget://localhost/') && diag[0]!.line === 5 && diag[0]!.column === 6, JSON.stringify(diag))
} catch (error) {
  check('no script error', false, String(error))
}
writeFileSync(`${OUT}/widget-assert.json`, JSON.stringify({ results, observed }, null, 2))
await app.close().catch(() => {})
fixture.kill('SIGTERM')
const failures = results.filter(result => !result.ok).length
console.log(failures === 0 ? `ALL PASS ${results.length}` : `${failures} FAILURES`)
process.exit(failures === 0 ? 0 : 1)
