/**
 * [INPUT]: a self-contained isolated fixture service (real Controller + a controllable model that only says 好) and the vite dev page on PORT (default 5199);
 *          the root comes from LUMEN_ASSERT_ROOT (default /tmp/lumen-resize-data) through assert-env.ts
 * [OUTPUT]: browser evidence for the chat's width (2026-12-06; Chromium; 1440×900 and 1100×760, each light and dark, zh): docked — the splitter left of the column widens it by the drag, the centre stops at 420,
 *           the column at 320, the column transition is off during the drag, the width survives a reload, double-click returns the layout default, ← / → step 16px with aria-valuenow, folding and opening the side panes
 *           keeps the centre ≥ 420 with no horizontal scroll; floating — the far vertical edge widens the window with the grown-from corner fixed (anchor at bottom right and at top left), the far horizontal edge
 *           and the corner change the height, 320×360 is the floor, the viewport less 8px the ceiling, the size survives a reload, a fold and reopen and a title-bar drag, the keyboard steps 16px, double-click
 *           returns 420×560; every handle passes elementFromPoint; page errors fail the pass
 * [POS]: run as `node --experimental-strip-types ui-assert-sprite-resize.mts <evidence-dir>` from packages/ui-client; screenshots and resize.json land in the evidence directory, never in the repo
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { chromium } from '/tmp/lumen-s0-pw/node_modules/playwright-core/index.mjs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { assertPortFree, assertRoot } from './assert-env.ts'
import { createHttpService } from '../../../mastra-service/src/server.ts'
import { acquireServiceLock } from '../../../mastra-service/src/deployment/lock.ts'
import { publishDiscovery, removeDiscovery } from '../../../mastra-service/src/deployment/discovery.ts'
import { fixtureProvider, textReply } from '../../../mastra-service/tests/provider-fixture.ts'
import { ensureTopic } from '../../../mastra-service/tests/topic-fixture.ts'

const out = process.argv[2]
if (!out) throw new Error('evidence dir required')
const M = (await import('../../src/i18n/locales/zh.ts')).zh
const exe = process.env.HOME + '/Library/Caches/ms-playwright/chromium-1228/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'
const port = process.env.PORT ?? '5199'
const root = assertRoot('/tmp/lumen-resize-data')
assertPortFree(port)
const passes = [[1440, 900, 'light'], [1440, 900, 'dark'], [1100, 760, 'light'], [1100, 760, 'dark']]
const SPRITE_KEY = 'lumen.studio.sprite'
const results = [], record = {}
let failed = 0, failure = ''
const check = (name, ok, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); if (!ok) failed++ }
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const near = (a, b, tolerance = 1) => Math.abs(a - b) <= tolerance

const model = fixtureProvider(() => textReply('好'))
await rm(root, { recursive: true, force: true })
await mkdir(root, { recursive: true, mode: 0o700 })
await mkdir(out, { recursive: true })
const lock = acquireServiceLock(root)
const service = await createHttpService({ dataRoot: root, token: lock.identity,
  model: { baseURL: 'https://fixture.invalid/v1', apiKey: 'fixture', model: 'test', fetch: model.fetch },
  allowedOrigins: [`http://localhost:${port}`] })
const { serve } = await import('@hono/node-server')
const network = serve({ hostname: '127.0.0.1', port: 0, fetch: request => service.app.fetch(request) })
if (!network.listening) await new Promise(resolve => network.once('listening', resolve))
await publishDiscovery(lock, `http://127.0.0.1:${network.address().port}`)

const vite = spawn('npm', ['run', 'dev', '--', '--port', port, '--strictPort'], {
  cwd: new URL('../..', import.meta.url).pathname, stdio: 'ignore', detached: true,
  env: { ...process.env, LUMEN_MASTRA_HOME: root, BROWSER: 'none' },
})
process.on('exit', () => { try { process.kill(-vite.pid, 'SIGTERM') } catch {} })
for (let i = 0; ; i++) {
  try { if ((await fetch(`http://localhost:${port}/`)).ok) break } catch {}
  if (i > 120) throw new Error('vite dev page never came up')
  await sleep(500)
}

const browser = await chromium.launch({ executablePath: exe })
try {
  for (const [w, h, mode] of passes) {
    const tag = `${w}-${mode}`, topic = `rs${w}${mode}`, title = `对话宽度 ${tag}`
    ensureTopic({ studio: service.application.studio }, topic, title)
    const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(String(error)))
    await page.addInitScript(dark => {
      localStorage.setItem('lumen:locale.v1', JSON.stringify({ version: 1, locale: 'zh' }))
      localStorage.setItem('lumen:appearance.v2', JSON.stringify({ version: 1, mode: dark ? 'dark' : 'light', skinId: 'yan-clear', overlay: 0, blurPx: 0, latinFont: 'source-serif', cjkFont: 'wenkai', justify: false }))
    }, mode === 'dark')
    const shot = name => page.screenshot({ path: `${out}/${tag}-${name}.png` })
    const box = selector => page.$eval(selector, node => { const r = node.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom } })
    const hits = selector => page.$eval(selector, node => {
      const r = node.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      return r.width > 0 && r.height > 0 && !!hit && (hit === node || node.contains(hit))
    })
    const drag = async (selector, dx, dy, during = null) => {
      const b = await box(selector), x = b.x + b.w / 2, y = b.y + b.h / 2
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 6 })
      await page.mouse.move(x + dx, y + dy, { steps: 6 })
      const seen = during ? await during() : null
      await page.mouse.up()
      await sleep(400)
      return seen
    }
    const open = async () => {
      await page.goto(`http://localhost:${port}/`)
      await page.waitForSelector('.studio-topics .topic')
      await page.locator('.studio-topics .topic', { hasText: title }).click()
      await sleep(600)
      if (!(await page.$('.sprite[data-phase="open"]'))) { await page.locator('.sprite-orb').focus(); await page.keyboard.press('Enter') }
      await page.waitForSelector('.sprite[data-phase="open"]')
      await sleep(500)
    }
    const seed = shape => page.evaluate(([key, value]) => localStorage.setItem(key, JSON.stringify(value)), [SPRITE_KEY, shape])
    const win = '.sprite-floating'
    const edge = kind => `${win} .sprite-edge[data-edge="${kind}"]`

    // ---- floating, anchor bottom right (the default): the far edges are left and top ----
    await page.goto(`http://localhost:${port}/`)
    await seed({ open: true, docked: false, anchor: { h: 'right', dx: 311, v: 'bottom', dy: 69 }, w: 420, h: 560 })
    await open()
    const start = await box(win)
    check(`${tag} 浮窗默认 420×560`, near(start.w, 420) && near(start.h, 560), JSON.stringify(start))
    check(`${tag} 右下锚点：可拖的是左边、上边与左上角`, await page.$eval(edge('x'), node => node.dataset.h === 'right' && node.dataset.v === 'bottom'))
    for (const kind of ['x', 'y', 'xy']) check(`${tag} 浮窗边 ${kind} 命中自己（elementFromPoint）`, await hits(edge(kind)))
    await shot('float-default')
    await drag(edge('x'), -120, 0)
    let now = await box(win)
    check(`${tag} 拖左边 -120：宽 +120，右边不动，高不变`, near(now.w, start.w + 120) && near(now.right, start.right) && near(now.h, start.h), JSON.stringify(now))
    await drag(edge('y'), 0, -100)
    now = await box(win)
    check(`${tag} 拖上边 -100：高 +100，下边不动`, near(now.h, Math.min(start.h + 100, h - 16)) && near(now.bottom, start.bottom), JSON.stringify(now))
    await shot('float-wide')
    await drag(edge('xy'), 2000, 2000)
    now = await box(win)
    check(`${tag} 角拖到底：停在 320×360，右下角不动`, near(now.w, 320) && near(now.h, 360) && near(now.right, start.right) && near(now.bottom, start.bottom), JSON.stringify(now))
    await drag(edge('xy'), -3000, -3000)
    now = await box(win)
    check(`${tag} 角拖出视口：停在距左上 8px`, near(now.x, 8) && near(now.y, 8), JSON.stringify(now))
    await page.dblclick(edge('x'))
    await sleep(400)
    now = await box(win)
    check(`${tag} 双击回到 420×560`, near(now.w, 420) && near(now.h, 560), JSON.stringify(now))
    await page.focus(edge('x'))
    await page.keyboard.press('ArrowLeft')
    await sleep(300)
    now = await box(win)
    check(`${tag} 竖边聚焦按 ←：宽 +16，aria-valuenow 跟着变`, near(now.w, 436) && (await page.$eval(edge('x'), node => node.getAttribute('aria-valuenow'))) === '436', JSON.stringify(now))
    await drag(edge('x'), -100, 0)
    const kept = await box(win)
    await page.reload()
    await page.waitForSelector('.sprite[data-phase="open"]')
    await sleep(500)
    now = await box(win)
    check(`${tag} 刷新后浮窗大小不变`, near(now.w, kept.w) && near(now.h, kept.h), `${JSON.stringify(kept)} → ${JSON.stringify(now)}`)
    await page.locator(`${win} button[aria-label="${M.studio.sprite.collapse}"]`).click()
    await page.waitForSelector('.sprite-orb[data-phase="closed"]')
    await page.locator('.sprite-orb').focus(); await page.keyboard.press('Enter')
    await page.waitForSelector('.sprite[data-phase="open"]')
    await sleep(500)
    now = await box(win)
    check(`${tag} 收起再展开大小不变`, near(now.w, kept.w) && near(now.h, kept.h), JSON.stringify(now))
    const head = await box(`${win} .sprite-head`)
    await page.mouse.move(head.x + 60, head.y + 10); await page.mouse.down(); await page.mouse.move(head.x - 140, head.y - 90, { steps: 8 }); await page.mouse.up()
    await sleep(400)
    now = await box(win)
    check(`${tag} 标题栏拖窗后大小不变`, near(now.w, kept.w) && near(now.h, kept.h), JSON.stringify(now))

    // ---- floating, anchor top left: the far edges are right and bottom ----
    await seed({ open: true, docked: false, anchor: { h: 'left', dx: 300, v: 'top', dy: 80 }, w: 420, h: 560 })
    await open()
    const tl = await box(win)
    check(`${tag} 左上锚点：可拖的是右边`, await page.$eval(edge('x'), node => node.dataset.h === 'left' && node.dataset.v === 'top'))
    await drag(edge('x'), 120, 0)
    now = await box(win)
    check(`${tag} 左上锚点拖右边 +120：宽 +120，左边不动`, near(now.w, tl.w + 120) && near(now.x, tl.x), JSON.stringify(now))
    await drag(edge('y'), 0, 60)
    now = await box(win)
    check(`${tag} 左上锚点拖下边 +60：高 +60，上边不动`, near(now.h, Math.min(tl.h + 60, h - 8 - tl.y)) && near(now.y, tl.y), JSON.stringify(now))

    // ---- docked ----
    await seed({ open: true, docked: true, anchor: { h: 'right', dx: 311, v: 'bottom', dy: 69 }, w: 420, h: 560, dockW: null })
    await open()
    const dock = '.sprite-docked', split = '.sprite-dock-splitter', centre = '.studio-center'
    const base = w <= 1100 ? 340 : 380
    let d = await box(dock), c = await box(centre)
    check(`${tag} 停靠默认宽 ${base}`, near(d.w, base), JSON.stringify(d))
    check(`${tag} 分隔条命中自己，贴在对话列左边`, await hits(split) && near((await box(split)).right, d.x, 1), JSON.stringify(await box(split)))
    await shot('dock-default')
    const room = c.w - 420
    const step = Math.min(200, room)
    const transition = await drag(split, -step, 0, () => page.$eval('.app.studio', node => getComputedStyle(node).transitionProperty))
    const d2 = await box(dock), c2 = await box(centre)
    check(`${tag} 拖分隔条 -${step}：对话列 +${step}，中间 -${step}`, near(d2.w, d.w + step) && near(c2.w, c.w - step), `${d.w}→${d2.w}, ${c.w}→${c2.w}`)
    check(`${tag} 拖动中列宽不走过渡`, !/grid-template-columns|all/.test(transition), transition)
    check(`${tag} 松手后列宽过渡恢复`, /grid-template-columns/.test(await page.$eval('.app.studio', node => getComputedStyle(node).transitionProperty)))
    await shot('dock-wide')
    await drag(split, -2000, 0)
    c = await box(centre); d = await box(dock)
    check(`${tag} 往左拖到底：中间停在 420`, near(c.w, 420), JSON.stringify({ centre: c.w, dock: d.w }))
    await drag(split, 2000, 0)
    d = await box(dock)
    check(`${tag} 往右拖到底：对话列停在 320`, near(d.w, 320), JSON.stringify(d))
    await drag(split, -150, 0)
    const keptDock = (await box(dock)).w
    await page.reload()
    await page.waitForSelector(dock)
    await sleep(600)
    check(`${tag} 刷新后对话列宽不变`, near((await box(dock)).w, keptDock), `${keptDock} → ${(await box(dock)).w}`)
    await page.dblclick(split)
    await sleep(600)
    check(`${tag} 双击回到默认 ${base}`, near((await box(dock)).w, base), JSON.stringify(await box(dock)))
    await page.focus(split)
    await page.keyboard.press('ArrowLeft')
    await sleep(600)
    const left = (await box(dock)).w, leftAria = await page.$eval(split, node => node.getAttribute('aria-valuenow'))
    await page.keyboard.press('ArrowRight')
    await sleep(600)
    const right = (await box(dock)).w, rightAria = await page.$eval(split, node => node.getAttribute('aria-valuenow'))
    check(`${tag} 按 ← 宽 +16、按 → 宽 -16，aria-valuenow 跟着变`, near(left, base + 16) && near(right, base) && leftAria === String(base + 16) && rightAria === String(base), `${left} ${leftAria} / ${right} ${rightAria}`)
    await drag(split, -2000, 0)
    const fold = async (side, expanded) => {
      const button = page.locator(`.pane-toggle[data-pane="${side}"][aria-expanded="${expanded}"]`).first()
      if (await button.isVisible().catch(() => false)) { await button.click(); await sleep(700); return true }
      return false
    }
    const panes = []
    for (const [side, state] of [['left', 'true'], ['right', 'true'], ['left', 'false'], ['right', 'false']]) {
      const moved = await fold(side, state)
      c = await box(centre)
      const scroll = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
      panes.push({ side, state, moved, centre: Math.round(c.w), scroll })
    }
    check(`${tag} 宽对话列下开合左右栏：中间始终 ≥420，没有横向滚动`, panes.every(item => item.centre >= 419 && !item.scroll), JSON.stringify(panes))
    check(`${tag} 页面没有脚本错误`, errors.length === 0, errors.join(' | ').slice(0, 300))
    record[tag] = { panes }
    await context.close()
  }
} catch (error) {
  failure = error instanceof Error ? `${error.message}\n${error.stack}` : String(error)
  failed++
} finally {
  results.forEach(line => console.log(line))
  if (failure) console.log(`ERROR\n${failure}`)
  console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILURES`)
  await writeFile(`${out}/resize.json`, JSON.stringify({ results, record }, null, 2)).catch(() => {})
  await browser.close()
  network.close()
  await service.close()
  await removeDiscovery(lock)
  lock.release()
  try { process.kill(-vite.pid, 'SIGTERM') } catch {}
  await rm(root, { recursive: true, force: true })
  process.exit(failed === 0 ? 0 : 1)
}
