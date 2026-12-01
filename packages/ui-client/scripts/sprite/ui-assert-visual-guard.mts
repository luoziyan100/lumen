/**
 * [INPUT]: visual-assert-harness (the fixture service, vite and the browser; 「PAGE:<name>」 writes a page through real run_code and visual_write), visual-loop-pages' frozen pages,
 *          visual-fixture-page's ring and theme pages; PORT default 5246, data root LUMEN_ASSERT_ROOT default /tmp/lumen-iso-guard (/tmp/lumen-* only, wiped at start)
 * [OUTPUT]: browser evidence for the loop guard and the breaker (2026-11-30; Chromium, or `--webkit`; 1440×900):
 *           the working page renders and its self-check has no error; a while (true) on load, a for (;;) behind a button and a for (;;) in a requestAnimationFrame callback each report
 *           「循环超过 1 秒被打断」 with the page's own line and column within 2 seconds of the loop starting, the host then switches views within 1 second, and the failure look carries the line and the code of it (marked `>`, cut from the page as the model wrote it, 2026-11-30);
 *           the breaker: a version left marked opening (the app froze on it) is not run, the 「这一版卡住了」 line shows with 回到上一版 / 请 AI 修正 / 仍然打开, one look { failed, hung } is posted;
 *           回到上一版 opens the working version as usual; 仍然打开 runs the hung one, and a mark left again is caught again on the next open; a new version is untouched by the old mark;
 *           an open answered 409 (the shown version went stale) runs nothing and refetches before opening (the refetch is held 1.5 s so the stale open always comes first);
 *           the live theme: switching the app to dark and back repaints visual-fixture-page's THEME_PAGE in the same document (same birth token, the param kept, one repaint per switch),
 *           its canvas takes the theme's red through stage.color and its SVG fill="var(--lm-blue)" follows;
 *           occlusion: with the host document hidden and the page's requestAnimationFrame held (what a WKWebView behind another window does), a fresh version that cannot finish
 *           drawing gets no failure look and no failure line past the 15 seconds; once visible again it draws and its look is a pass with no error
 * [POS]: an acceptance script that swaps the model network only and touches no product protocol; it writes the breaker's mark through the service's own store to stand in for a frozen app.
 *        The real freeze (an exponential recursion the guard cannot reach, the app killed and reopened) is proven in the packaged test app, not here.
 *        Run: node --experimental-strip-types ui-assert-visual-guard.mts <evidence-dir> [--webkit]
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { RING_ANSWERS, RING_DATA, RING_PAGE, THEME_PAGE } from './visual-fixture-page.ts'
import { LOOP_PAGES, where } from './visual-loop-pages.ts'
import { TOPIC_ID, startVisualHarness, type FixtureVisual } from './visual-assert-harness.ts'

const out = process.argv[2]
if (!out) throw new Error('evidence dir required')
const useWebkit = process.argv.includes('--webkit')
const prefix = useWebkit ? 'webkit-' : ''
const ring = (name: string, html: string): FixtureVisual => ({ title: `圆上的点（${name}）`, html, data: RING_DATA, files: ['out/ring.json'], sealed: ['sealed/pick.json'], answers: RING_ANSWERS })
const pages: Record<string, FixtureVisual> = Object.fromEntries([...Object.entries(LOOP_PAGES).map(([name, page]) => [name, ring(name, page.html)]),
  ['ok2', ring('ok2', RING_PAGE)], ['ok3', ring('ok3', RING_PAGE)], ['ok4', ring('ok4', RING_PAGE)], ['theme', ring('theme', THEME_PAGE)]])
await mkdir(out, { recursive: true })
const OCCLUDED = () => {
  const w = window as unknown as { __show?: () => void; __release?: () => void; __held?: boolean }
  if (window === window.top) {
    let hidden = true
    Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get: () => hidden })
    Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: () => hidden ? 'hidden' : 'visible' })
    w.__show = () => { hidden = false; document.dispatchEvent(new Event('visibilitychange')) }
    return
  }
  const held: FrameRequestCallback[] = [], raf = window.requestAnimationFrame.bind(window)
  w.__held = true
  window.requestAnimationFrame = fn => { if (w.__held) { held.push(fn); return 0 } return raf(fn) }
  w.__release = () => { w.__held = false; held.splice(0).forEach(fn => raf(fn)) }
}
const h = await startVisualHarness({ root: process.env.LUMEN_ASSERT_ROOT ?? '/tmp/lumen-iso-guard', port: process.env.PORT ?? '5246', webkit: useWebkit, pages })
const { S, studio, seeded, check, shownVersion, lookRow, tabLabel, frameOf, waitFor, closeSprite, messages, rendered, write } = h

try {
  const { context, page } = await h.openStudio({ width: 1440, height: 900 })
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
    // The frame of the page as the model wrote it: the broken line itself, marked, under the guard's message
    const loopLine = fixture.html.split('\n')[at.line - 1]!
    check(`${prefix}${name}：失败 look 带出错那一行的代码（标 >）`, new RegExp(`^> +${at.line} \\| ${loopLine.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm').test(String(report.errors?.[0] ?? '')), String(report.errors?.[0]).slice(0, 500))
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
  const seen: string[] = []
  page.on('response', response => {
    const url = response.url(), method = response.request().method()
    if (method === 'POST' && /\/visuals\/[^/]+\/open$/.test(url)) seen.push(`open:${response.status()}:${JSON.parse(response.request().postData() ?? '{}').version}`)
    if (method === 'GET' && /\/visuals\/[^/?]+(\?|$)/.test(url)) seen.push('refetch')
  })
  await page.route(url => /\/visuals\/[^/?]+(\?|$)/.test(url.pathname), async route => {
    if (route.request().method() === 'GET') await new Promise(resolve => setTimeout(resolve, 1500))
    await route.continue()
  })
  await page.locator(tabLabel(S.views.reading)).click()
  const behind = await h.writeBehind('ok2')
  const mark = (await messages(page)).length
  await page.locator(tabLabel(S.views.visual)).click()
  await rendered(page, behind)
  const staleAt = seen.indexOf(`open:409:${fresh}`), next = seen.indexOf(`open:200:${behind}`)
  const hellos = (await messages(page)).slice(mark).filter(m => m.type === 'lumen:hello').length
  check(`${prefix}保险丝：显示的一版已过时（open 答 409）时不运行它，重取后打开新的一版`, staleAt >= 0 && next > staleAt && seen.slice(staleAt, next).includes('refetch') && hellos === 1, `${seen.join(' ')}；hello ${hellos} 次`)
  await writeFile(`${out}/${prefix}guard-messages.json`, JSON.stringify(await messages(page), null, 1))
  await context.close()

  const hid = await h.openStudio({ width: 1440, height: 900 }, { init: OCCLUDED })
  await hid.page.locator(tabLabel(S.views.visual)).click()
  const hiddenVersion = await write(hid.page, 'ok4')
  await closeSprite(hid.page)
  await hid.page.waitForTimeout(17000)
  const held = frameOf(hid.page)
  const stalled = { frame: !!held, rendered: held ? await held.evaluate(() => (window as unknown as { __lumenKit?: { rendered?: boolean } }).__lumenKit?.rendered === true).catch(() => null) : null,
    look: lookRow()?.version ?? null, failed: await hid.page.locator('.visual-failed').count() }
  check(`${prefix}遮挡：窗口不可见（document.hidden，rAF 停）时页面没画完，15 秒到点也不判失败：没交 look，没有失败行`, stalled.frame && stalled.rendered === false && stalled.look !== hiddenVersion && stalled.failed === 0, JSON.stringify(stalled))
  await hid.page.evaluate(() => (window as unknown as { __show: () => void }).__show())
  await held!.evaluate(() => (window as unknown as { __release: () => void }).__release())
  await rendered(hid.page, hiddenVersion)
  const seenLook = JSON.parse(lookRow()!.report)
  check(`${prefix}遮挡：重新可见后照常画完，交回的 look 不是失败、自检 0 错误`, !seenLook.failed && seenLook.errors.length === 0 && !(await hid.page.locator('.visual-failed').count()), JSON.stringify({ failed: seenLook.failed, errors: seenLook.errors }))
  await hid.page.screenshot({ path: `${out}/${prefix}occluded-shown.png` })
  await hid.context.close()
  await h.finish()
} catch (error) {
  await h.finish(error)
}
