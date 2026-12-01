/**
 * [INPUT]: a self-contained isolated fixture service (real Controller + controllable model: on 「做可视化」 it runs run_code, writes visual-fixture-page's 3D + prediction page with visual_write and calls visual_look;
 *          on BREAK-IT it writes the same page with a runtime throw; on CASCADE-IT a page whose first throw is followed by one throw per animation frame; on the fix request it answers in words) and the vite dev page on PORT (default 5244, refused when taken);
 *          data root LUMEN_ASSERT_ROOT (default /tmp/lumen-vis-assert, /tmp/lumen-* only, wiped at start); a seeded reading on the paper, so the Materials row offers 「做可视化」
 * [OUTPUT]: browser evidence for the Visuals view (2026-11-29; Chromium, or `--webkit`; each run four passes: light and dark, the centre with both panes open and with the left pane folded, one pass in English):
 *           before any visual the view is the lamp alone with no text and no button; 「做可视化」 sends the model text, the app follows the write into the view, the page renders and the kit self-check
 *           reaches visual_look (W1: the step param changes data, the camera changes the view; the bet card and the stage share the screen; the on-screen illus mark counts for the floor and every basis target gets a box; no page error); a bet lands once in
 *           visual_bets, reveals on the spot and moves the stage to the question's moment (step 6); a reload keeps the verdict and the moment; a broken version shows the one failure line, and
 *           the broken version posts a failure look (report.failed, the diagnostic in errors: the error, 「位置：第 N 行第 M 列」 of the page as the model wrote it and the code there, the line marked `>`; the same text in the fix request); a page that throws once and then in every animation frame keeps its first error as the failure line (the later ones never replace it) and its look holds at most 30 diagnostics, the first being that error (2026-11-30, Chromium's first pass); 「请 AI 修正」 sends the fix request; 回到上一版 brings back the working version with its bet; 原文 opens the paper beside the stage. Every pass: the iframe width, the tier, dark reaching the page,
 *           a wait for a look that times out prints the pass's request timeline (every visuals route's answer) and the stores, so a missing look can be traced;
 *           the bar on one line, no horizontal overflow, a screenshot; with both panes open the centre is 700–950 wide; the last pass shrinks the window until the page is 550×380 (tiny): the result line sits
 *           clear of the title, no button wraps, nothing overflows
 * [POS]: an acceptance script that swaps the model network only and touches no product protocol; screenshots and the audit reports land in the evidence directory, never in the repo.
 *        Run: node --experimental-strip-types ui-assert-visuals.mts <evidence-dir> [--webkit]
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { chromium, webkit, type Page } from '/tmp/lumen-s0-pw/node_modules/playwright-core/index.mjs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { assertPortFree, assertRoot } from './assert-env.ts'
import { BROKEN_PAGE, RING_ANSWERS, RING_DATA, RING_PAGE, RING_QUOTE } from './visual-fixture-page.ts'
import { createHttpService } from '../../../mastra-service/src/server.ts'
import { acquireServiceLock } from '../../../mastra-service/src/deployment/lock.ts'
import { publishDiscovery, removeDiscovery } from '../../../mastra-service/src/deployment/discovery.ts'
import { fixtureProvider, textReply, toolReply } from '../../../mastra-service/tests/provider-fixture.ts'
import { pagedPdf } from '../../../mastra-service/tests/studio/library-fixtures.ts'
import { ensureTopic } from '../../../mastra-service/tests/topic-fixture.ts'

const out = process.argv[2]
if (!out) throw new Error('evidence dir required')
const catalogs = { zh: (await import('../../src/i18n/locales/zh.ts')).zh, en: (await import('../../src/i18n/locales/en.ts')).en }
const seedLocale = locale => { if (window === window.top) localStorage.setItem('lumen:locale.v1', JSON.stringify({ version: 1, locale })) }
const seedDark = () => { if (window === window.top) localStorage.setItem('lumen:appearance.v2', JSON.stringify({ version: 1, mode: 'dark', skinId: 'yan-clear', overlay: 0, blurPx: 0, latinFont: 'source-serif', cjkFont: 'wenkai', justify: false })) }
const exe = process.env.HOME + '/Library/Caches/ms-playwright/chromium-1228/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'
const port = process.env.PORT ?? '5244'
const root = assertRoot('/tmp/lumen-vis-assert')
assertPortFree(port)
const useWebkit = process.argv.includes('--webkit')
const TOPIC = '圆周读书', TOPIC_ID = 'vis'
/** The ring page that throws once, then in every animation frame: the first error is the one the person must read */
const CASCADE_ANCHOR = "const ring = await data.load('out/ring.json')"
const CASCADE_PAGE = RING_PAGE.replace(CASCADE_ANCHOR, `${CASCADE_ANCHOR}\nlet frames = 0\nrequestAnimationFrame(function cascade() { if (++frames <= 50) requestAnimationFrame(cascade); throw new Error('frameBoom') })\nthrow new Error('rootBoom')`)
const results: string[] = []
/** The request timeline of the current pass, printed when a wait for a look times out */
const net: string[] = []
let failed = 0, failure = '', currentPage: Page | undefined
const check = (name: string, ok: boolean, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); if (!ok) failed++ }

