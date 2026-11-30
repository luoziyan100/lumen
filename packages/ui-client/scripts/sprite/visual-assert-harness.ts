/**
 * [INPUT]: the service's createHttpService, lock and discovery; the test fixtures' controllable model, paged PDF and topic; the vite dev page; playwright-core from /tmp/lumen-s0-pw;
 *          assert-env's root and port guards; zh's studio catalog
 * [OUTPUT]: startVisualHarness({ root, port, webkit, pages, pdf? }) → a running fixture service + vite + browser (pdf replaces the seeded circle PDF, so a real model's pins check against its own paper) and the helpers a Visuals assert needs: write(page, name) (the model, cued by
 *           「PAGE:<name>」, runs the page's data script with run_code and hands the page to visual_write), rendered(page, version), frameOf, waitFor, sayInSprite, closeSprite, tabLabel,
 *           messages (the host's received postMessages), shownVersion, lookRow, openStudio(viewport, { dark, init }) (a fresh context on the topic; init runs in every frame before any script), writeBehind(name) (the same write from a server-side session the open page does not watch, so its shown version goes stale), check / results, and finish() that prints, stops everything and wipes the root;
 *           FixtureVisual (a page with its data script, files and sealed answers)
 * [POS]: the shared bench of the frozen-fixture asserts (ui-assert-visual-guard.mts, ui-assert-visual-narrow.mts). It swaps the model network only and touches no product protocol;
 *        ui-assert-visuals.mts keeps its own model because its flow starts from the Materials row's 「做可视化」, not from a cue
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { chromium, webkit } from '/tmp/lumen-s0-pw/node_modules/playwright-core/index.mjs'
import { mkdir, rm } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { assertPortFree, assertRoot } from './assert-env.ts'
import { RING_QUOTE } from './visual-fixture-page.ts'
import { createHttpService } from '../../../mastra-service/src/server.ts'
import { acquireServiceLock } from '../../../mastra-service/src/deployment/lock.ts'
import { publishDiscovery, removeDiscovery } from '../../../mastra-service/src/deployment/discovery.ts'
import { fixtureProvider, textReply, toolReply } from '../../../mastra-service/tests/provider-fixture.ts'
import { pagedPdf } from '../../../mastra-service/tests/studio/library-fixtures.ts'
import { ensureTopic } from '../../../mastra-service/tests/topic-fixture.ts'

export interface FixtureVisual { title: string; html: string; data: string; files: string[]; sealed: string[]; answers: Record<string, unknown> }

type Message = { type: string; source?: string; message?: string; t: number }
const EXE = process.env.HOME + '/Library/Caches/ms-playwright/chromium-1228/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'
export const TOPIC = '护栏读书', TOPIC_ID = 'guard'

export async function startVisualHarness({ root: wanted, port, webkit: useWebkit, pages, pdf }: { root: string; port: string; webkit: boolean; pages: Record<string, FixtureVisual>; pdf?: { name: string; bytes: Uint8Array } }) {
  const S = (await import('../../src/i18n/locales/zh.ts')).zh.studio
  const root = assertRoot(wanted)
  assertPortFree(port)
  const results: string[] = []
  let failed = 0
  const check = (name: string, ok: boolean, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); if (!ok) failed++ }

  const seeded = { pdf: '' }
  let calls = 0
  const call = (name: string, args: unknown) => toolReply(name, args, `call-${++calls}`)
  const model = fixtureProvider(async request => {
    const index = request.messages.map(message => message.role).lastIndexOf('user')
    const text = JSON.stringify(request.messages[index])
    const tools = request.messages.slice(index).filter(message => message.role === 'tool')
    const name = /PAGE:(\w+)/.exec(text)?.[1]
    const spec = name ? pages[name] : undefined
    if (!name || !spec) return textReply('好的。')
    if (tools.length === 0) return call('run_code', { language: 'node', code: spec.data })
    if (tools.length === 1) {
      const run = JSON.parse(String(tools[0]!.content)).runPath
      return call('visual_write', { itemId: seeded.pdf, title: spec.title, html: spec.html, files: spec.files.map(path => ({ path, run })), sealedFiles: spec.sealed.map(path => ({ path, run })), answers: spec.answers })
    }
    if (tools.length === 2 && !String(tools[1]!.content).includes('"version"')) throw new Error(`visual_write refused ${name}: ${String(tools[1]!.content).slice(0, 300)}`)
    return textReply('写好了。')
  })

  await rm(root, { recursive: true, force: true })
  await mkdir(root, { recursive: true, mode: 0o700 })
  const lock = acquireServiceLock(root)
  const service = await createHttpService({ dataRoot: root, token: lock.identity, model: { baseURL: 'https://fixture.invalid/v1', apiKey: 'fixture', model: 'test', fetch: model.fetch },
    allowedOrigins: [`http://localhost:${port}`] })
  const { serve } = await import('@hono/node-server')
  const network = serve({ hostname: '127.0.0.1', port: 0, fetch: request => service.app.fetch(request) })
  if (!network.listening) await new Promise(resolve => network.once('listening', resolve))
  await publishDiscovery(lock, `http://127.0.0.1:${(network.address() as { port: number }).port}`)
  const studio = service.application.studio
  ensureTopic({ studio }, TOPIC_ID, TOPIC)
  seeded.pdf = (await studio.library.add(pdf ? { ...pdf, addedBy: 'you' } : { name: 'circle.pdf', bytes: pagedPdf([[RING_QUOTE, 'The height of the point is the sine of the angle']]), addedBy: 'you' })).item.id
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
  const browser = useWebkit ? await webkit.launch() : await chromium.launch({ executablePath: EXE })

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
    const w = window as unknown as { __lm?: Message[] }
    if (w.__lm) return
    w.__lm = []
    addEventListener('message', event => { const data = event.data ?? {}; if (typeof data.type === 'string') w.__lm!.push({ type: data.type, source: data.source, message: data.message, t: performance.now() }) })
  }
  const messages = (page): Promise<Message[]> => page.evaluate(() => (window as unknown as { __lm: Message[] }).__lm)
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
  async function openStudio(viewport: { width: number; height: number }, { dark = false, init }: { dark?: boolean; init?: () => void } = {}) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 2 })
    const page = await context.newPage()
    page.on('pageerror', () => {})
    if (init) await page.addInitScript(init)
    await page.addInitScript(() => { if (window === window.top) localStorage.setItem('lumen:locale.v1', JSON.stringify({ version: 1, locale: 'zh' })) })
    if (dark) await page.addInitScript(() => { if (window === window.top) localStorage.setItem('lumen:appearance.v2', JSON.stringify({ version: 1, mode: 'dark', skinId: 'yan-clear', overlay: 0, blurPx: 0, latinFont: 'source-serif', cjkFont: 'wenkai', justify: false })) })
    await page.addInitScript(listen)
    await page.goto(`http://localhost:${port}/`)
    await page.locator('.studio-topics .topic', { hasText: TOPIC }).click()
    return { context, page }
  }
  async function finish(error?: unknown) {
    if (error) { failed++; results.push(`ERROR\n${error instanceof Error ? `${error.message}\n${error.stack}` : String(error)}`) }
    results.forEach(line => console.log(line))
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
  async function writeBehind(name: string): Promise<number> {
    const taskId = `behind${++calls}`
    await service.catalog.createSession(TOPIC_ID, taskId)
    await (await service.application.session(TOPIC_ID, taskId)).sendMessage({ content: `PAGE:${name}` })
    return shownVersion()
  }
  return { S, studio, db, seeded, check, writeBehind, shownVersion, lookRow, tabLabel, frameOf, waitFor, sayInSprite, closeSprite, messages, rendered, write, openStudio, finish }
}
