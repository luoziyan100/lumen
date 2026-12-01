/**
 * [INPUT]: a packaged test copy of the shell (APP, the script refuses a userData that is not LumenEl), an isolated root (ROOT, /tmp/lumen-el-* only) served by visual-fixture.ts,
 *          which this script starts; Playwright's _electron driver (main-process evaluate, frames); ps for a renderer's life
 * [OUTPUT]: PASS/FAIL lines and visual-assert.json in OUT: a page stuck in one long synchronous call (fib(60), out of the loop guard's reach) leaves the app answering and gets the
 *           15-second failure line; without leaving the view, 回到上一版 draws the working version within 3 s in another renderer, and so does a fixed version written in the app's
 *           own conversation; the stuck renderer is gone after its frame unloads (seconds recorded); ten versions in a row draw each in its own renderer and settle back to one
 *           visual renderer and the starting renderer count
 * [POS]: the packaged-app proof that a fresh lumenvisual host per document keeps one stuck page from holding the next (Q8, 2026-11-30); the protocol and CSP checks stay in assert-shell.mts
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { _electron } from '/tmp/lumen-s0-pw/node_modules/playwright-core/index.mjs'
import { spawn, execFileSync, type ChildProcess } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const APP = process.env.APP ?? '/tmp/lumen-el-app/mac-arm64/LumenEl.app/Contents/MacOS/LumenEl'
const ROOT = process.env.ROOT ?? '/tmp/lumen-el-visual-assert'
const OUT = process.env.OUT ?? '/tmp/lumen-el-visual-assert-out'
if (!ROOT.startsWith('/tmp/lumen-el-')) throw new Error('ROOT must be /tmp/lumen-el-*')
mkdirSync(OUT, { recursive: true })
const results: { name: string; ok: boolean; detail?: unknown }[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ' ' + JSON.stringify(detail).slice(0, 400)}`) }
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

const fixture: ChildProcess = spawn(process.execPath, ['--experimental-strip-types', fileURLToPath(new URL('./visual-fixture.ts', import.meta.url)), ROOT], { stdio: ['pipe', 'pipe', 'inherit'] })
process.once('exit', () => fixture.kill('SIGTERM'))
const waiting: ((line: string) => void)[] = []
let buffered = ''
fixture.stdout!.on('data', chunk => {
  buffered += String(chunk)
  for (let at = buffered.indexOf('\n'); at >= 0; at = buffered.indexOf('\n')) { const line = buffered.slice(0, at); buffered = buffered.slice(at + 1); waiting.shift()?.(line) }
})
const next = () => new Promise<string>(resolve => waiting.push(resolve))
await next()
const writePage = async (name: string) => { const answer = next(); fixture.stdin!.write(`PAGE ${name}\n`); return Number((await answer).split(' ')[1]) }

const app = await _electron.launch({ executablePath: APP, args: [`--mastra-data-root=${ROOT}`] })
const userData = await app.evaluate(({ app }) => app.getPath('userData'))
if (!userData.endsWith('/Application Support/LumenEl')) { await app.close(); throw new Error(`refusing: userData ${userData} is not the test copy's`) }
const page = await app.firstWindow()
await page.evaluate(() => localStorage.setItem('lumen:locale.v1', JSON.stringify({ version: 1, locale: 'zh' })))

const press = (label: string) => page.evaluate(l => (document.querySelector(`.studio-views:not(.studio-views-ghost) [role=tab][aria-label="${l}"]`) as HTMLElement).click(), label)
async function openTopic() {
  await page.reload()
  await page.locator('.studio-topics .topic', { hasText: '圆上的点' }).click()
  await page.waitForSelector('.studio-views [role=tab]')
  await press('解读'); await page.waitForSelector('.reading-section', { timeout: 15_000 })
  await press('可视化'); await page.waitForSelector('.visual-view', { timeout: 15_000 })
}
const visualPids = async () => [...new Set(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.mainFrame.framesInSubtree.filter(frame => frame.url.startsWith('lumenvisual:')).map(frame => frame.osProcessId)))]
const renderers = () => app.evaluate(({ app }) => app.getAppMetrics().filter(metric => metric.type === 'Tab').length)
const alive = (pid: number) => { try { execFileSync('ps', ['-p', String(pid)]); return true } catch { return false } }
const failed = () => page.evaluate(() => !!document.querySelector('.visual-failed'))
const title = () => page.evaluate(() => document.querySelector('.visual-bar-title')?.textContent ?? '')
async function until(ok: () => Promise<boolean>, ms: number) { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await ok()) return true; return false }
async function rendered(ms: number): Promise<number | null> {
  const start = performance.now()
  const done = await until(async () => {
    const frame = page.frames().find(f => f.url().startsWith('lumenvisual:'))
    return !!frame && await frame.evaluate(() => (window as unknown as { __lumenKit?: { rendered?: boolean } }).__lumenKit?.rendered === true).catch(() => false)
  }, ms)
  return done ? Math.round(performance.now() - start) : null
}
async function reclaimed(pid: number): Promise<number | null> { for (let second = 1; second <= 30; second++) { await sleep(1000); if (!alive(pid)) return second } return null }
async function say(text: string) {
  if (!(await page.locator('.composer-input').isVisible())) { await page.locator('.sprite-orb').focus(); await page.keyboard.press('Enter') }
  await page.waitForSelector('.sprite-floating[data-phase="open"] .composer-input', { state: 'visible' })
  await page.fill('.composer-input', text); await page.press('.composer-input', 'Enter')
}
const fold = () => page.locator('.sprite-floating [aria-label="收回成球"]').first().click().catch(() => {})

try {
  // ---- Stuck, then 回到上一版 in the same view ----
  await writePage('stuck1')
  await openTopic()
  const start = performance.now()
  const failedLine = await until(failed, 20_000)
  const stuck = (await visualPids())[0] ?? 0
  const answer = performance.now(); await page.evaluate(() => 1)
  check('stuck: the app answers while a page is stuck in fib(60), and the failure line comes at about 15 s', failedLine && performance.now() - answer < 200 && performance.now() - start > 14_000, { failedAtMs: Math.round(performance.now() - start) })
  await page.locator('.visual-bar button', { hasText: '回到上一版' }).click()
  const back = await rendered(3000)
  const backPid = (await visualPids())[0] ?? 0
  check('recover: 回到上一版 draws the working version within 3 s in another renderer', back !== null && backPid !== stuck && !(await failed()), { ms: back, stuck, backPid })
  const gone = await reclaimed(stuck)
  check('recover: the stuck renderer is gone after its frame unloads', gone !== null, { seconds: gone })

  // ---- Stuck, then a fixed version written in the app's conversation ----
  await writePage('stuck2')
  await openTopic()
  await until(failed, 20_000)
  const stuck2 = (await visualPids())[0] ?? 0
  await say('PAGE:ok1')
  const followed = await until(async () => (await title()).includes('（ok1）'), 30_000)
  await fold()
  const fixed = await rendered(3000)
  check('recover: a fixed version written while the stuck one is shown draws within 3 s', followed && fixed !== null && (await visualPids())[0] !== stuck2, { followed, ms: fixed })
  check('recover: that stuck renderer is gone too', (await reclaimed(stuck2)) !== null)

  // ---- Ten versions in a row ----
  const baseline = await renderers()
  const rows: unknown[] = []
  for (let i = 2; i <= 11; i++) {
    await say(`PAGE:ok${i}`)
    const shown = await until(async () => (await title()).includes(`（ok${i}）`), 30_000)
    rows.push({ i, shown, ms: await rendered(5000), pids: await visualPids(), renderers: await renderers() })
  }
  await fold(); await sleep(15_000)
  const settled = { visual: await visualPids(), renderers: await renderers(), baseline }
  check('ten versions: each draws in its own renderer', rows.every(row => (row as { shown: boolean; ms: number | null }).shown && (row as { ms: number | null }).ms !== null) && new Set(rows.map(row => (row as { pids: number[] }).pids[0])).size === 10, rows)
  check('ten versions: 15 s later one visual renderer is left and the renderer count is back to the start', settled.visual.length === 1 && settled.renderers <= baseline, settled)
} catch (error) {
  check('no script error', false, String(error))
}
writeFileSync(`${OUT}/visual-assert.json`, JSON.stringify(results, null, 2))
await app.close().catch(() => {})
fixture.kill('SIGTERM')
const failures = results.filter(result => !result.ok).length
console.log(failures === 0 ? `ALL PASS ${results.length}` : `${failures} FAILURES`)
process.exit(failures === 0 ? 0 : 1)