const seeded = { pdf: '' }
const toolTexts: string[] = [], userTexts: string[] = []
const model = (() => {
  let calls = 0, run = ''
  const call = (name: string, args: unknown) => toolReply(name, args, `call-${++calls}`)
  const write = (html: string, title: string) => call('visual_write', { itemId: seeded.pdf, title, html, files: [{ path: 'out/ring.json', run }], sealedFiles: [{ path: 'sealed/pick.json', run }], answers: RING_ANSWERS })
  return fixtureProvider(async request => {
    const index = request.messages.map(message => message.role).lastIndexOf('user')
    const text = JSON.stringify(request.messages[index])
    const tools = request.messages.slice(index).filter(message => message.role === 'tool')
    if (tools.length) toolTexts.push(String(tools.at(-1)!.content))
    if (!tools.length) userTexts.push(text)
    if (text.includes('做一件可视化')) {
      if (tools.length === 0) return call('run_code', { language: 'node', code: RING_DATA })
      if (tools.length === 1) { run = JSON.parse(String(tools[0]!.content)).runPath; return write(RING_PAGE, '圆上的点') }
      if (tools.length === 2) return call('visual_look', { itemId: seeded.pdf })
      return textReply('可视化做好了。')
    }
    if (text.includes('BREAK-IT') && tools.length === 0) return write(BROKEN_PAGE, '圆上的点（坏）')
    if (text.includes('CASCADE-IT') && tools.length === 0) return write(CASCADE_PAGE, '圆上的点（级联）')
    return textReply('好的。')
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
const lookRow = () => db.prepare('SELECT version, png, width, height, report FROM visual_looks').get() as { version: number; png: Uint8Array | null; width: number; height: number; report: string } | undefined

const vite = spawn('npm', ['run', 'dev', '--', '--port', port, '--strictPort'], { cwd: new URL('../..', import.meta.url).pathname, stdio: 'ignore', detached: true, env: { ...process.env, LUMEN_MASTRA_HOME: root, BROWSER: 'none' } })
process.on('exit', () => { try { process.kill(-vite.pid!, 'SIGTERM') } catch {} })
for (let i = 0; ; i++) {
  try { if ((await fetch(`http://localhost:${port}/`)).ok) break } catch {}
  if (i > 120) throw new Error('vite dev page never came up')
  await new Promise(resolve => setTimeout(resolve, 500))
}
const browser = useWebkit ? await webkit.launch() : await chromium.launch({ executablePath: exe })
const prefix = useWebkit ? 'webkit-' : ''
const tab = (page, label: string) => page.locator(`.studio-views:not(.studio-views-ghost) [role=tab][aria-label="${label}"]`).click()
const frameOf = page => page.frames().find(frame => frame.url().includes('visual-receiver.html'))
async function drawn(page, version?: number) {
  await page.waitForSelector('.visual-frame')
  for (let i = 0; i < 120; i++) {
    const frame = frameOf(page)
    const ready = frame && await frame.evaluate(() => window.__lumenKit?.rendered === true && document.documentElement.style.visibility !== 'hidden').catch(() => false)
    if (ready && (version === undefined || lookRow()?.version === version)) return frame
    await page.waitForTimeout(250)
  }
  throw new Error('the visual page never finished rendering')
}
async function open(locale: string, w: number, h: number, dark: boolean) {
  const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 })
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  // Every visuals request's answer (method, status, path, body head) and every console error, kept so a wait that times out can show what the page actually sent (2026-11-30: the failure look went missing twice in 13 runs, never again in 9 instrumented runs)
  page.on('response', r => { const u = r.url(); if (/\/visuals|\/look|\/open|\/rolled|\/bet/.test(u)) net.push(`${new Date().toISOString().slice(11, 23)} ${r.status()} ${r.request().method()} ${new URL(u).pathname} ${r.request().postData()?.slice(0, 160) ?? ''}`) })
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') net.push(`${new Date().toISOString().slice(11, 23)} console.${m.type()}: ${m.text().slice(0, 200)}`) })
  page.on('requestfailed', r => net.push(`${new Date().toISOString().slice(11, 23)} FAILED ${r.method()} ${r.url()} ${r.failure()?.errorText ?? ''}`))
  page.on('framenavigated', f => { if (f === page.mainFrame()) net.push(`${new Date().toISOString().slice(11, 23)} NAVIGATED ${f.url()}`) })
  page.on('crash', () => net.push(`${new Date().toISOString().slice(11, 23)} PAGE CRASH`))
  await page.addInitScript(seedLocale, locale)
  if (dark) await page.addInitScript(seedDark)
  await page.goto(`http://localhost:${port}/`)
  await page.locator('.studio-topics .topic', { hasText: TOPIC }).click()
  return { context, page, errors }
}
const sayInSprite = async (page, message: string) => {
  if (!(await page.locator('.composer-input').isVisible())) { await page.locator('.sprite-orb').focus(); await page.keyboard.press('Enter') }
  await page.waitForSelector('.sprite-floating[data-phase="open"] .composer-input', { state: 'visible' })
  await page.fill('.composer-input', message)
  await page.press('.composer-input', 'Enter')
}
/** What the page sent to the visuals routes and what the stores hold: for a look that never came */
const timeline = async (db, page) => `timeline:\n${net.join('\n')}\nhidden: ${page ? await page.evaluate(() => document.hidden).catch(() => '?') : 'no page'}\nfailed title: ${page ? await page.locator('.visual-failed').getAttribute('title').catch(() => '(none)') : '?'}\nhung: ${page ? await page.locator('.visual-hung').count().catch(() => '?') : '?'} frames: ${page ? await page.locator('.visual-frame').count().catch(() => '?') : '?'} lamp: ${page ? await page.locator('.studio-later-object').count().catch(() => '?') : '?'} view: ${page ? await page.evaluate(() => document.querySelector('.studio-views:not(.studio-views-ghost) [role=tab][aria-selected=true]')?.getAttribute('aria-label') ?? '?').catch(() => '?') : '?'}\nopens: ${JSON.stringify(db.prepare('SELECT visual_id, version, state FROM visual_opens').all())}\nvisuals: ${JSON.stringify(db.prepare('SELECT id, version FROM visuals').all())}\nlooks: ${JSON.stringify(db.prepare('SELECT version, substr(report,1,300) r FROM visual_looks').all())}`
const waitFor = async (what: string, ok: () => boolean | Promise<boolean>, ms = 30000) => {
  for (const end = Date.now() + ms; Date.now() < end;) { if (await ok()) return; await new Promise(resolve => setTimeout(resolve, 200)) }
  throw new Error(`timed out waiting for ${what}`)
}
const frameState = frame => frame.evaluate(() => {
  const result = document.querySelector('.lm-predict-result') as HTMLElement | null
  return { step: window.lumenParams?.step, read: document.getElementById('read')?.textContent, revealed: !!result && !result.hidden, verdict: result?.textContent ?? '',
    pressed: document.querySelector('.lm-choice button[aria-pressed=true]')?.getAttribute('data-value') ?? null, answer: document.querySelector('.lm-choice button.is-answer')?.getAttribute('data-value') ?? null }
})

try {
  const matrix: [string, boolean, boolean][] = [['zh', false, true], ['zh', true, true], ['en', false, false], ['zh', true, false]]
  for (const [pass, [locale, dark, both]] of matrix.entries()) {
    const S = catalogs[locale].studio, tag = `${prefix}${locale} ${dark ? 'dark' : 'light'} ${both ? 'both-panes' : 'one-pane'}`
    const shot = (name: string) => `${out}/${prefix}${locale}-${dark ? 'dark' : 'light'}-${both ? 'both' : 'one'}-${name}.png`
    const { context, page, errors } = await open(locale, 1440, 900, dark)
    net.length = 0
    currentPage = page
    if (!both) { await page.keyboard.press('Meta+KeyB'); await page.waitForTimeout(400) }
    let frame
    if (pass === 0) {
      await tab(page, S.views.visual)
      await page.waitForSelector('.studio-later .studio-later-object svg')
      const empty = await page.evaluate(() => {
        const stage = document.querySelector('.studio-stage')!.getBoundingClientRect(), object = document.querySelector('.studio-later-object')!.getBoundingClientRect()
        const words = [...document.querySelectorAll('.studio-stage *')].filter(node => !node.closest('svg') && node.children.length === 0 && node.textContent!.trim()).length
        return { dx: Math.abs((object.left + object.right) / 2 - (stage.left + stage.right) / 2), words, buttons: document.querySelectorAll('.studio-stage button').length, label: document.querySelector('.studio-later')!.getAttribute('aria-label') }
      })
      check(`${tag} 空的可视化视图：只有台灯、居中、没有字和按钮，读屏名是「${S.visual.empty}」`, empty.dx <= 8 && empty.words === 0 && empty.buttons === 0 && empty.label === S.visual.empty, JSON.stringify(empty))
      await page.screenshot({ path: shot('empty') })
      await tab(page, S.views.reading)
      const make = page.locator('.material-visual')
      check(`${tag} 有解读的材料行出现「${S.visual.make}」`, (await make.textContent()) === S.visual.make)
      await make.click()
      frame = await drawn(page, 1)
      await waitFor('visual_look', () => toolTexts.some(text => text.includes('"seen":true')))
      const view = await page.evaluate(() => document.querySelector('.studio-views:not(.studio-views-ghost) [role=tab][aria-selected=true]')?.getAttribute('aria-label'))
      check(`${tag} 写完后视图跟到「${S.views.visual}」`, view === S.views.visual, String(view))
      check(`${tag} 发出的是 MODEL_TEXT.visualMake`, userTexts.some(text => text.includes('请为《') && text.includes('做一件可视化') && text.includes(seeded.pdf)))
      const row = lookRow()!, report = JSON.parse(row.report)
      await writeFile(`${out}/${prefix}look-report.json`, JSON.stringify(report, null, 2))
      const manip = report.manipulations ?? []
      check(`${tag} 自检到了 visual_look：版本 1、截图为空（浏览器不在桌面壳）、报告带自检`, row.version === 1 && row.png === null && report.audit === true, JSON.stringify({ version: row.version, audit: report.audit }))
      check(`${tag} 自检：没有错误`, Array.isArray(report.errors) && report.errors.length === 0, JSON.stringify(report.errors))
      check(`${tag} 自检：步数改数据（W1），相机只改视图`, manip.some(m => m.kind === 'param' && m.name === 'step' && m.effect === 'data') && manip.some(m => m.kind === 'camera' && m.effect === 'view'), JSON.stringify(manip))
      check(`${tag} 自检：押注那一屏主画面与题目卡同屏`, report.screen?.length === 1 && report.screen[0].ok === true, JSON.stringify(report.screen))
      check(`${tag} 自检：首屏的示意上标算进底线，依据开着时每项都有框`, report.floor?.used === 1 && report.floor.inView === 1 && report.floor.floorOk === true && report.basis?.targets > 0 && report.basis.missing === 0, JSON.stringify({ floor: report.floor, basis: report.basis }))
      check(`${tag} 自检之后参数复原、页面可见`, (await frameState(frame)).step === 0, JSON.stringify(await frameState(frame)))
      const tool = JSON.parse(toolTexts.find(text => text.includes('"seen":true'))!)
      check(`${tag} visual_look 把报告交给模型`, tool.report?.audit === true && /没有截图/.test(tool.note), tool.note)

      await frame.locator('.lm-choice button[data-value=top]').click()
      await waitFor('the reveal', async () => (await frameState(frame)).revealed)
      await page.waitForTimeout(500)
      const after = await frameState(frame)
      const bets = db.prepare('SELECT question_id, guess, correct FROM visual_bets').all()
      check(`${tag} 押注落库一行、当场揭晓（没猜中，答案是回到零）`, bets.length === 1 && after.verdict.includes('✗') && after.answer === 'zero' && after.pressed === 'top', JSON.stringify({ bets, after }))
      check(`${tag} 揭晓后主画面在那一刻（第 6 步）`, after.step === 6 && /第 6 步/.test(after.read ?? ''), JSON.stringify(after))
      const together = await frame.evaluate(() => {
        const full = (el: Element | null) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.height > 0 && r.top >= -2 && r.bottom <= innerHeight + 2 && r.left >= -2 && r.right <= innerWidth + 2 }
        const tiny = document.documentElement.querySelector('.lm-shell')?.getAttribute('data-size') === 'tiny'
        return { stage: full(document.querySelector('.lm-stage')), result: full(tiny ? document.querySelector('.lm-stage-note') : document.querySelector('.lm-predict-result')) }
      })
      check(`${tag} 揭晓那一屏主画面与结果同屏`, together.stage && together.result, JSON.stringify(together))
      await page.screenshot({ path: shot('revealed') })

      await page.reload()
      await page.locator('.studio-topics .topic', { hasText: TOPIC }).click()
      await tab(page, S.views.visual)
      frame = await drawn(page)
      const kept = await frameState(frame)
      check(`${tag} 刷新后结论与那一刻都在`, kept.revealed && kept.pressed === 'top' && kept.answer === 'zero' && kept.step === 6, JSON.stringify(kept))

      await sayInSprite(page, 'BREAK-IT')
      await page.waitForSelector('.visual-failed', { timeout: 30000 })
      const failedLine = await page.evaluate(() => ({ lines: document.querySelectorAll('.visual-failed').length, text: document.querySelector('.visual-failed span')?.textContent, button: document.querySelector('.visual-failed button')?.textContent, rollback: [...document.querySelectorAll('.visual-bar button')].map(b => b.textContent) }))
      check(`${tag} 坏的一版：一行失败提示和「${S.visual.fix}」，顶栏出现「${S.visual.rollback}」`, failedLine.lines === 1 && failedLine.text === S.visual.failed && failedLine.button === S.visual.fix && failedLine.rollback.includes(S.visual.rollback), JSON.stringify(failedLine))
      await page.screenshot({ path: shot('failed') })
      const brokenVersion = (db.prepare('SELECT version FROM visuals ORDER BY updated_at DESC').get() as { version: number }).version
      await waitFor('the failure look', () => { const row = lookRow(); return !!row && row.version === brokenVersion && JSON.parse(row.report).failed === true }, 25000).catch(async error => { console.log(await timeline(db, page)); throw error })
      const failure = JSON.parse(lookRow()!.report)
      // The place of `new Error('broken-on-purpose')` in the page as written; the guard's padding makes the frame report exactly that
      const brokenBefore = BROKEN_PAGE.slice(0, BROKEN_PAGE.indexOf("new Error('broken-on-purpose')")), BROKEN_AT = { line: brokenBefore.split('\n').length, column: brokenBefore.length - brokenBefore.lastIndexOf('\n') }
      const framed = (text: string) => useWebkit || (text.includes(`位置：第 ${BROKEN_AT.line} 行第 ${BROKEN_AT.column} 列`) && new RegExp(`^> +${BROKEN_AT.line} \\| if \\(ring\\) throw new Error\\('broken-on-purpose'\\)$`, 'm').test(text))
      check(`${tag} 坏的一版也交 look：report.failed，errors 带诊断原文${useWebkit ? '' : '、模型写的页面的行列、出错行标 > 的代码'}，visual_look 能告诉模型页面坏了`, failure.failed === true && failure.errors.length === 1 && (useWebkit || /broken-on-purpose/.test(failure.errors[0])) && framed(String(failure.errors[0])), JSON.stringify(failure.errors).slice(0, 700))
      const before = userTexts.length
      await page.locator('.visual-failed button').click()
      await waitFor('the fix request', () => userTexts.slice(before).some(text => text.includes('可视化页面运行出错：') && (useWebkit || text.includes('broken-on-purpose'))))
      // userTexts keeps the JSON of each user message; the request's text is its content
      const fix = userTexts.slice(before).map(text => { try { return String(JSON.parse(text).content ?? '') } catch { return text } }).find(text => text.includes('可视化页面运行出错：')) ?? ''
      check(`${tag} 「${S.visual.fix}」把出错原文${useWebkit ? '送进对话（WebKit 把沙箱页面的异常压成 Script error.，只核对请求本身）' : '、位置与代码送进对话，与失败 look 同一形状'} `, useWebkit || framed(fix), fix.slice(0, 600))
      const fold = page.locator(`.sprite-floating button[aria-label="${S.sprite.collapse}"]`)
      if (await fold.count()) await fold.click()
      await page.locator('.visual-bar button', { hasText: S.visual.rollback }).click()
      await page.waitForFunction(() => !document.querySelector('.visual-failed'))
      frame = await drawn(page)
      const back = await frameState(frame)
      check(`${tag} 回到上一版：能跑的那版回来了，押注还在`, back.revealed && back.pressed === 'top' && back.step === 6, JSON.stringify(back))
      // A page whose first error is followed by a cascade (one throw per animation frame): the failure line keeps the first, the look's log is capped
      await sayInSprite(page, 'CASCADE-IT')
      await page.waitForSelector('.visual-failed', { timeout: 30000 })
      const cascadeTitle = () => page.evaluate(() => document.querySelector('.visual-failed')?.getAttribute('title') ?? null)
      const firstTitle = await cascadeTitle()
      await page.waitForTimeout(2500)
      const keptTitle = await cascadeTitle()
      check(`${tag} 级联出错：失败行始终是第一条错 rootBoom，之后每帧的 frameBoom 不改写`, !!firstTitle?.startsWith('Uncaught Error: rootBoom') && keptTitle === firstTitle && !keptTitle?.startsWith('Uncaught Error: frameBoom'), String(keptTitle).slice(0, 200))
      const cascadeVersion = (db.prepare('SELECT version FROM visuals ORDER BY updated_at DESC').get() as { version: number }).version
      await waitFor('the cascade look', () => { const row = lookRow(); return !!row && row.version === cascadeVersion && JSON.parse(row.report).failed === true }, 25000)
      const cascade = JSON.parse(lookRow()!.report)
      check(`${tag} 级联出错：失败 look 的 diagnostics 至多 30 条、首条是 rootBoom，errors 只有首错`, cascade.errors.length === 1 && String(cascade.errors[0]).includes('rootBoom') && cascade.diagnostics.length <= 30 && String(cascade.diagnostics[0]).includes('rootBoom'), JSON.stringify({ errors: cascade.errors, n: cascade.diagnostics.length, first: cascade.diagnostics[0] }).slice(0, 500))
      await page.locator('.visual-bar button', { hasText: S.visual.rollback }).click()
      await page.waitForFunction(() => !document.querySelector('.visual-failed'))
      frame = await drawn(page)
    } else {
      await tab(page, S.views.reading)
      const openButton = page.locator('.material-visual')
      check(`${tag} 材料行是「${S.visual.open}」`, (await openButton.textContent()) === S.visual.open)
      await openButton.click()
      frame = await drawn(page)
      const view = await page.evaluate(() => document.querySelector('.studio-views:not(.studio-views-ghost) [role=tab][aria-selected=true]')?.getAttribute('aria-label'))
      check(`${tag} 「${S.visual.open}」打开可视化视图`, view === S.views.visual, String(view))
    }

    await page.waitForTimeout(700)
    const layout = await page.evaluate(() => {
      const iframe = document.querySelector('.visual-frame')!.getBoundingClientRect(), bar = document.querySelector('.visual-bar')!.getBoundingClientRect()
      const tools = document.querySelector('.visual-bar-tools')!.getBoundingClientRect()
      return { width: Math.round(iframe.width), height: Math.round(iframe.height), bar: Math.round(bar.height), toolsLine: tools.height <= 34, overflow: document.documentElement.scrollWidth > innerWidth }
    })
    const inner = await frame.evaluate(() => ({ theme: document.documentElement.dataset.theme, size: document.querySelector('.lm-shell')?.getAttribute('data-size'), overflow: document.documentElement.scrollWidth > innerWidth + 1,
      stage: Math.round(document.querySelector('.lm-stage')!.getBoundingClientRect().width),
      title: (() => { const t = document.querySelector('.lm-title')!.getBoundingClientRect(), at = document.elementFromPoint(t.left + 8, t.top + t.height / 2); return !!at && document.querySelector('.lm-title')!.contains(at) })() }))
    check(`${tag} 中栏里的页面：宽 ${layout.width}px（${inner.size} 档），顶栏一行，无横向溢出，标题露着${both ? '；两栏都开时中栏在 700–950' : ''}`, (!both || (layout.width >= 700 && layout.width <= 950)) && layout.width >= 550 && layout.toolsLine && layout.bar <= 44 && !layout.overflow && !inner.overflow && inner.title, JSON.stringify({ layout, inner }))
    check(`${tag} 页面跟着应用的${dark ? '暗' : '亮'}色`, inner.theme === (dark ? 'dark' : 'light'), String(inner.theme))
    await page.screenshot({ path: shot('view') })
    results.push(`INFO ${tag} iframe ${layout.width}×${layout.height}, tier ${inner.size}, stage ${inner.stage}px`)

    if (pass === 0) {
      await frame.locator('.lm-pinned').first().click()
      await page.waitForSelector('.studio-center.studio-split', { timeout: 10000 })
      check(`${tag} 点「原文」在主画面旁打开原件`, await page.evaluate(() => !!document.querySelector('.studio-center.studio-split .visual-view')))
      await page.screenshot({ path: shot('source') })
    }
    if (pass === matrix.length - 1) {
      let size = { width: 1440, height: 900 }
      for (let i = 0; i < 4; i++) {
        const now = await page.evaluate(() => { const r = document.querySelector('.visual-frame')!.getBoundingClientRect(); return { w: r.width, h: r.height } })
        if (Math.abs(now.w - 550) < 2 && Math.abs(now.h - 380) < 2) break
        size = { width: Math.round(size.width + 550 - now.w), height: Math.round(size.height + 380 - now.h) }
        await page.setViewportSize(size)
        await page.waitForTimeout(500)
      }
      await page.waitForTimeout(600)
      const tiny = await frame.evaluate(() => {
        const box = (el: Element | null) => el?.getBoundingClientRect()
        const title = box(document.querySelector('.lm-title'))!, note = document.querySelector('.lm-stage-note') as HTMLElement | null, n = note && !note.hidden ? box(note)! : null
        const crosses = !!n && n.left < title.right && n.right > title.left && n.top < title.bottom && n.bottom > title.top
        const wrapped = [...document.querySelectorAll('.lm-btn, .lm-seg button, .lm-choice button, .lm-param-label')].filter(el => el.getBoundingClientRect().height > 34).map(el => el.textContent)
        return { size: document.querySelector('.lm-shell')?.getAttribute('data-size'), w: innerWidth, h: innerHeight, note: !!n, crosses, wrapped, overflow: document.documentElement.scrollWidth > innerWidth + 1 }
      })
      check(`${tag} 550×380 档（tiny）：结果条不压标题，按钮不折行，无横向溢出`, tiny.size === 'tiny' && tiny.note && !tiny.crosses && tiny.wrapped.length === 0 && !tiny.overflow, JSON.stringify(tiny))
      await page.screenshot({ path: shot('tiny') })
    }
    const deliberate = errors.filter(message => !message.includes('broken-on-purpose') && !message.includes('rootBoom') && !message.includes('frameBoom') && !(useWebkit && pass === 0 && message === 'Script error.'))
    check(`${tag} 无脚本错误（除坏版本自己抛的那一个）`, !deliberate.length, deliberate.join('; ').slice(0, 200))
    await context.close()
  }
} catch (error) {
  failure = error instanceof Error ? `${error.message}\n${error.stack}` : String(error)
  // Diagnostics must never hide the error itself (2026-12-01: a throw here skipped failed++ and the run printed ALL PASS with EXIT=0)
  failure += `\n${await timeline(db, currentPage).catch(problem => `timeline unavailable: ${String(problem)}`)}`
  failure += `\nlast tool result: ${toolTexts.at(-1)?.slice(0, 400)}`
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
