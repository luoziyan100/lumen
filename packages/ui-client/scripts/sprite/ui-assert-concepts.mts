/**
 * [INPUT]: a self-contained isolated fixture service (real Controller + controllable model: answers a question, then writes section 1 of a reading with reading_write and registers its concepts with concept_write;
 *          on cue it tries to rename the person's renamed node and to add a deleted node back under its alias) and the vite dev page on PORT (default 5197, refused when taken);
 *          data root LUMEN_ASSERT_ROOT (default /tmp/lumen-cm2-concepts, /tmp/lumen-* only, wiped at start)
 * [OUTPUT]: browser evidence for the concept map (2026-11-29; Chromium, or `--webkit`; each run: 1440x900 light zh, 1440x900 dark zh, 1100x760 light en, 1100x760 dark zh): before any concept the map is the orrery alone, centred, with no visible text;
 *           after the fixture writes a section and registers concepts, the map opens on the bill of materials of that paper (the paper, produced, consumed and external nodes as the service's graph says),
 *           the external node's frame is dashed and the conjecture line is dashed, the 「你的」 mark sits on the node the person's words sourced, every label fits its box (a long title ends in an ellipsis); every drawing gets a screenshot;
 *           「全部」 at the default zoom draws every label at ≥11px on screen (DOM: font size × the SVG's screen scale); clicking a node enters its supply chain with the panel beside it (inside the viewport, the selected node still visible);
 *           clicking a mention's paper source lands back on that reading block; in the first pass a real reading question (mouse selection in the mention's block, Enter, the reply) turns that concept 「问过」 through one reading_asks row with the block id only, and the panel shows it; the first pass renames a node (it survives a reload; the fixture model's rename is refused) and deletes one
 *           (the fixture model's re-registration under its alias is refused); no script error
 * [POS]: an acceptance script that swaps the model network only and touches no product protocol; screenshots land in the evidence directory, never in the repo.
 *        Run: node --experimental-strip-types ui-assert-concepts.mts <evidence-dir> [--webkit]
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { chromium, webkit } from '/tmp/lumen-s0-pw/node_modules/playwright-core/index.mjs'
import { mkdir, rm } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { assertPortFree, assertRoot } from './assert-env.ts'
import { createHttpService } from '../../../mastra-service/src/server.ts'
import { acquireServiceLock } from '../../../mastra-service/src/deployment/lock.ts'
import { publishDiscovery, removeDiscovery } from '../../../mastra-service/src/deployment/discovery.ts'
import { fixtureProvider, textReply, toolReply } from '../../../mastra-service/tests/provider-fixture.ts'
import { pagedPdf } from '../../../mastra-service/tests/studio/library-fixtures.ts'
import { ensureTopic } from '../../../mastra-service/tests/topic-fixture.ts'
import { MODEL_TEXT } from '../../src/i18n/locales/model.ts'

const out = process.argv[2]
if (!out) throw new Error('evidence dir required')
const catalogs = { zh: (await import('../../src/i18n/locales/zh.ts')).zh, en: (await import('../../src/i18n/locales/en.ts')).en }
const seedLocale = locale => { if (window === window.top) localStorage.setItem('lumen:locale.v1', JSON.stringify({ version: 1, locale })) }
const seedDark = () => { if (window === window.top) localStorage.setItem('lumen:appearance.v2', JSON.stringify({ version: 1, mode: 'dark', skinId: 'yan-clear', overlay: 0, blurPx: 0, latinFont: 'source-serif', cjkFont: 'wenkai', justify: false })) }
const exe = process.env.HOME + '/Library/Caches/ms-playwright/chromium-1228/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'
const port = process.env.PORT ?? '5197'
const root = assertRoot('/tmp/lumen-cm2-concepts')
assertPortFree(port)
const useWebkit = process.argv.includes('--webkit')
const TOPIC = '注意力读书'
const PAGE_1 = ['Self-attention relates different positions of a single sequence', 'We compare against recurrent and convolutional layers']
const PAGE_2 = ['Recurrent models compute hidden states as a function of the previous state', 'The Transformer follows this overall architecture']
const OLD = ['Recurrent neural networks process a sequence one step at a time']
const USER_WORDS = '我想弄懂旋转位置编码到底转的是什么'
const RENAMED = '自注意力机制'
const results: string[] = []
let failed = 0, failure = ''
const check = (name: string, ok: boolean, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); if (!ok) failed++ }

const seeded = { pdf: '', old: '', block: '', ids: {} as Record<string, string> }
const toolTexts: string[] = []
let service: Awaited<ReturnType<typeof createHttpService>>
const model = (() => {
  let calls = 0
  const call = (name: string, args: unknown) => toolReply(name, args, `call-${++calls}`)
  return fixtureProvider(async request => {
    const index = request.messages.map(message => message.role).lastIndexOf('user')
    const text = JSON.stringify(request.messages[index])
    const tools = request.messages.slice(index).filter(message => message.role === 'tool')
    if (tools.length) toolTexts.push(String(tools.at(-1)!.content))
    const paper = (itemId: string, page: number, quote: string) => ({ kind: 'paper', itemId, page, quote })
    if (text.includes('写一份解读')) {
      if (tools.length === 0) return call('reading_write', { itemId: seeded.pdf, title: '为什么值得读', paragraphs: [
        { text: '这篇论文只用自注意力把一个序列里的各个位置连起来。', source: { kind: 'paper', page: 1, quote: PAGE_1[0] } },
        { text: '它拿循环网络当对照：循环网络一步一步地算。', source: { kind: 'paper', page: 2, quote: PAGE_2[0] } }] })
      if (tools.length === 1) {
        seeded.block = service.application.studio.readings.view('cm', seeded.pdf)!.sections[0]!.paragraphs[0]!.id
        return call('concept_write', {
          concepts: [
            { name: '自注意力', aliases: ['self-attention'], definition: { text: '同一序列里各个位置彼此关联', source: paper(seeded.pdf, 1, PAGE_1[0]!) } },
            { name: '循环神经网络', aliases: ['RNN'], definition: { text: '一步一步地算隐状态', source: paper(seeded.old, 1, OLD[0]!) } },
            { name: 'Transformer 架构', external: true, definition: { text: '本文沿用的整体架构', source: paper(seeded.pdf, 2, PAGE_2[1]!) } },
            { name: '旋转位置编码', aliases: ['RoPE'], definition: { text: '用户问到的位置编码', source: paper(seeded.pdf, 1, PAGE_1[0]!) } },
          ],
          mentions: [
            { concept: '自注意力', source: paper(seeded.pdf, 1, PAGE_1[0]!), blockId: seeded.block, finding: '任意两个位置之间只隔一步' },
            { concept: 'RNN', source: paper(seeded.pdf, 2, PAGE_2[0]!), finding: '被拿来当对照' },
            { concept: 'Transformer 架构', source: paper(seeded.pdf, 2, PAGE_2[1]!) },
            { concept: 'RoPE', source: { kind: 'user', quote: USER_WORDS }, itemId: seeded.pdf },
          ],
          edges: [
            { from: '自注意力', to: '循环神经网络', kind: 'builds_on', sources: [paper(seeded.pdf, 2, PAGE_2[0]!)] },
            { from: '旋转位置编码', to: '自注意力', kind: 'alike', status: 'conjecture' },
          ],
        })
      }
      return textReply('第 1 节写好了，概念也登记了。')
    }
    if (text.includes('RENAME-TRY') && tools.length === 0) return call('concept_write', { concepts: [{ id: seeded.ids['自注意力'], name: 'AI 想改的名字' }] })
    if (text.includes('ALIAS-TRY') && tools.length === 0) return call('concept_write', { concepts: [{ name: 'RNN', definition: { text: '又来', source: paper(seeded.old, 1, OLD[0]!) } }] })
    return textReply('好的。')
  })
})()

await rm(root, { recursive: true, force: true })
await mkdir(root, { recursive: true, mode: 0o700 })
await mkdir(out, { recursive: true })
const lock = acquireServiceLock(root)
service = await createHttpService({ dataRoot: root, token: lock.identity, model: { baseURL: 'https://fixture.invalid/v1', apiKey: 'fixture', model: 'test', fetch: model.fetch },
  allowedOrigins: [`http://localhost:${port}`] })
const { serve } = await import('@hono/node-server')
const network = serve({ hostname: '127.0.0.1', port: 0, fetch: request => service.app.fetch(request) })
if (!network.listening) await new Promise(resolve => network.once('listening', resolve))
await publishDiscovery(lock, `http://127.0.0.1:${(network.address() as { port: number }).port}`)
const studio = service.application.studio
ensureTopic({ studio }, 'cm', TOPIC)
seeded.pdf = (await studio.library.add({ name: 'attention.pdf', bytes: pagedPdf([PAGE_1, PAGE_2]), addedBy: 'you' })).item.id
seeded.old = (await studio.library.add({ name: 'rnn.pdf', bytes: pagedPdf([OLD]), addedBy: 'you' })).item.id
studio.topics.reference('cm', seeded.pdf); studio.topics.reference('cm', seeded.old)
const graph = async () => (await service.app.request('/lumen/concepts', { headers: { Authorization: `Bearer ${lock.identity}` } })).json() as Promise<{ concepts: { id: string; name: string; external: boolean; definition: { source: { itemId?: string } }; depth: { yours: boolean; asked: boolean } }[] }>
const say = async (content: string) => {
  await service.catalog.createSession('cm', 'fixture').catch(() => {})
  await (await service.application.session('cm', 'fixture')).sendMessage({ content })
}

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
const drawingIs = (page, drawing: string) => page.waitForFunction(value => document.querySelector('.concept-map')?.getAttribute('data-drawing') === value, drawing)
const nodesDrawn = page => page.waitForFunction(() => document.querySelectorAll('[data-testid=concept-node]').length > 0)
async function open(locale: string, w: number, h: number, dark: boolean) {
  const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 })
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(seedLocale, locale)
  if (dark) await page.addInitScript(seedDark)
  await page.goto(`http://localhost:${port}/`)
  await page.locator('.studio-topics .topic', { hasText: TOPIC }).click()
  return { context, page, errors }
}

try {
  {
    const { context, page, errors } = await open('zh', 1440, 900, false)
    const S = catalogs.zh.studio
    await tab(page, S.views.map)
    await page.waitForSelector('.studio-later.concept-empty .studio-later-object svg')
    const empty = await page.evaluate(() => {
      const stage = document.querySelector('.studio-stage')!.getBoundingClientRect(), object = document.querySelector('.studio-later-object')!.getBoundingClientRect()
      const words = [...document.querySelectorAll('.studio-stage *')].filter(node => !node.closest('svg') && node.children.length === 0 && node.textContent!.trim()).length
      return { dx: Math.abs((object.left + object.right) / 2 - (stage.left + stage.right) / 2), dy: Math.abs((object.top + object.bottom) / 2 - (stage.top + stage.bottom) / 2), words, buttons: document.querySelectorAll('.studio-stage button').length,
        label: document.querySelector('.studio-later')!.getAttribute('aria-label') }
    })
    check(`${prefix}空概念图：只有物件、居中（≤8px）、没有可见文字和按钮，读屏名是「${S.concepts.empty}」`, empty.dx <= 8 && empty.dy <= 8 && empty.words === 0 && empty.buttons === 0 && empty.label === S.concepts.empty, JSON.stringify(empty))
    await page.screenshot({ path: `${out}/${prefix}empty.png` })
    check(`${prefix}空态无脚本错误`, !errors.length, errors.join('; ').slice(0, 200))
    await context.close()
  }

  await say(USER_WORDS)
  await say(MODEL_TEXT.writeReading('attention.pdf', seeded.pdf))
  const seededGraph = await graph()
  check(`${prefix}fixture 模型登记了 4 个概念`, seededGraph.concepts.length === 4, toolTexts.at(-1)?.slice(0, 300))
  seeded.ids = Object.fromEntries(seededGraph.concepts.map(node => [node.name, node.id]))

  const matrix: [string, number, number, boolean][] = [['zh', 1440, 900, false], ['zh', 1440, 900, true], ['en', 1100, 760, false], ['zh', 1100, 760, true]]
  for (const [pass, [locale, w, h, dark]] of matrix.entries()) {
    const S = catalogs[locale].studio, tag = `${prefix}${locale} ${w} ${dark ? 'dark' : 'light'}`, shot = (n: string) => `${out}/${prefix}${locale}-${w}-${dark ? 'dark' : 'light'}-${n}.png`
    const { context, page, errors } = await open(locale, w, h, dark)
    await page.waitForSelector('.reading-section')
    if (pass === 0) {
      const askedBefore = (await graph()).concepts.find(node => node.name === '自注意力')?.depth.asked
      const words = '自注意力'
      const box = await page.evaluate(([block, word]) => {
        const node = document.querySelector(`[data-paragraph="${block}"]`)!.firstChild as Text, at = node.data.indexOf(word)
        const range = document.createRange(); range.setStart(node, at); range.setEnd(node, at + 1)
        const a = range.getClientRects()[0]!
        range.setStart(node, at + word.length - 1); range.setEnd(node, at + word.length)
        const b = range.getClientRects()[0]!
        return { x0: a.left + 1, y0: a.top + a.height / 2, x1: b.right - 1, y1: b.top + b.height / 2 }
      }, [seeded.block, words])
      await page.mouse.move(box.x0, box.y0); await page.mouse.down(); await page.mouse.move(box.x1, box.y1, { steps: 8 }); await page.mouse.up()
      await page.waitForSelector('.reading-ask textarea')
      await page.fill('.reading-ask textarea', '它和循环网络差在哪')
      await page.press('.reading-ask textarea', 'Enter')
      await page.waitForFunction(() => [...document.querySelectorAll('.reading-ask-reply')].some(node => node.textContent!.includes('好的。')), undefined, { timeout: 30000 })
      await page.keyboard.press('Escape')
      let askedAfter = false
      for (let i = 0; i < 40 && !askedAfter; i++) { askedAfter = !!(await graph()).concepts.find(node => node.name === '自注意力')?.depth.asked; if (!askedAfter) await page.waitForTimeout(250) }
      const rows = studio.db.prepare('SELECT block_id FROM reading_asks').all().map(row => row.block_id)
      check(`${tag} 经真实提问流程，问过那一块的概念变成「问过」（提问前不是；记录只有块 id）`, askedBefore === false && askedAfter && JSON.stringify(rows) === JSON.stringify([seeded.block]), JSON.stringify({ askedBefore, askedAfter, rows }))
    }
    await tab(page, S.views.map)
    await drawingIs(page, 'bom'); await nodesDrawn(page)
    const now = await graph()
    const expected = Object.fromEntries(now.concepts.map(node => [node.id, node.external ? 'external' : node.definition.source.itemId === seeded.pdf ? 'produced' : 'consumed']))
    const drawn = await page.$$eval('[data-testid=concept-node]', nodes => Object.fromEntries(nodes.map(node => [node.getAttribute('data-id'), node.getAttribute('data-role')])))
    check(`${tag} 默认是这篇论文的物料清单：论文、产出、消耗、外部论文与服务端一致`, JSON.stringify({ ...expected, [`paper:${seeded.pdf}`]: 'paper' }) === JSON.stringify(Object.fromEntries(Object.keys({ ...expected, [`paper:${seeded.pdf}`]: 1 }).map(id => [id, drawn[id]]))), JSON.stringify(drawn))
    const styles = await page.evaluate(() => ({
      external: [...document.querySelectorAll('.concept-node.is-external > rect')].map(rect => getComputedStyle(rect).strokeDasharray),
      conjecture: [...document.querySelectorAll('[data-testid=concept-edge][data-line=dashed]')].map(path => getComputedStyle(path).strokeDasharray),
      solid: [...document.querySelectorAll('[data-testid=concept-edge][data-line=solid]')].map(path => getComputedStyle(path).strokeDasharray),
      yours: [...document.querySelectorAll('.concept-node .concept-yours-mark')].map(mark => mark.closest('.concept-node')!.getAttribute('data-id')),
    }))
    check(`${tag} 外部论文虚框、猜想虚线、出处实线`, styles.external.length === 1 && styles.external.every(value => value !== 'none') && styles.conjecture.length >= 1 && styles.conjecture.every(value => value !== 'none') && styles.solid.every(value => value === 'none'), JSON.stringify(styles))
    check(`${tag} 「你的」标记在用户原话出处的节点上`, JSON.stringify(styles.yours) === JSON.stringify(now.concepts.filter(node => node.depth.yours).map(node => node.id)), JSON.stringify(styles.yours))
    const overflow = await page.evaluate(() => [...document.querySelectorAll<SVGGElement>('.concept-node')].filter(node => node.querySelector(':scope > text')!.getBBox().width > node.querySelector<SVGRectElement>(':scope > rect')!.getBBox().width - 8).map(node => node.getAttribute('aria-label')))
    check(`${tag} 每个标签都在自己的框里（长标题截断）`, overflow.length === 0, JSON.stringify(overflow))
    await page.screenshot({ path: shot('bom') })

    await page.locator('.concept-drawings [role=tab]', { hasText: S.concepts.drawing.all }).click()
    await drawingIs(page, 'all'); await nodesDrawn(page)
    await page.waitForTimeout(200)
    const labels = await page.evaluate(() => [...document.querySelectorAll<SVGTextElement>('.concept-node > text')].map(text => parseFloat(getComputedStyle(text).fontSize) * (text.getScreenCTM()?.a ?? 0)))
    check(`${tag} 「全部」默认缩放下每个标签 ≥11px`, labels.length === now.concepts.length && labels.every(size => size >= 11), JSON.stringify(labels))
    await page.screenshot({ path: shot('all') })

    const target = seeded.ids['自注意力']!
    await page.locator(`.concept-node[data-id="${target}"]`).click()
    await drawingIs(page, 'chain')
    await page.waitForSelector('[data-testid=concept-panel] [data-testid=concept-mention]')
    if (pass === 0) {
      const depthRows = await page.$$eval('[data-testid=concept-panel] li.on', nodes => nodes.map(node => node.textContent))
      check(`${tag} 右栏深浅显示「${S.concepts.asked}」`, depthRows.includes(S.concepts.asked), JSON.stringify(depthRows))
    }
    const panel = await page.evaluate(() => {
      const box = document.querySelector('[data-testid=concept-panel]')!.getBoundingClientRect(), quote = document.querySelector('[data-testid=concept-mention] button.concept-quote')
      const hit = quote ? (() => { const b = quote.getBoundingClientRect(); const at = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return !!at && quote.contains(at) })() : false
      const chosen = document.querySelector('.concept-node.is-selected > rect')?.getBoundingClientRect()
      const seen = chosen ? document.elementFromPoint(chosen.left + chosen.width / 2, chosen.top + chosen.height / 2)?.closest('.concept-node.is-selected') !== null : false
      return { inside: box.left >= 0 && box.right <= innerWidth + 0.5 && box.bottom <= innerHeight + 0.5, hit, seen, selected: document.querySelector('.concept-node.is-selected')?.getAttribute('data-id') }
    })
    check(`${tag} 点节点进入供应链，它被选中且在右栏旁可见，右栏在视口内且出处可点`, panel.inside && panel.hit && panel.seen && panel.selected === target, JSON.stringify(panel))
    await page.screenshot({ path: shot('chain') })

    await page.locator('[data-testid=concept-mention] button.concept-quote').first().click()
    await page.waitForSelector(`.reading-scroll [data-block="${seeded.block}"]`)
    await page.waitForTimeout(600)
    const landed = await page.evaluate(block => {
      const scroller = document.querySelector('.reading-scroll')!.getBoundingClientRect(), element = document.querySelector(`[data-block="${block}"]`)!.getBoundingClientRect()
      return { view: document.querySelector('.studio-views:not(.studio-views-ghost) [role=tab][aria-selected=true]')?.getAttribute('aria-label'), inView: element.top >= scroller.top - 1 && element.top < scroller.bottom }
    }, seeded.block)
    check(`${tag} 点论文出处落回解读的那一块`, landed.view === S.views.reading && landed.inView, JSON.stringify(landed))

    if (pass === 0) {
      await tab(page, S.views.map); await nodesDrawn(page)
      await page.locator(`.concept-node[data-id="${target}"]`).click()
      await page.waitForSelector('[data-testid=concept-panel]')
      await page.locator('.concept-actions button', { hasText: S.concepts.rename }).click()
      await page.fill('.concept-rename', RENAMED)
      await page.press('.concept-rename', 'Enter')
      await page.waitForFunction(name => document.querySelector('.concept-panel-head h3')?.textContent === name, RENAMED)
      await page.reload()
      await page.locator('.studio-topics .topic', { hasText: TOPIC }).click()
      await tab(page, S.views.map); await nodesDrawn(page)
      const kept = await page.$eval(`.concept-node[data-id="${target}"] > text`, node => node.textContent)
      check(`${tag} 改名后刷新，名字还在`, kept === RENAMED, String(kept))
      await say('RENAME-TRY')
      check(`${tag} fixture 模型再改这个名字被拒`, /名字是用户改的，AI 不能再改/.test(toolTexts.at(-1) ?? '') && (await graph()).concepts.some(node => node.id === target && node.name === RENAMED), toolTexts.at(-1)?.slice(0, 200))

      const gone = seeded.ids['循环神经网络']!
      await page.locator(`.concept-node[data-id="${gone}"]`).click()
      await page.waitForFunction(id => !!document.querySelector(`.concept-node.is-selected[data-id="${id}"]`), gone)
      await page.locator('.concept-actions button', { hasText: S.concepts.remove }).click()
      await page.locator('.ext-link-actions button', { hasText: S.concepts.removeConfirm }).click()
      await page.waitForFunction(id => !document.querySelector(`.concept-node[data-id="${id}"]`), gone)
      await say('ALIAS-TRY')
      check(`${tag} 删除节点后 fixture 模型用别名重新登记被拒`, /用户删过的名字/.test(toolTexts.at(-1) ?? '') && !(await graph()).concepts.some(node => node.name === '循环神经网络' || node.name === 'RNN'), toolTexts.at(-1)?.slice(0, 200))
    }
    check(`${tag} 无脚本错误`, !errors.length, errors.join('; ').slice(0, 200))
    await context.close()
  }
} catch (error) {
  failure = error instanceof Error ? `${error.message}\n${error.stack}` : String(error)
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
