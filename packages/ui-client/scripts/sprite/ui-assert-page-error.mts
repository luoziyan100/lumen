/**
 * [INPUT]: a self-contained isolated fixture service (real Controller + controllable model: answers the fix request in words) and the vite dev page on PORT (default 5249, refused when taken);
 *          data root LUMEN_ASSERT_ROOT (default /tmp/lumen-perr-assert, /tmp/lumen-* only, wiped at start); a seeded reading with three widgets written through the reading store:
 *          one that throws while loading on a known line, one that throws only when clicked (first click: after five seconds; later clicks: at once, three different errors), and a sound one
 * [OUTPUT]: browser evidence for the page error feedback (2026-11-30; Chromium): the loading widget's failure line carries the error, 「位置：第 N 行第 M 列」 with the line and column of the
 *           page as written, and the code there (the line marked `>`, two lines around it, a caret under the column); the clicked one shows no failure line before the click and none within
 *           the old three-second window; after the click its first error is reported once with its place and code, whenever it comes, and two more errors of the same start never replace it
 *           (the frame's own log saw all three); the sound widget never gets a failure line; 「请 AI 修正」 sends one fix request whose text is the same place and code; the deliberate errors are
 *           the only script errors tolerated. The failure titles and the fix request land in page-error.json under the evidence dir, never in the repo
 * [POS]: the browser half of task 2026-11-30-lumen-page-error-feedback (B 坐标对齐, C 带上代码, D 交互后的错误也报); the unit half is tests/code-frame.test.ts, the visual half ui-assert-visuals.mts,
 *        the packaged copy assert-widget.mts. Run: node --experimental-strip-types ui-assert-page-error.mts <evidence-dir>
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { chromium } from '/tmp/lumen-s0-pw/node_modules/playwright-core/index.mjs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { assertPortFree, assertRoot } from './assert-env.ts'
import { createHttpService } from '../../../mastra-service/src/server.ts'
import { acquireServiceLock } from '../../../mastra-service/src/deployment/lock.ts'
import { publishDiscovery, removeDiscovery } from '../../../mastra-service/src/deployment/discovery.ts'
import { fixtureProvider, textReply } from '../../../mastra-service/tests/provider-fixture.ts'
import { pagedPdf } from '../../../mastra-service/tests/studio/library-fixtures.ts'
import { ensureTopic } from '../../../mastra-service/tests/topic-fixture.ts'
import { messageRole, messageText } from '../../src/mastra/data/feed.ts'

const out = process.argv[2]
if (!out) throw new Error('evidence dir required')
const exe = process.env.HOME + '/Library/Caches/ms-playwright/chromium-1228/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'
const port = process.env.PORT ?? '5249'
const root = assertRoot('/tmp/lumen-perr-assert')
assertPortFree(port)
const TOPIC = '出错反馈读书', TOPIC_ID = 'perr', FIX_MARK = '解读里的小实验运行出错：'
const results: string[] = []
let failed = 0, failure = ''
const check = (name: string, ok: boolean, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); if (!ok) failed++ }

// Line and column of the first character of a needle in a page, the way V8 numbers a script padded to its own start
const placeOf = (html: string, needle: string) => { const before = html.slice(0, html.indexOf(needle)); return { line: before.split('\n').length, column: before.length - before.lastIndexOf('\n') } }
const LOAD_TITLE = '一打开就出错', LATE_TITLE = '点一下，五秒后才出错', OK_TITLE = '正常的小实验'
const LOAD_HTML = '<div id="x">坏</div>\n<p>第二行</p>\n<script>\n  document.getElementById("x").textContent = "先改一下"\n  throw new Error(\'loadBoom\')\n</script>'
const LATE_HTML = `<button id="go" style="padding:6px 12px;font:14px system-ui">点我</button>
<span id="n"></span>
<script>
  var n = 0
  document.getElementById('go').addEventListener('click', function () {
    n = n + 1
    document.getElementById('n').textContent = String(n)
    if (n === 1) setTimeout(function () { throw new Error('lateOne') }, 5000)
    if (n > 1) throw new Error('clickBoom' + n)
  })
</script>`
const OK_HTML = '<div id="ok">好</div>\n<script>\ndocument.getElementById("ok").textContent = "好了"\n</script>'
const LOAD_AT = placeOf(LOAD_HTML, "new Error('loadBoom')"), LATE_AT = placeOf(LATE_HTML, "new Error('lateOne')")
const widget = (title: string, html: string) => ({ kind: 'widget', title, html, source: { kind: 'inference' } })
const needles = ['loadBoom', 'lateOne', 'clickBoom2', 'clickBoom3']

const model = fixtureProvider(async request => {
  const index = request.messages.map(message => message.role).lastIndexOf('user')
  return textReply(JSON.stringify(request.messages[index]).includes(FIX_MARK) ? '我来修这一行。' : '好的。')
})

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
const pdf = await studio.library.add({ name: 'errors.pdf', bytes: pagedPdf([['A widget that throws is the model\'s own code failing', 'The line it wrote is the line it must fix']]), addedBy: 'you' })
studio.topics.reference(TOPIC_ID, pdf.item.id)
studio.readings.write(TOPIC_ID, pdf.item.id, { title: '出错与修正', paragraphs: [
  { text: '三种小实验：打开就错、点了才错、正常。', source: { kind: 'paper', page: 1, quote: 'A widget that throws is the model\'s own code failing' } },
  widget(LOAD_TITLE, LOAD_HTML), widget(LATE_TITLE, LATE_HTML), widget(OK_TITLE, OK_HTML),
] }, { threadId: null, runId: null })
const userTexts = async () => {
  const texts: string[] = []
  const sessions = (await (await fetch(`http://127.0.0.1:${(network.address() as { port: number }).port}/lumen/topics/${TOPIC_ID}/sessions`, { headers: { Authorization: `Bearer ${lock.identity}` } })).json()).items
  for (const s of sessions) {
    const id = encodeURIComponent(`${TOPIC_ID}:${s.taskId}`)
    const messages = (await (await fetch(`http://127.0.0.1:${(network.address() as { port: number }).port}/api/agent-controller/lumen/sessions/${id}/threads/${id}/messages`, { headers: { Authorization: `Bearer ${lock.identity}` } })).json()).messages ?? []
    for (const message of messages) if (messageRole(message) === 'user') texts.push(messageText(message))
  }
  return texts
}

const vite = spawn('npm', ['run', 'dev', '--', '--port', port, '--strictPort'], { cwd: new URL('../..', import.meta.url).pathname, stdio: 'ignore', detached: true, env: { ...process.env, LUMEN_MASTRA_HOME: root, BROWSER: 'none' } })
process.on('exit', () => { try { process.kill(-vite.pid!, 'SIGTERM') } catch {} })
for (let i = 0; ; i++) {
  try { if ((await fetch(`http://localhost:${port}/`)).ok) break } catch {}
  if (i > 120) throw new Error('vite dev page never came up')
  await new Promise(resolve => setTimeout(resolve, 500))
}
const browser = await chromium.launch({ executablePath: exe, args: ['--disable-features=IsolateSandboxedIframes'] })
const evidence: Record<string, unknown> = { loadAt: LOAD_AT, lateAt: LATE_AT }
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(() => { if (window === window.top) localStorage.setItem('lumen:locale.v1', JSON.stringify({ version: 1, locale: 'zh' })) })
  await page.goto(`http://localhost:${port}/`)
  await page.locator('.studio-topics .topic', { hasText: TOPIC }).click()
  const block = (title: string) => page.locator('.reading-block-widget').filter({ has: page.locator('.reading-widget-name', { hasText: title }) })
  await page.waitForSelector('.reading-block-widget')
  for (let i = 0; i < 60 && (await page.locator('.reading-block-widget').count()) < 3; i++) await page.waitForTimeout(250)
  check('三个小部件都在解读里', (await page.locator('.reading-block-widget').count()) === 3)

  // The loading widget: reported on its own, with the place and the code
  const failedOn = (title: string) => block(title).locator('.reading-widget-failed')
  await failedOn(LOAD_TITLE).waitFor({ state: 'visible', timeout: 15000 })
  const loadTitle = (await failedOn(LOAD_TITLE).getAttribute('title'))!
  evidence.loadTitle = loadTitle
  // The gutter widens with the page's line count (codeFrame pads numbers to its width), so lines are matched by pattern
  const numbered = (n: number) => new RegExp(`^>? +${n} \\| `)
  const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const shape = (title: string, at: { line: number; column: number }, needle: string) => {
    const lines = title.split('\n')
    const marked = lines.findIndex(line => line.startsWith('>'))
    const caret = marked >= 0 && lines[marked + 1] !== undefined && /^ +\| +\^$|^ +\| \t+ *\^$/.test(lines[marked + 1]!)
    const next = lines[marked + (caret ? 2 : 1)]
    return {
      message: lines[0]!.includes(needle),
      place: lines[1] === `位置：第 ${at.line} 行第 ${at.column} 列`,
      markedIsNeedle: marked >= 0 && numbered(at.line).test(lines[marked]!) && lines[marked]!.includes(needle),
      around: marked >= 2 && numbered(at.line - 1).test(lines[marked - 1]!) && next !== undefined && numbered(at.line + 1).test(next),
      caret,
    }
  }
  const markedLineIs = (title: string, line: number, text: string) => new RegExp(`^> +${line} \\| ${escapeRe(text)}$`, 'm').test(title)
  const load = shape(loadTitle, LOAD_AT, 'loadBoom')
  check('打开就出错的小部件：失败行带错误原文、位置是模型写的页面的行列、出错行标 > 且前后各两行', load.message && load.place && load.markedIsNeedle && load.around, JSON.stringify(load))
  check('出错行标 > 的那一行就是源码那一行', markedLineIs(loadTitle, LOAD_AT.line, "  throw new Error('loadBoom')"), loadTitle.split('\n').join(' ⏎ '))
  check('只有出错的小部件有失败行，点了才错的与正常的都没有', (await page.locator('.reading-widget-failed').count()) === 1 && (await failedOn(LATE_TITLE).count()) === 0 && (await failedOn(OK_TITLE).count()) === 0)
  check('正常的小实验跑完了', await block(OK_TITLE).locator('iframe').elementHandle().then(h => h?.contentFrame()).then(f => f?.evaluate(() => document.getElementById('ok')?.textContent)).catch(() => null) === '好了')

  // The clicked widget: nothing before the click, nothing inside the old three-second window, then the first error once, whenever it comes
  await page.waitForTimeout(4000)
  check('四秒后点了才错的小部件仍没有失败行', (await failedOn(LATE_TITLE).count()) === 0)
  const late = block(LATE_TITLE).locator('iframe').elementHandle().then(h => h!.contentFrame())
  await (await late)!.locator('#go').click()
  await page.waitForTimeout(2000)
  check('点了之后两秒（错还没发生）没有失败行', (await failedOn(LATE_TITLE).count()) === 0)
  await failedOn(LATE_TITLE).waitFor({ state: 'visible', timeout: 10000 })
  const lateTitle = (await failedOn(LATE_TITLE).getAttribute('title'))!
  evidence.lateTitle = lateTitle
  const lateShape = shape(lateTitle, LATE_AT, 'lateOne')
  check('五秒后出的错也报了，位置与代码同一形状', lateShape.message && lateShape.place && lateShape.markedIsNeedle && lateShape.around, JSON.stringify(lateShape))
  check('出错行就是模型写的那一行', markedLineIs(lateTitle, LATE_AT.line, "    if (n === 1) setTimeout(function () { throw new Error('lateOne') }, 5000)"), lateTitle.split('\n').join(' ⏎ '))
  await (await late)!.locator('#go').click()
  await (await late)!.locator('#go').click()
  await page.waitForTimeout(1500)
  const afterTitle = (await failedOn(LATE_TITLE).getAttribute('title'))!
  evidence.afterTitle = afterTitle
  const log = (await block(LATE_TITLE).locator('.widget-frame').getAttribute('data-widget-diag')) ?? ''
  evidence.lateLog = log
  check('再点两次出的两个错不改写失败行（每次启动只报第一个，标题一字未变）', afterTitle === lateTitle, afterTitle.split('\n')[0])
  check('接收页自己的日志看到了全部三个错', needles.slice(1).every(needle => log.includes(needle)), log.slice(0, 300))
  check('仍只有两个出错的小部件有失败行', (await page.locator('.reading-widget-failed').count()) === 2 && (await failedOn(OK_TITLE).count()) === 0)

  // The fix request carries the same place and code
  await failedOn(LATE_TITLE).getByRole('button', { name: '请 AI 修正' }).click()
  let fix = ''
  for (let i = 0; i < 100 && !fix; i++) { await page.waitForTimeout(200); fix = (await userTexts()).find(text => text.includes(FIX_MARK) && text.includes('lateOne')) ?? '' }
  evidence.fixRequest = fix
  const fixLines = fix.split('\n')
  check('「请 AI 修正」发出一条带位置与代码的修正请求', !!fix && fix.includes(`位置：第 ${LATE_AT.line} 行第 ${LATE_AT.column} 列`) && fixLines.some(line => numbered(LATE_AT.line).test(line) && line.includes('lateOne')), fix.slice(0, 200))
  check('修正请求只发了一条', (await userTexts()).filter(text => text.includes(FIX_MARK)).length === 1)
  const stray = errors.filter(message => !needles.some(needle => message.includes(needle)) && message !== 'Script error.')
  check('脚本错误只有故意的那几个', !stray.length, stray.join('; ').slice(0, 300))
  await page.screenshot({ path: `${out}/page-error.png`, fullPage: false })
  await context.close()
} catch (error) {
  failure = error instanceof Error ? `${error.message}\n${error.stack}` : String(error)
  failed++
} finally {
  results.forEach(line => console.log(line))
  if (failure) console.log(`ERROR\n${failure}`)
  console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILURES`)
  await writeFile(`${out}/page-error.json`, JSON.stringify(evidence, null, 2))
  await browser.close()
  network.close()
  await service.close()
  await removeDiscovery(lock)
  lock.release()
  try { process.kill(-vite.pid!, 'SIGTERM') } catch {}
  await rm(root, { recursive: true, force: true })
  process.exit(failed === 0 ? 0 : 1)
}
