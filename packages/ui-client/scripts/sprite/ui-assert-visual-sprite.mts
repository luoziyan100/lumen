/**
 * [INPUT]: visual-assert-harness (the fixture service, vite and the browser; 「PAGE:bb」 writes visual-bb-page's BB_VISUAL through real run_code and visual_write); the sprite's stored shape (`lumen.studio.sprite`, sprite-place.ts)
 *          seeded docked for the last pass; PORT default 5248, data root LUMEN_ASSERT_ROOT default /tmp/lumen-vis-sprite
 * [OUTPUT]: browser evidence that the Visuals view gives way to the floating sprite (2026-11-30; Chromium, or `--webkit`): at 1440×900 and 1100×760 with both panes open, light and dark,
 *           with the sprite at its default place (bottom right of the centre), dragged to the bottom left and to the top right of the centre, the page's iframe never meets the figure's box
 *           unless it is exactly 360px wide (the floor), the padding sits on the figure's side only, and the iframe is the same document throughout (a mark set in it survives,
 *           and the host receives no second lumen:hello); a docked sprite leaves no padding and the iframe spans the view; a screenshot of every place.
 *           The drag moves 4px a step: CDP mouse jumps of 40px or more over the page's out-of-process iframe lost the captured pointer's later events and its release (2026-11-30)
 * [POS]: the acceptance of sprite-room.ts in the Visuals view; the Reading view's side of the same rule is ui-assert-reading-*. It swaps the model network only and touches no product protocol.
 *        Run: node --experimental-strip-types ui-assert-visual-sprite.mts <evidence-dir> [--webkit]
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { mkdir } from 'node:fs/promises'
import { BB_VISUAL } from './visual-bb-page.ts'
import { startVisualHarness } from './visual-assert-harness.ts'

const out = process.argv[2]
if (!out) throw new Error('evidence dir required')
const useWebkit = process.argv.includes('--webkit')
const prefix = useWebkit ? 'webkit-' : ''
await mkdir(out, { recursive: true })
const h = await startVisualHarness({ root: process.env.LUMEN_ASSERT_ROOT ?? '/tmp/lumen-vis-sprite', port: process.env.PORT ?? '5248', webkit: useWebkit, pages: { bb: BB_VISUAL } })
const { S, check, tabLabel, frameOf, closeSprite, rendered, write, messages } = h
const FLOOR = 360

type Box = { left: number; top: number; right: number; bottom: number }
const measure = page => page.evaluate(() => {
  const box = (el: Element | null) => { if (!el) return null; const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom } }
  const view = document.querySelector('.visual-view') as HTMLElement
  const style = getComputedStyle(view)
  return { frame: box(document.querySelector('.visual-frame')), orb: box(document.querySelector('.sprite-orb')), view: box(view), start: parseFloat(style.paddingInlineStart), end: parseFloat(style.paddingInlineEnd) }
})
const meets = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
const hellos = async page => (await messages(page)).filter(m => m.type === 'lumen:hello').length

async function drag(page, to: { x: number; y: number }) {
  const orb = (await measure(page)).orb!
  await page.mouse.move((orb.left + orb.right) / 2, (orb.top + orb.bottom) / 2)
  await page.mouse.down()
  const from = { x: (orb.left + orb.right) / 2, y: (orb.top + orb.bottom) / 2 }
  const steps = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 4)
  for (let i = 1; i <= steps; i++) await page.mouse.move(from.x + (to.x - from.x) * i / steps, from.y + (to.y - from.y) * i / steps)
  await page.mouse.up()
  await page.waitForTimeout(500)
}

try {
  let version = 0
  const passes: [number, number, boolean][] = [[1440, 900, false], [1440, 900, true], [1100, 760, false], [1100, 760, true]]
  for (const [w, hgt, dark] of passes) {
    const tag = `${prefix}${w}×${hgt} ${dark ? 'dark' : 'light'}`
    const { context, page } = await h.openStudio({ width: w, height: hgt }, { dark })
    await page.locator(tabLabel(S.views.visual)).click()
    if (!version) version = await write(page, 'bb')
    await closeSprite(page)
    const frame = await rendered(page, version)
    await frame.evaluate(() => { (window as unknown as { __mark: number }).__mark = 1 })
    const first = await hellos(page)
    const view = (await measure(page)).view!
    const places: [string, { x: number; y: number } | null][] = [
      ['default bottom-right', null],
      ['bottom-left', { x: view.left + 40, y: view.bottom - 70 }],
      ['top-right', { x: view.right - 40, y: view.top + 90 }],
    ]
    for (const [name, to] of places) {
      if (to) await drag(page, to)
      const m = await measure(page)
      const left = (m.orb!.left + m.orb!.right) / 2 < (m.view!.left + m.view!.right) / 2
      const width = m.frame!.right - m.frame!.left
      const same = await frameOf(page)!.evaluate(() => (window as unknown as { __mark?: number }).__mark === 1).catch(() => false)
      await page.screenshot({ path: `${out}/${prefix}${w}x${hgt}-${dark ? 'dark' : 'light'}-${name.replace(/\s+/g, '-')}.png` })
      check(`${tag} ${name}：iframe 不在精灵下面（或正好 ${FLOOR}px 宽），内边距只在精灵一侧`,
        (!meets(m.frame!, m.orb!) || Math.abs(width - FLOOR) < 1) && (left ? m.start > 0 && m.end === 0 : m.end > 0 && m.start === 0), JSON.stringify({ ...m, width }))
      check(`${tag} ${name}：页面没有重新加载（标记还在，没有第二个 hello）`, same && (await hellos(page)) === first, JSON.stringify({ same, hellos: await hellos(page), first }))
    }
    await context.close()
  }
  const { context, page } = await h.openStudio({ width: 1440, height: 900 }, { init: () => { if (window === window.top) localStorage.setItem('lumen.studio.sprite', JSON.stringify({ open: true, docked: true })) } })
  await page.locator(tabLabel(S.views.visual)).click()
  await rendered(page, version)
  const docked = await measure(page)
  await page.screenshot({ path: `${out}/${prefix}1440x900-light-docked.png` })
  check(`${prefix}1440×900 精灵停靠：没有内边距，iframe 与视图同宽`, docked.start === 0 && docked.end === 0 && Math.abs((docked.frame!.right - docked.frame!.left) - (docked.view!.right - docked.view!.left)) < 1, JSON.stringify(docked))
  await context.close()
  await h.finish()
} catch (error) {
  await h.finish(error)
}
