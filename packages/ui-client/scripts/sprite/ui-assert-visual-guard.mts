/**
 * [INPUT]: a self-contained isolated fixture service (real Controller + controllable model: on 「PAGE:<name>」 it runs run_code and writes visual-loop-pages' page <name> with visual_write)
 *          and the vite dev page on PORT (default 5246, refused when taken); data root LUMEN_ASSERT_ROOT (default /tmp/lumen-iso-guard, /tmp/lumen-* only, wiped at start)
 * [OUTPUT]: browser evidence for the loop guard and the breaker (2026-11-30; Chromium, or `--webkit`; 1440×900):
 *           the working page renders and its self-check has no error; a while (true) on load, a for (;;) behind a button and a for (;;) in a requestAnimationFrame callback each report
 *           「循环超过 1 秒被打断」 with the page's own line and column within 2 seconds of the loop starting, the host then switches views within 1 second, and the failure look carries the line;
 *           the breaker: a version left marked opening (the app froze on it) is not run, the 「这一版卡住了」 line shows with 回到上一版 / 请 AI 修正 / 仍然打开, one look { failed, hung } is posted;
 *           回到上一版 opens the working version as usual; 仍然打开 runs the hung one, and a mark left again is caught again on the next open; a new version is untouched by the old mark;
 *           the live theme: switching the app to dark and back repaints visual-fixture-page's THEME_PAGE in the same document (same birth token, the param kept, one repaint per switch),
 *           its canvas takes the theme's red through stage.color and its SVG fill="var(--lm-blue)" follows
 * [POS]: an acceptance script that swaps the model network only and touches no product protocol; it writes the breaker's mark through the service's own store to stand in for a frozen app.
 *        The real freeze (a backtracking regex the guard cannot reach, the app killed and reopened) is proven in the packaged test app, not here.
 *        Run: node --experimental-strip-types ui-assert-visual-guard.mts <evidence-dir> [--webkit]
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { chromium, webkit } from '/tmp/lumen-s0-pw/node_modules/playwright-core/index.mjs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { assertPortFree, assertRoot } from './assert-env.ts'
import { RING_ANSWERS, RING_DATA, RING_QUOTE, THEME_PAGE } from './visual-fixture-page.ts'
import { LOOP_PAGES, where, type FixturePage } from './visual-loop-pages.ts'
import { createHttpService } from '../../../mastra-service/src/server.ts'
import { acquireServiceLock } from '../../../mastra-service/src/deployment/lock.ts'
import { publishDiscovery, removeDiscovery } from '../../../mastra-service/src/deployment/discovery.ts'
import { fixtureProvider, textReply, toolReply } from '../../../mastra-service/tests/provider-fixture.ts'
import { pagedPdf } from '../../../mastra-service/tests/studio/library-fixtures.ts'
import { ensureTopic } from '../../../mastra-service/tests/topic-fixture.ts'

const out = process.argv[2]
if (!out) throw new Error('evidence dir required')
const S = (await import('../../src/i18n/locales/zh.ts')).zh.studio
const exe = process.env.HOME + '/Library/Caches/ms-playwright/chromium-1228/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'
const port = process.env.PORT ?? '5246'
const root = assertRoot('/tmp/lumen-iso-guard')
assertPortFree(port)
const useWebkit = process.argv.includes('--webkit')
const prefix = useWebkit ? 'webkit-' : ''
const TOPIC = '护栏读书', TOPIC_ID = 'guard'
const results: string[] = []
let failed = 0, failure = ''
const check = (name: string, ok: boolean, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); if (!ok) failed++ }

const seeded = { pdf: '' }
const pages: Record<string, FixturePage> = { ...LOOP_PAGES, ok2: LOOP_PAGES.ok, ok3: LOOP_PAGES.ok, theme: { html: THEME_PAGE, needle: '' } }
const model = (() => {
  let calls = 0
  const call = (name: string, args: unknown) => toolReply(name, args, `call-${++calls}`)
  return fixtureProvider(async request => {
    const index = request.messages.map(message => message.role).lastIndexOf('user')
    const text = JSON.stringify(request.messages[index])
    const tools = request.messages.slice(index).filter(message => message.role === 'tool')
    const name = /PAGE:(\w+)/.exec(text)?.[1]
    if (!name || !pages[name]) return textReply('好的。')
    if (tools.length === 0) return call('run_code', { language: 'node', code: RING_DATA })
    if (tools.length === 1) {
      const run = JSON.parse(String(tools[0]!.content)).runPath
      return call('visual_write', { itemId: seeded.pdf, title: `圆上的点（${name}）`, html: pages[name]!.html, files: [{ path: 'out/ring.json', run }], sealedFiles: [{ path: 'sealed/pick.json', run }], answers: RING_ANSWERS })
    }
    if (tools.length === 2 && !String(tools[1]!.content).includes('"version"')) throw new Error(`visual_write refused ${name}: ${String(tools[1]!.content).slice(0, 300)}`)
    return textReply('写好了。')
  })
})()

await rm(root, { recursive: true, force: true })
await mkdir(root, { recursive: true, mode: 0o700 })
await mkdir(out, { recursive: true })
const lock = acquireServiceLock(root)
const service = await createHttpService({ dataRoot: root, token: lock.identity, model: { baseURL: 'https://fixture.invalid/v1', apiKey: 'fixture', model: 'test', fetch: model.fetch },
  allowedOrigins: [`http://localhost:${port}`] })
const { serve } = await import('@hono/node-server')
const network = serve({ hostname: '127.0.0.1', port: 0, fetch: request => service.app.fetch(request) })
if (!network.listening) await new Promise(resolve => network.once('listening', resolve))
await publishDiscovery(lock, `http://127.0.0.1:${(network.address() as { port: number }).port}`)
const studio = service.application.studio
ensureTopic({ studio }, TOPIC_ID, TOPIC)
seeded.pdf = (await studio.library.add({ name: 'circle.pdf', bytes: pagedPdf([[RING_QUOTE, 'The height of the point is the sine of the angle']]), addedBy: 'you' })).item.id
studio.topics.reference(TOPIC_ID, seeded.pdf)
studio.readings.write(TOPIC_ID, seeded.pdf, { title: '圆上的点', paragraphs: [{ text: '点沿着圆转，高度是角度的正弦。', source: { kind: 'paper', page: 1, quote: RING_QUOTE } }] }, { threadId: null, runId: null })
const db = studio.db
const shownVersion = () => (db.prepare('SELECT version FROM visuals').get() as { version: number } | undefined)?.version ?? 0
const lookRow = () => db.prepare('SELECT version, report FROM visual_looks').get() as { version: number; report: string } | undefined

const vite = spawn('npm', ['run', 'dev', '--', '--port', port, '--strictPort'], { cwd: new URL('../..', import.meta.url).pathname, stdio: 'ignore', detached: true, env: { ...process.env, LUMEN_MASTRA_HOME: root, BROWSER: 'none' } })
process.on('exit', () => { try { process.kill(-vite.pid!, 'SIGTERM') } catch {} })
for (let i = 0; ; i++) {
  try { if ((await fetch(`http://localhost:${port}/`)).ok) break } catch {}
  if (i > 120) throw new Error('vite dev page never came up')
  await new Promise(resolve => setTimeout(resolve, 500))
}
const browser = useWebkit ? await webkit.launch() : await chromium.launch({ executablePath: exe })
const tabLabel = (label: string) => `.studio-views:not(.studio-views-ghost) [role=tab][aria-label="${label}"]`
const frameOf = page => page.frames().find(frame => frame.url().includes('visual-receiver.html'))
const waitFor = async (what: string, ok: () => boolean | Promise<boolean>, ms = 30000) => {
  for (const end = Date.now() + ms; Date.now() < end;) { if (await ok()) return; await new Promise(resolve => setTimeout(resolve, 200)) }
  throw new Error(`timed out waiting for ${what}`)
}
const sayInSprite = async (page, message: string) => {
  if (!(await page.locator('.composer-input').isVisible())) { await page.locator('.sprite-orb').focus(); await page.keyboard.press('Enter') }
  await page.waitForSelector('.sprite-floating[data-phase="open"] .composer-input', { state: 'visible' })
  await page.fill('.composer-input', message)
  await page.press('.composer-input', 'Enter')
}
const closeSprite = async page => {
  const open = page.locator('.sprite-floating[data-phase="open"]')
  if (!(await open.count())) return
  await page.locator(`.sprite-floating [aria-label="${S.sprite.collapse}"]`).click()
  await page.waitForSelector('.sprite-floating[data-phase="closed"]', { state: 'attached', timeout: 5000 }).catch(() => {})
}
const listen = () => {
  const w = window as unknown as { __lm?: { type: string; source?: string; message?: string; t: number }[] }
  if (w.__lm) return
  w.__lm = []
  addEventListener('message', event => { const data = event.data ?? {}; if (typeof data.type === 'string') w.__lm!.push({ type: data.type, source: data.source, message: data.message, t: performance.now() }) })
}
const messages = page => page.evaluate(() => (window as unknown as { __lm: { type: string; source?: string; message?: string; t: number }[] }).__lm)
const rendered = async (page, version: number) => {
  for (let i = 0; i < 160; i++) {
    const frame = frameOf(page)
    const ready = frame && await frame.evaluate(() => (window as unknown as { __lumenKit?: { rendered?: boolean } }).__lumenKit?.rendered === true && !document.documentElement.style.clipPath).catch(() => false)
    if (ready && lookRow()?.version === version) return frame
    await page.waitForTimeout(250)
  }
  const frame = frameOf(page)
  const kit = frame ? await frame.evaluate(() => ({ rendered: (window as unknown as { __lumenKit?: { rendered?: boolean } }).__lumenKit?.rendered, clip: document.documentElement.style.clipPath, body: document.body?.innerText.slice(0, 120) })).catch(e => String(e)) : null
  throw new Error(`version ${version} never rendered: ${JSON.stringify({ frame: !!frame, kit, look: lookRow()?.version, opens: db.prepare('SELECT version, state FROM visual_opens').all(), hung: await page.locator('.visual-hung').count(), failed: await page.locator('.visual-failed').textContent().catch(() => null), recent: (await messages(page)).slice(-6) })}`)
}
async function write(page, name: string): Promise<number> {
  const before = shownVersion()
  await sayInSprite(page, `PAGE:${name}`)
  await waitFor(`the write of ${name}`, () => shownVersion() > before)
  return shownVersion()
}

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
  const page = await context.newPage()
  page.on('pageerror', () => {})
  await page.addInitScript(() => { if (window === window.top) localStorage.setItem('lumen:locale.v1', JSON.stringify({ version: 1, locale: 'zh' })) })
  await page.addInitScript(listen)
  await page.goto(`http://localhost:${port}/`)
  await page.locator('.studio-topics .topic', { hasText: TOPIC }).click()
  await page.locator(tabLabel(S.views.visual)).click()

  const ok = await write(page, 'ok')
  await rendered(page, ok)
  const okReport = JSON.parse(lookRow()!.report)
  check(`${prefix}对照页面照常渲染，自检 0 错误`, okReport.audit === true && okReport.errors.length === 0, JSON.stringify(okReport.errors))

  for (const name of ['load', 'raf', 'click'] as const) {
    const fixture = LOOP_PAGES[name], at = where(fixture), place = `第 ${at.line} 行第 ${at.column} 列`
    const mark = (await messages(page)).length
    const version = await write(page, name)
    let started: number
    if (name === 'click') {
      const frame = await rendered(page, version)
      started = await page.evaluate(() => performance.now())
      await frame.locator('#spin').click({ noWaitAfter: true, timeout: 5000 }).catch(() => {})
    } else {
      await waitFor(`the hello of ${name}`, async () => (await messages(page)).slice(mark).some(m => m.type === 'lumen:hello'))
      started = (await messages(page)).slice(mark).find(m => m.type === 'lumen:hello')!.t
    }
    const ours = (m: { type: string; source?: string; message?: string }) => m.type === 'lumen:diag' && m.source === 'loop' && !!m.message?.includes(place)
    await waitFor(`the loop report of ${name}`, async () => (await messages(page)).slice(mark).some(ours), 15000)
    const diag = (await messages(page)).slice(mark).find(ours)!
    const took = Math.round(diag.t - started)
    check(`${prefix}${name}：2 秒内报出「循环超过 1 秒被打断」与原代码的${place}`, took <= 2000 && diag.message!.startsWith('循环超过 1 秒被打断：') && diag.message!.includes(place), `${took}ms ${diag.message}`)
    await page.waitForSelector('.visual-failed', { timeout: 3000 }).catch(() => null)
    check(`${prefix}${name}：中栏出现失败那一行`, await page.locator('.visual-failed').isVisible())
    await page.screenshot({ path: `${out}/${prefix}loop-${name}.png` })
    const switched = Date.now()
    await page.locator(tabLabel(S.views.reading)).click({ timeout: 5000 })
    await page.waitForSelector(`${tabLabel(S.views.reading)}[aria-selected=true]`, { timeout: 5000 })
    const switchMs = Date.now() - switched
    check(`${prefix}${name}：打断后宿主仍能响应，切视图 ${switchMs}ms`, switchMs <= 1000)
    await page.locator(tabLabel(S.views.visual)).click()
    await waitFor(`the failure look of ${name}`, () => { const row = lookRow(); return !!row && row.version === version && JSON.parse(row.report).failed === true }, 20000)
    const report = JSON.parse(lookRow()!.report)
    check(`${prefix}${name}：失败 look 带行号`, report.failed === true && String(report.errors?.[0] ?? '').includes(place), JSON.stringify(report.errors))
    await page.locator(tabLabel(S.views.reading)).click()
  }

  await page.locator(tabLabel(S.views.visual)).click()
  const themed = await rendered(page, await write(page, 'theme'))
  await closeSprite(page)
  const probe = () => themed.evaluate(() => {
    const w = window as unknown as { __born: number; __draws: number; __p: { values: { step: number }; set: (name: string, value: number) => void } }
    const pixel = [...(document.getElementById('swatch') as HTMLCanvasElement).getContext('2d')!.getImageData(12, 12, 1, 1).data].slice(0, 3).join(',')
    return { born: w.__born, draws: w.__draws, step: w.__p.values.step, pixel, fill: getComputedStyle(document.querySelector('#mark rect')!).fill, theme: document.documentElement.dataset.theme }
  })
  const flip = async (scheme: 'dark' | 'light') => {
    await page.evaluate(value => { document.documentElement.style.colorScheme = value }, scheme)
    await waitFor(`the page in ${scheme}`, async () => (await probe().catch(() => null))?.theme === scheme, 10000)
    return probe()
  }
  await themed.evaluate(() => (window as unknown as { __p: { set: (name: string, value: number) => void } }).__p.set('step', 3))
  const light = await probe()
  const dark = await flip('dark')
  check(`${prefix}换暗色：同一份文档原地重画，不重开页面、参数仍在`, dark.born === light.born && dark.step === 3 && dark.draws === light.draws + 1 && (await page.locator('.visual-frame').count()) === 1,
    `${JSON.stringify(light)} → ${JSON.stringify(dark)}`)
  check(`${prefix}换暗色：canvas 经 stage.color 取到暗色的 red，SVG 的 var(--lm-blue) 跟着变`, light.pixel === '194,59,51' && dark.pixel === '239,107,95' && light.fill === 'rgb(61, 111, 214)' && dark.fill === 'rgb(122, 162, 240)',
    `${light.pixel} ${light.fill} → ${dark.pixel} ${dark.fill}`)
  await page.screenshot({ path: `${out}/${prefix}theme-dark.png` })
  const relit = await flip('light')
  check(`${prefix}换回亮色：再重画一次，回到亮色`, relit.born === light.born && relit.draws === light.draws + 2 && relit.pixel === light.pixel && relit.fill === light.fill, JSON.stringify(relit))
  await page.locator(tabLabel(S.views.reading)).click()

  const good = await write(page, 'ok2')
  await closeSprite(page)
  await rendered(page, good)
  const hungVersion = await write(page, 'ok3')
  await rendered(page, hungVersion)
  studio.visuals.open(TOPIC_ID, seeded.pdf, { version: hungVersion, force: false })
  await page.reload()
  await page.locator(tabLabel(S.views.visual)).click()
  await page.waitForSelector('.visual-hung', { timeout: 15000 })
  const hungRow = await page.evaluate(() => ({ text: document.querySelector('.visual-hung span')?.textContent, buttons: [...document.querySelectorAll('.visual-hung button')].map(b => b.textContent), frame: !!document.querySelector('.visual-frame') }))
  check(`${prefix}保险丝：记号留着就不运行，只显示「${S.visual.hung}」和三个按钮`, hungRow.text === S.visual.hung && !hungRow.frame && JSON.stringify(hungRow.buttons) === JSON.stringify([S.visual.rollback, S.visual.fix, S.visual.openAnyway]), JSON.stringify(hungRow))
  await waitFor('the hung look', () => { const row = lookRow(); return !!row && row.version === hungVersion && JSON.parse(row.report).hung === true }, 10000)
  const hungReport = JSON.parse(lookRow()!.report)
  check(`${prefix}保险丝：上报一次 hung 的 look`, hungReport.failed === true && hungReport.hung === true && /没交回就被中断/.test(String(hungReport.errors?.[0])), JSON.stringify(hungReport))
  await page.screenshot({ path: `${out}/${prefix}hung.png` })
  await page.reload()
  await page.locator(tabLabel(S.views.visual)).click()
  await page.waitForSelector('.visual-hung', { timeout: 15000 })
  check(`${prefix}保险丝：重开仍然拦住`, !(await page.locator('.visual-frame').count()))

  await closeSprite(page)
  await page.locator('.visual-hung button', { hasText: S.visual.openAnyway }).click()
  await rendered(page, hungVersion).catch(() => null)
  const forcedFrame = frameOf(page)
  const forced = !!forcedFrame && await forcedFrame.evaluate(() => (window as unknown as { __lumenKit?: { rendered?: boolean } }).__lumenKit?.rendered === true).catch(() => false)
  check(`${prefix}保险丝：「${S.visual.openAnyway}」照常运行这一版`, forced)
  studio.visuals.open(TOPIC_ID, seeded.pdf, { version: hungVersion, force: false })
  await page.reload()
  await page.locator(tabLabel(S.views.visual)).click()
  await page.waitForSelector('.visual-hung', { timeout: 15000 })
  check(`${prefix}保险丝：「${S.visual.openAnyway}」之后再卡住，下次照样拦住`, !(await page.locator('.visual-frame').count()))

  await closeSprite(page)
  await page.locator('.visual-hung button', { hasText: S.visual.rollback }).click()
  await waitFor('the rollback', () => shownVersion() === good)
  const back = frameOf(page) ? true : await page.waitForSelector('.visual-frame', { timeout: 10000 }).then(() => true, () => false)
  const backReady = back && await (async () => { for (let i = 0; i < 80; i++) { const f = frameOf(page); if (f && await f.evaluate(() => (window as unknown as { __lumenKit?: { rendered?: boolean } }).__lumenKit?.rendered === true).catch(() => false)) return true; await page.waitForTimeout(250) } return false })()
  check(`${prefix}保险丝：「${S.visual.rollback}」之后照常打开`, backReady && !(await page.locator('.visual-hung').count()))
  await page.reload()
  await page.locator(tabLabel(S.views.visual)).click()
  await page.waitForSelector('.visual-frame', { timeout: 15000 })
  check(`${prefix}保险丝：回退后重开也照常`, !(await page.locator('.visual-hung').count()))

  const fresh = await write(page, 'ok')
  await rendered(page, fresh)
  check(`${prefix}保险丝：新的一版不受旧记号影响`, !(await page.locator('.visual-hung').count()) && fresh > hungVersion)
  await writeFile(`${out}/${prefix}guard-messages.json`, JSON.stringify(await messages(page), null, 1))
  await context.close()
} catch (error) {
  failure = error instanceof Error ? `${error.message}\n${error.stack}` : String(error)
  failed++
} finally {
  results.forEach(line => console.log(line))
  if (failure) console.log(`ERROR\n${failure}`)
  console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILURES`)
  await browser.close()
  network.close()
  await service.close()
  await removeDiscovery(lock)
  lock.release()
  try { process.kill(-vite.pid!, 'SIGTERM') } catch {}
  await rm(root, { recursive: true, force: true })
  process.exit(failed === 0 ? 0 : 1)
}
