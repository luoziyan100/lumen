/**
 * [INPUT]: visual-assert-harness (the fixture service, vite and the browser; 「PAGE:<name>」 writes a page through real run_code and visual_write) and visual-bb-page's BB_VISUAL, or with
 *          `--html <file>` a page a real model wrote (its data script, files and answers from `--spec <json>`, its paper from `--pdf <file>` so its pins check); PORT default 5247, data root LUMEN_ASSERT_ROOT default /tmp/lumen-iso-narrow
 * [OUTPUT]: browser evidence for the narrow tier (2026-11-30; Chromium, or `--webkit`): at 1440×900 with both panes open (the 886-wide centre) the page is in the narrow tier and is not
 *           scaled (.lm-fit has no transform), every visible text and every axis tick renders at 11px or more (superscript notes excepted), nothing overflows sideways, the page scrolls
 *           at its own size and the question slot sticks to the viewport's bottom edge; after scrolling to the end and betting, the stage's top edge is back on screen above the card and
 *           the card with its result is whole; the kit self-check of that first look has no error, its screen entry passes and its type floor finds no small text; light and dark;
 *           at 1100×760 with both panes open (the 626-wide centre, tiny tier) the page is not scaled either, its text keeps the same floor and its question card sticks to the bottom too; then, with the version marked as left
 *           opening, each size and scheme shows only the one hung line with 请 AI 修正 and 仍然打开 (one version, so no 回到上一版) on one row; a screenshot of every pass and every hung row
 * [POS]: the B5 acceptance. It swaps the model network only and touches no product protocol.
 *        Run: node --experimental-strip-types ui-assert-visual-narrow.mts <evidence-dir> [--webkit] [--html page.html --spec spec.json --pdf paper.pdf]
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { mkdir, readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { BB_VISUAL } from './visual-bb-page.ts'
import { TOPIC_ID, startVisualHarness, type FixtureVisual } from './visual-assert-harness.ts'

const out = process.argv[2]
if (!out) throw new Error('evidence dir required')
const flag = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined }
const useWebkit = process.argv.includes('--webkit')
const htmlFile = flag('--html'), specFile = flag('--spec'), pdfFile = flag('--pdf')
const visual: FixtureVisual = htmlFile && specFile ? { ...JSON.parse(await readFile(specFile, 'utf8')), html: await readFile(htmlFile, 'utf8') } : BB_VISUAL
const prefix = `${useWebkit ? 'webkit-' : ''}${htmlFile ? 'model-' : 'fixture-'}`
await mkdir(out, { recursive: true })
const h = await startVisualHarness({ root: process.env.LUMEN_ASSERT_ROOT ?? '/tmp/lumen-iso-narrow', port: process.env.PORT ?? '5247', webkit: useWebkit, pages: { bb: visual }, pdf: pdfFile ? { name: basename(pdfFile), bytes: await readFile(pdfFile) } : undefined })
const { S, check, lookRow, tabLabel, frameOf, waitFor, closeSprite, rendered, write } = h

const FLOOR = 11
const measure = frame => frame.evaluate(() => {
  const shell = document.querySelector('.lm-shell')!, fit = document.querySelector('.lm-fit') as HTMLElement | null, asks = document.querySelector('.lm-asks') as HTMLElement
  const sizes: { text: string; px: number; tick: boolean }[] = []
  const walker = document.createTreeWalker(shell, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement, text = node.textContent!.trim()
    if (!text || !el || el.closest('.lm-mark, .lm-basis-chip, .lm-tip')) continue
    const box = el.getBoundingClientRect()
    if (!box.width || !box.height) continue
    let scale = 1
    if (el instanceof SVGGraphicsElement) { const b = el.getBBox(); scale = b.height ? box.height / b.height : 1 }
    else { const box2 = el.closest('.lm-fit') as HTMLElement | null; if (box2?.offsetWidth) scale = box2.getBoundingClientRect().width / box2.offsetWidth }
    sizes.push({ text: text.slice(0, 20), px: Math.round(parseFloat(getComputedStyle(el).fontSize) * scale * 10) / 10, tick: el.classList.contains('lm-tick') })
  }
  sizes.sort((a, b) => a.px - b.px)
  const stage = document.querySelector('.lm-stage')!.getBoundingClientRect(), card = (document.querySelector('.lm-predict') as HTMLElement).getBoundingClientRect()
  return {
    tier: shell.getAttribute('data-size'), transform: fit?.style.transform ?? null, smallest: sizes.slice(0, 4), ticks: sizes.filter(s => s.tick).length,
    minTick: Math.min(...sizes.filter(s => s.tick).map(s => s.px)), overflow: document.documentElement.scrollWidth > innerWidth + 1,
    scrolls: document.documentElement.scrollHeight > innerHeight + 40, sticky: getComputedStyle(asks).position, width: innerWidth, height: innerHeight,
    stage: { top: Math.round(stage.top), bottom: Math.round(stage.bottom) }, card: { top: Math.round(card.top), bottom: Math.round(card.bottom) },
    result: !(document.querySelector('.lm-predict-result') as HTMLElement | null)?.hidden,
  }
})

try {
  let version = 0
  const passes: [number, number, boolean][] = [[1440, 900, false], [1440, 900, true], [1100, 760, false], [1100, 760, true]]
  for (const [w, hgt, dark] of passes) {
    const tag = `${prefix}${w}×${hgt} ${dark ? 'dark' : 'light'} both-panes`
    const shot = (name: string) => `${out}/${prefix}${w}x${hgt}-${dark ? 'dark' : 'light'}-${name}.png`
    const { context, page } = await h.openStudio({ width: w, height: hgt }, { dark })
    await page.locator(tabLabel(S.views.visual)).click()
    if (!version) version = await write(page, 'bb')
    await closeSprite(page)
    const frame = await rendered(page, version)
    await page.waitForTimeout(400)
    const before = await measure(frame)
    await page.screenshot({ path: shot('open') })
    if (w === 1440) {
      check(`${tag}：中栏 ${before.width}px 是 narrow 档，整页不缩放`, before.tier === 'narrow' && !before.transform && before.width >= 700 && before.width < 900, JSON.stringify({ tier: before.tier, transform: before.transform, width: before.width }))
      check(`${tag}：看得见的字与坐标刻度都不小于 ${FLOOR}px`, before.smallest[0]!.px >= FLOOR && before.ticks > 0 && before.minTick >= FLOOR, `最小 ${JSON.stringify(before.smallest)}，刻度 ${before.ticks} 个最小 ${before.minTick}px`)
      check(`${tag}：原尺寸可滚、无横向溢出，题目槽贴在视口底边且整张卡露着`, before.scrolls && !before.overflow && before.sticky === 'sticky' && before.card.top >= 0 && before.card.bottom <= before.height + 1, JSON.stringify(before))
      if (!before.result) {
        await frame.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
        await frame.evaluate(() => { const input = document.querySelector('.lm-value input[type=range]') as HTMLInputElement; input.value = '60'; input.dispatchEvent(new Event('input')); input.dispatchEvent(new Event('change')) })
        await waitFor('the reveal', async () => (await measure(frame)).result, 20000)
        await page.waitForTimeout(800)
        const after = await measure(frame)
        await page.screenshot({ path: shot('bet') })
        check(`${tag}：押注后主画面顶边回到屏上、在题目卡上方，卡与结果完整`, after.stage.top >= -2 && after.stage.top < after.card.top - 80 && after.card.top >= 0 && after.card.bottom <= after.height + 1, JSON.stringify({ stage: after.stage, card: after.card, height: after.height }))
        const report = JSON.parse(lookRow()!.report)
        check(`${tag}：首次自检 narrow 档 0 错误，同屏检查过，字号底线无小字`, report.size?.tier === 'narrow' && report.errors.length === 0 && report.screen?.every((s: { ok: boolean }) => s.ok) && report.type?.small === 0,
          JSON.stringify({ tier: report.size?.tier, errors: report.errors, warnings: report.warnings, screen: report.screen, type: report.type }))
      }
    } else {
      check(`${tag}：中栏 ${before.width}px 是 ${before.tier} 档，不缩放，字与刻度不小于 ${FLOOR}px，无横向溢出，题目卡贴在视口底边且整张露着`,
        before.tier === 'tiny' && !before.transform && before.smallest[0]!.px >= FLOOR && before.minTick >= FLOOR && !before.overflow && before.sticky === 'sticky' && before.card.top >= 0 && before.card.bottom <= before.height + 1,
        JSON.stringify({ tier: before.tier, transform: before.transform, smallest: before.smallest, overflow: before.overflow, sticky: before.sticky, card: before.card, height: before.height }))
    }
    await context.close()
  }
  h.studio.visuals.open(TOPIC_ID, h.seeded.pdf, { version, force: false })
  for (const [w, hgt, dark] of passes) {
    const tag = `${prefix}${w}×${hgt} ${dark ? 'dark' : 'light'} both-panes`
    const { context, page } = await h.openStudio({ width: w, height: hgt }, { dark })
    await page.locator(tabLabel(S.views.visual)).click()
    await page.waitForSelector('.visual-hung', { timeout: 15000 })
    await closeSprite(page)
    const row = await page.evaluate(() => { const el = document.querySelector('.visual-hung')!, r = el.getBoundingClientRect()
      return { text: el.querySelector('span')?.textContent, buttons: [...el.querySelectorAll('button')].map(b => b.textContent), oneLine: [...el.children].every(c => Math.abs(c.getBoundingClientRect().top - el.children[0]!.getBoundingClientRect().top) < 8), inside: r.width > 0 && r.right <= innerWidth, frame: !!document.querySelector('.visual-frame') } })
    await page.screenshot({ path: `${out}/${prefix}${w}x${hgt}-${dark ? 'dark' : 'light'}-hung.png` })
    check(`${tag}：卡住的一版只显示「${S.visual.hung}」与「${S.visual.fix}」「${S.visual.openAnyway}」（只有一版，没有回到上一版），一行排下，不运行页面`, row.text === S.visual.hung && JSON.stringify(row.buttons) === JSON.stringify([S.visual.fix, S.visual.openAnyway]) && row.oneLine && row.inside && !row.frame, JSON.stringify(row))
    await context.close()
  }
  await h.finish()
} catch (error) {
  await h.finish(error)
}
