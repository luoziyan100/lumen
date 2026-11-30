/**
 * [INPUT]: a self-contained isolated fixture service (real Controller + controllable model: answers a question, then writes section 1 of a reading with reading_write and registers its concepts with concept_write;
 *          on cue it tries to rename the person's renamed node and to add a deleted node back under its alias) and the vite dev page on PORT (default 5197, refused when taken);
 *          on cue it also writes a second topic's reading and the hippocampus bill (8 concepts, 1 introduced, 3 builds_on, 2 alike) and registers a mention under a merged node's old name; data root LUMEN_ASSERT_ROOT (default /tmp/lumen-cm3-concepts, /tmp/lumen-* only, wiped at start)
 * [OUTPUT]: browser evidence for the concept map (2026-11-29; Chromium, or `--webkit`; each run: 1440x900 light zh, 1440x900 dark zh, 1100x760 light en, 1100x760 dark zh): before any concept the map is the orrery alone, centred, with no visible text;
 *           after the fixture writes a section and registers concepts, the map opens on the bill of materials of that paper (the paper, produced only where a mention says introduced, consumed — a definition citing the paper is not enough — and external nodes as the service's graph says),
 *           the external node's frame is dashed and the conjecture line is dashed, the 「你的」 mark sits on the node the person's words sourced, every label fits its box (a long title ends in an ellipsis); every drawing gets a screenshot;
 *           「全部」 at the default zoom draws every label at ≥11px on screen (DOM: font size × the SVG's screen scale); clicking a node enters its supply chain with the panel beside it (inside the viewport, the selected node still visible);
 *           clicking a mention's paper source lands back on that reading block; in the first pass a real reading question (mouse selection in the mention's block, Enter, the reply) turns that concept 「问过」 through one reading_asks row with the block id only, and the panel shows it; the first pass renames a node (it survives a reload; the fixture model's rename is refused) and deletes one
 *           (the fixture model's re-registration under its alias is refused); v1.1: the person merges a node through the panel (search by name, itself not offered, one dialog), after a reload only the target is left
 *           with the old name among its aliases, and the fixture model's mention under the old name lands on the target; the hippocampus bill in all four sizes and modes has the paper plus 8 concepts with 8 feed, 3 builds_on and 2 alike lines,
 *           widths 1.25/2/1.5px with arrows on all but alike, which carries a ≈ at its middle; in the bill, all and the supply chain no route (sampled every 1.5px) enters a box other than its two ends;
 *           hovering 3px off a line of each kind (at a point no other line passes within 8px) and focusing one by keyboard (Alt+Tab in WebKit) show the Tips sentence for its kind and ends;
 *           rev1: each drawing in each size opens with every node whole when the drawn content fits, else the focus whole and no lopsided cut (bill screenshots at the opening, before any hover pans), and the paper's seven used lines enter ≥ 8px apart;
 *           every skin × light/dark: each kind's computed stroke equals its §1.1 token and reaches ≥ 3:1 against the stage's composited background (table written to <evidence>/[webkit-]contrast.md); no script error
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
import { listSkins } from '../../src/appearance/registry.ts'
import { DEFAULT_APPEARANCE } from '../../src/appearance/types.ts'
import { writeFile } from 'node:fs/promises'

const out = process.argv[2]
if (!out) throw new Error('evidence dir required')
const catalogs = { zh: (await import('../../src/i18n/locales/zh.ts')).zh, en: (await import('../../src/i18n/locales/en.ts')).en }
const seedLocale = locale => { if (window === window.top) localStorage.setItem('lumen:locale.v1', JSON.stringify({ version: 1, locale })) }
const seedDark = () => { if (window === window.top) localStorage.setItem('lumen:appearance.v2', JSON.stringify({ version: 1, mode: 'dark', skinId: 'yan-clear', overlay: 0, blurPx: 0, latinFont: 'source-serif', cjkFont: 'wenkai', justify: false })) }
const exe = process.env.HOME + '/Library/Caches/ms-playwright/chromium-1228/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'
const port = process.env.PORT ?? '5197'
const root = assertRoot('/tmp/lumen-cm3-concepts')
assertPortFree(port)
const useWebkit = process.argv.includes('--webkit')
const TOPIC = '注意力读书'
const PAGE_1 = ['Self-attention relates different positions of a single sequence', 'We compare against recurrent and convolutional layers']
const PAGE_2 = ['Recurrent models compute hidden states as a function of the previous state', 'The Transformer follows this overall architecture']
const OLD = ['Recurrent neural networks process a sequence one step at a time']
const USER_WORDS = '我想弄懂旋转位置编码到底转的是什么'
const HPC_TOPIC = '海马读书'
const HPC = ['认知地图', '关系结构表征', '基于结构的推断', '潜状态推断', '海马体', '眶额皮层', '表征相似性分析', '元强化学习']
const HPC_PAGES = [
  ['The cognitive map organizes knowledge of the task', 'Relational structure is represented across tasks', 'Structure-based inference generalizes to new states', 'Latent state inference tracks hidden task states'],
  ['The hippocampus is necessary for this inference', 'The orbitofrontal cortex encodes the current state', 'Representational similarity analysis compares the patterns', 'Meta reinforcement learning explains fast adaptation'],
]
const RENAMED = '自注意力机制'
const results: string[] = []
let failed = 0, failure = ''
const check = (name: string, ok: boolean, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); if (!ok) failed++ }

const seeded = { pdf: '', old: '', hpc: '', block: '', ids: {} as Record<string, string> }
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
            { concept: '自注意力', source: paper(seeded.pdf, 1, PAGE_1[0]!), blockId: seeded.block, finding: '任意两个位置之间只隔一步', introduced: true },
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
    if (text.includes('HPC-SEED')) {
      const quote = (index: number) => paper(seeded.hpc, index < 4 ? 1 : 2, HPC_PAGES[index < 4 ? 0 : 1]![index % 4]!)
      if (tools.length === 0) return call('reading_write', { itemId: seeded.hpc, title: '为什么值得读', paragraphs: [{ text: '海马体对基于结构的推断是必要的。', source: { kind: 'paper', page: 2, quote: HPC_PAGES[1]![0] } }] })
      if (tools.length === 1) return call('concept_write', {
        concepts: HPC.map((name, index) => ({ name, definition: { text: `${name}的一句定义`, source: quote(index) } })),
        mentions: HPC.map((name, index) => ({ concept: name, source: quote(index), ...(name === '基于结构的推断' ? { introduced: true } : {}) })),
        edges: [
          { from: '关系结构表征', to: '认知地图', kind: 'builds_on', sources: [quote(1)] },
          { from: '基于结构的推断', to: '关系结构表征', kind: 'builds_on', sources: [quote(2)] },
          { from: '基于结构的推断', to: '海马体', kind: 'builds_on', sources: [quote(4)] },
          { from: '认知地图', to: '元强化学习', kind: 'alike', status: 'conjecture' },
          { from: '潜状态推断', to: '基于结构的推断', kind: 'alike', sources: [quote(3)] },
        ],
      })
      return textReply('海马这篇登记好了。')
    }
    if (text.includes('MERGE-TRY') && tools.length === 0) return call('concept_write', { mentions: [{ concept: '旋转位置编码', source: paper(seeded.pdf, 1, PAGE_1[0]!) }] })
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
ensureTopic({ studio }, 'hpc', HPC_TOPIC)
seeded.hpc = (await studio.library.add({ name: 'hippocampus.pdf', title: 'Causal necessity of the hippocampus for structure-based inference', bytes: pagedPdf(HPC_PAGES), addedBy: 'you' })).item.id
studio.topics.reference('hpc', seeded.hpc)
const graph = async () => (await service.app.request('/lumen/concepts', { headers: { Authorization: `Bearer ${lock.identity}` } })).json() as Promise<{ concepts: { id: string; name: string; aliases: string[]; external: boolean; introducedIn: string[]; items: string[]; mentions: number; depth: { yours: boolean; asked: boolean } }[] }>
const say = async (content: string, topic = 'cm') => {
  await service.catalog.createSession(topic, 'fixture').catch(() => {})
  await (await service.application.session(topic, 'fixture')).sendMessage({ content })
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
const seedSkin = (state: string) => { if (window === window.top) localStorage.setItem('lumen:appearance.v2', state) }
async function open(locale: string, w: number, h: number, dark: boolean, topic = TOPIC, skin?: { skinId: string; mode: 'light' | 'dark' }) {
  const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 })
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(seedLocale, locale)
  if (skin) await page.addInitScript(seedSkin, JSON.stringify({ ...DEFAULT_APPEARANCE, ...skin }))
  else if (dark) await page.addInitScript(seedDark)
  await page.goto(`http://localhost:${port}/`)
  await page.locator('.studio-topics .topic', { hasText: topic }).click()
  return { context, page, errors }
}

const routesCross = page => page.evaluate(() => {
  const boxes = [...document.querySelectorAll<SVGGElement>('.concept-node')].map(node => {
    const at = node.transform.baseVal.consolidate()!.matrix, rect = node.querySelector<SVGRectElement>(':scope > rect')!
    return { id: node.getAttribute('data-id')!, x: at.e, y: at.f, width: rect.width.baseVal.value, height: rect.height.baseVal.value }
  })
  const hits: string[] = []
  for (const path of document.querySelectorAll<SVGPathElement>('[data-testid=concept-edge]')) {
    const ends = [path.getAttribute('data-from'), path.getAttribute('data-to')], length = path.getTotalLength()
    for (const box of boxes) {
      if (ends.includes(box.id)) continue
      for (let along = 0; along <= length; along += 1.5) {
        const at = path.getPointAtLength(along)
        if (at.x > box.x + 0.5 && at.x < box.x + box.width - 0.5 && at.y > box.y + 0.5 && at.y < box.y + box.height - 0.5) { hits.push(`${path.getAttribute('data-id')} × ${box.id}`); break }
      }
    }
  }
  return { hits, edges: document.querySelectorAll('[data-testid=concept-edge]').length }
})

const expectedTip = (S, edge: { tone: string; line: string; from: string; to: string }, names: Record<string, string>) => {
  const C = S.concepts, paperFirst = edge.from.startsWith('paper:') ? [edge.from, edge.to] : [edge.to, edge.from]
  const sentence = edge.tone === 'feeds' ? C.edgeTip[edge.from.startsWith('paper:') ? 'introduces' : 'uses'](names[paperFirst[0]!], names[paperFirst[1]!])
    : edge.tone === 'builds' ? C.edgeTip.builds_on(names[edge.to], names[edge.from]) : C.edgeTip.alike(names[edge.from], names[edge.to])
  return edge.line === 'dashed' ? `${sentence} · ${C.conjecture}` : sentence
}
const edgeData = page => page.$$eval('[data-testid=concept-edge]', paths => paths.map(path => ({ id: path.getAttribute('data-id')!, tone: path.getAttribute('data-tone')!, line: path.getAttribute('data-line')!,
  from: path.getAttribute('data-from')!, to: path.getAttribute('data-to')!, width: getComputedStyle(path).strokeWidth, marker: path.getAttribute('marker-end'),
  mark: !!path.parentElement!.querySelector('.concept-alike-mark'), tip: path.parentElement!.getAttribute('data-tip') })))
const nodeNames = page => page.$$eval('[data-testid=concept-node]', nodes => Object.fromEntries(nodes.map(node => [node.getAttribute('data-id'), node.getAttribute('aria-label')])))
const tipShown = page => page.waitForFunction(() => document.querySelector('.lumen-tip[data-shown] .kumo-tooltip-popup')?.textContent ?? false, undefined, { timeout: 3000 }).then(handle => handle.jsonValue()).catch(() => null)
async function hover(page, id: string) {
  const aim = await page.evaluate(edge => {
    const path = document.querySelector<SVGPathElement>(`[data-testid=concept-edge][data-id="${edge}"]`)!, at = path.getPointAtLength(path.getTotalLength() / 2)
    const screen = new DOMPoint(at.x, at.y).matrixTransform(path.getScreenCTM()!), stage = document.querySelector('.concept-stage')!.getBoundingClientRect()
    return { x: stage.left + stage.width / 2, y: stage.top + stage.height / 2, dx: screen.x - (stage.left + stage.width / 2), dy: screen.y - (stage.top + stage.height / 2) }
  }, id)
  await page.mouse.move(aim.x, aim.y)
  await page.mouse.wheel(aim.dx, aim.dy)
  for (let last = '', i = 0; i < 20; i++) {
    await page.waitForTimeout(150)
    const now = await page.$eval('.concept-svg > g', g => g.getAttribute('transform'))
    if (now === last) break
    last = now
  }
  const point = await page.evaluate(edge => {
    const path = document.querySelector<SVGPathElement>(`[data-testid=concept-edge][data-id="${edge}"]`)!, length = path.getTotalLength()
    const samples = (line: SVGPathElement) => { const all: DOMPoint[] = [], total = line.getTotalLength(); for (let at = 0; at <= total; at += 2) all.push(line.getPointAtLength(at)); return all }
    const others = [...document.querySelectorAll<SVGPathElement>('[data-testid=concept-edge]')].filter(line => line !== path).flatMap(samples)
    const order = Array.from({ length: 41 }, (_, index) => 0.5 + (index % 2 ? 1 : -1) * Math.ceil(index / 2) * 0.02).filter(share => share > 0.05 && share < 0.95)
    for (const share of order) {
      const at = path.getPointAtLength(length * share), ahead = path.getPointAtLength(Math.min(length, length * share + 1))
      if (others.some(other => Math.hypot(other.x - at.x, other.y - at.y) < 8)) continue
      const tx = ahead.x - at.x, ty = ahead.y - at.y, norm = Math.hypot(tx, ty) || 1
      const off = new DOMPoint(at.x - ty / norm * 3, at.y + tx / norm * 3), screen = off.matrixTransform(path.getScreenCTM()!)
      const top = document.elementFromPoint(screen.x, screen.y)
      if (top?.closest('g.concept-edge') === path.parentElement) return { x: screen.x, y: screen.y }
    }
    return null
  }, id)
  if (!point) return { text: null, why: 'no unambiguous point' }
  await rest(page)
  await page.mouse.move(point.x, point.y, { steps: 4 })
  const text = await tipShown(page)
  const why = await page.evaluate(({ x, y }) => { const at = document.elementFromPoint(x, y); return `${at?.tagName}.${at?.getAttribute('class')} in ${at?.closest('g.concept-edge')?.getAttribute('data-tip')?.slice(-30)} @${Math.round(x)},${Math.round(y)}` }, point)
  await rest(page)
  return { text, why }
}
async function rest(page) {
  const spot = await page.evaluate(() => {
    const stage = document.querySelector('.concept-stage')!.getBoundingClientRect()
    for (let y = stage.bottom - 6; y > stage.top; y -= 12) for (let x = stage.right - 6; x > stage.left; x -= 12) {
      const at = document.elementFromPoint(x, y)
      if (at && !at.closest('[title], [data-tip], .concept-node')) return { x, y }
    }
    return { x: stage.left + 2, y: stage.bottom - 2 }
  })
  await page.mouse.move(spot.x, spot.y)
  await page.waitForFunction(() => !document.querySelector('.lumen-tip'), undefined, { timeout: 3000 }).catch(() => {})
  await page.waitForTimeout(450)
}

const opening = (page, focus: string | null) => page.evaluate(focus => {
  const stage = document.querySelector('.concept-stage')!.getBoundingClientRect()
  const cover = [document.querySelector('.concept-drawings'), getComputedStyle(document.querySelector('.concept-panel') ?? document.body).position === 'absolute' ? document.querySelector('.concept-panel') : null]
    .filter(Boolean).map(element => element!.getBoundingClientRect())
  const nodes = [...document.querySelectorAll<SVGGElement>('.concept-node')].map(node => { const box = node.querySelector(':scope > rect')!.getBoundingClientRect(); return { id: node.getAttribute('data-id')!, label: node.getAttribute('aria-label')!, box } })
  const parts = [...nodes.map(node => node.box), ...[...document.querySelectorAll('[data-testid=concept-edge]')].map(path => path.getBoundingClientRect())]
  const content = { left: Math.min(...parts.map(b => b.left)), right: Math.max(...parts.map(b => b.right)), top: Math.min(...parts.map(b => b.top)), bottom: Math.max(...parts.map(b => b.bottom)) }
  const overlaps = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
  const whole = (b: DOMRect) => b.left >= stage.left - 0.5 && b.right <= stage.right + 0.5 && b.top >= stage.top - 0.5 && b.bottom <= stage.bottom + 0.5 && !cover.some(c => overlaps(b, c))
  const cut = nodes.filter(node => !whole(node.box))
  const fits = content.right - content.left <= stage.width && content.bottom - content.top <= stage.height
  const gap = { left: content.left - stage.left, right: stage.right - content.right }
  const cutLeft = cut.some(node => node.box.left < stage.left - 0.5), cutRight = cut.some(node => node.box.right > stage.right + 0.5)
  const lopsided = (gap.left > stage.width * 0.15 && cutRight) || (gap.right > stage.width * 0.15 && cutLeft)
  const anchor = focus ? nodes.find(node => node.id === focus) : null
  const ok = fits ? cut.length === 0 : !lopsided && (!anchor || whole(anchor.box))
  const r = (v: number) => Math.round(v)
  return { ok, fits, stage: [r(stage.width), r(stage.height)], content: [r(content.right - content.left), r(content.bottom - content.top)], gap: [r(gap.left), r(gap.right)], cut: cut.map(node => node.label), focus: anchor?.label ?? null }
}, focus)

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
    const expected = Object.fromEntries(now.concepts.map(node => [node.id, node.external ? 'external' : node.introducedIn.includes(seeded.pdf) ? 'produced' : 'consumed']))
    const drawn = await page.$$eval('[data-testid=concept-node]', nodes => Object.fromEntries(nodes.map(node => [node.getAttribute('data-id'), node.getAttribute('data-role')])))
    check(`${tag} 提出只看 introduced：自注意力是提出的，定义出处同是这篇但没标 introduced 的旋转位置编码是用到的`, drawn[seeded.ids['自注意力']!] === 'produced' && drawn[seeded.ids['旋转位置编码']!] === 'consumed', JSON.stringify(drawn))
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
    const bomOpen = await opening(page, `paper:${seeded.pdf}`)
    check(`${tag} 物料清单开局每个节点完整可见（或焦点可见且不偏一侧）`, bomOpen.ok, JSON.stringify(bomOpen))
    await page.screenshot({ path: shot('bom') })

    await page.locator('.concept-drawings [role=tab]', { hasText: S.concepts.drawing.all }).click()
    await drawingIs(page, 'all'); await nodesDrawn(page)
    await page.waitForTimeout(200)
    const allOpen = await opening(page, null)
    check(`${tag} 「全部」开局每个节点完整可见（或不偏一侧）`, allOpen.ok, JSON.stringify(allOpen))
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

  {
    const S = catalogs.zh.studio, tag = `${prefix}merge zh 1440 light`
    const { context, page, errors } = await open('zh', 1440, 900, false)
    await page.waitForSelector('.reading-section')
    await tab(page, S.views.map); await drawingIs(page, 'bom'); await nodesDrawn(page)
    const into = seeded.ids['自注意力']!, gone = seeded.ids['旋转位置编码']!
    const before = (await graph()).concepts.find(node => node.id === into)!
    await page.locator(`.concept-node[data-id="${gone}"]`).click()
    await page.waitForFunction(id => !!document.querySelector(`.concept-node.is-selected[data-id="${id}"]`), gone)
    await page.locator('.concept-actions button', { hasText: S.concepts.merge }).click()
    await page.fill('.concept-merge input', '自注意')
    await page.waitForSelector('.concept-merge-match')
    const offered = await page.$$eval('.concept-merge-match > span:first-child', spans => spans.map(span => span.textContent))
    check(`${tag} 按名字搜出目标，不列自己`, offered.includes(RENAMED) && !offered.includes('旋转位置编码'), JSON.stringify(offered))
    await page.locator('.concept-merge-match', { hasText: RENAMED }).click()
    await page.waitForSelector('.ext-link-modal')
    const dialog = await page.$eval('.ext-link-modal', node => node.textContent)
    await page.locator('.ext-link-actions button', { hasText: S.concepts.mergeConfirm }).click()
    await page.waitForFunction(id => !document.querySelector(`.concept-node[data-id="${id}"]`), gone)
    await page.screenshot({ path: `${out}/${prefix}merge-after.png` })
    await page.reload()
    await page.locator('.studio-topics .topic', { hasText: TOPIC }).click()
    await tab(page, S.views.map); await nodesDrawn(page)
    await page.locator(`.concept-node[data-id="${into}"]`).click()
    await page.waitForSelector('[data-testid=concept-panel] .concept-aliases')
    const after = await page.evaluate(([a, b]) => ({ gone: !document.querySelector(`.concept-node[data-id="${b}"]`), kept: !!document.querySelector(`.concept-node[data-id="${a}"]`),
      aliases: document.querySelector('[data-testid=concept-panel] .concept-aliases')?.textContent ?? '' }), [into, gone])
    check(`${tag} 确认一次后合并；刷新后只剩目标，旧名和它的别名在目标的别名里`, dialog!.includes('旋转位置编码') && after.gone && after.kept && after.aliases.includes('旋转位置编码') && after.aliases.includes('RoPE'), JSON.stringify({ dialog, ...after }))
    const merged = (await graph()).concepts
    check(`${tag} 服务端只剩目标：名字归用户，出现并到目标上`, !merged.some(node => node.id === gone) && merged.find(node => node.id === into)!.mentions === before.mentions + 1, JSON.stringify(merged.map(node => [node.name, node.mentions])))
    await say('MERGE-TRY')
    const landed = (await graph()).concepts
    check(`${tag} fixture 模型用被并节点的旧名登记，落到目标上`, /"mentions":\["m/.test(toolTexts.at(-1) ?? '') && landed.length === merged.length && landed.find(node => node.id === into)!.mentions === before.mentions + 2, toolTexts.at(-1)?.slice(0, 200))
    check(`${tag} 无脚本错误`, !errors.length, errors.join('; ').slice(0, 200))
    await context.close()
  }

  await say('HPC-SEED', 'hpc')
  const hpcGraph = (await graph()).concepts.filter(node => node.items.includes(seeded.hpc))
  check(`${prefix}海马 fixture 登记了 8 个概念`, hpcGraph.length === 8, toolTexts.at(-1)?.slice(0, 300))
  for (const [locale, w, h, dark] of matrix) {
    const S = catalogs[locale].studio, tag = `${prefix}hpc ${locale} ${w} ${dark ? 'dark' : 'light'}`, shot = (n: string) => `${out}/${prefix}hpc-${locale}-${w}-${dark ? 'dark' : 'light'}-${n}.png`
    const { context, page, errors } = await open(locale, w, h, dark, HPC_TOPIC)
    await page.waitForSelector('.reading-section')
    await tab(page, S.views.map); await drawingIs(page, 'bom'); await nodesDrawn(page)
    await page.waitForTimeout(200)
    const bomOpen = await opening(page, `paper:${seeded.hpc}`)
    check(`${tag} 物料清单开局：内容放得下时每个节点完整可见；放不下时焦点可见，不会一侧留白超过 15% 另一侧切掉节点`, bomOpen.ok, JSON.stringify(bomOpen))
    await page.screenshot({ path: shot('bom') })
    const edges = await edgeData(page), names = await nodeNames(page)
    const count = (tone: string) => edges.filter(edge => edge.tone === tone).length
    const roles = await page.$$eval('[data-testid=concept-node]', nodes => nodes.map(node => node.getAttribute('data-role')))
    check(`${tag} 海马物料清单：论文 + 8 个概念（1 个提出、7 个用到），8 条用到/提出、3 条 builds_on、2 条 alike`, roles.length === 9 && roles.filter(role => role === 'produced').length === 1 && count('feeds') === 8 && count('builds') === 3 && count('alike') === 2,
      JSON.stringify({ roles, feeds: count('feeds'), builds: count('builds'), alike: count('alike') }))
    const widths = Object.fromEntries(['feeds', 'builds', 'alike'].map(tone => [tone, [...new Set(edges.filter(edge => edge.tone === tone).map(edge => edge.width))]]))
    check(`${tag} 线宽与端头：用到/提出 1.25px 有箭头，builds_on 2px 有箭头，alike 1.5px 无箭头、中点一个 ≈`, JSON.stringify(widths) === JSON.stringify({ feeds: ['1.25px'], builds: ['2px'], alike: ['1.5px'] })
      && edges.every(edge => edge.tone === 'alike' ? !edge.marker && edge.mark : !!edge.marker && !edge.mark), JSON.stringify({ widths, markers: edges.map(edge => [edge.tone, edge.marker, edge.mark]) }))
    const entries = await page.$$eval('[data-testid=concept-edge][data-tone=feeds]', paths => paths.filter(path => path.getAttribute('data-to')!.startsWith('paper:')).map(path => { const end = path.getPointAtLength(path.getTotalLength()); return new DOMPoint(end.x, end.y).matrixTransform(path.getScreenCTM()!).y }).sort((a, b) => a - b))
    const entryGaps = entries.slice(1).map((y, index) => Math.round((y - entries[index]!) * 10) / 10)
    check(`${tag} 论文入口：7 条用到线的端点两两相距 ≥ 8px`, entries.length === 7 && entryGaps.every(gap => gap >= 8), JSON.stringify(entryGaps))
    const bomCross = await routesCross(page)
    check(`${tag} 物料清单：每条线都不进入不在它两端的节点框`, bomCross.edges === 13 && bomCross.hits.length === 0, JSON.stringify(bomCross))
    for (const tone of ['feeds', 'builds', 'alike']) {
      const edge = edges.find(item => item.tone === tone)!
      const { text, why } = await hover(page, edge.id)
      check(`${tag} 悬停一条 ${tone} 线（偏 3px 也算）出提示，文字与种类和两端一致`, text === expectedTip(S, edge, names) && text === edge.tip, JSON.stringify({ text, expected: expectedTip(S, edge, names), why }))
    }
    await page.locator('.concept-drawings [role=tab][aria-selected=true]').focus()
    let focused: { tip: string | null; id: string | null } | null = null
    for (let i = 0; i < 12 && !focused?.tip; i++) {
      await page.keyboard.press(useWebkit ? 'Alt+Tab' : 'Tab')
      focused = await page.evaluate(() => { const at = document.activeElement; return at?.matches('g.concept-edge') ? { tip: at.getAttribute('data-tip'), id: at.querySelector('[data-testid=concept-edge]')!.getAttribute('data-id') } : null })
    }
    const keyed = focused ? await tipShown(page) : null
    check(`${tag} 键盘聚焦一条线，出同一句提示`, !!focused?.tip && keyed === focused.tip && keyed === expectedTip(S, edges.find(edge => edge.id === focused!.id)!, names), JSON.stringify({ focused, keyed }))
    await page.keyboard.press('Escape')
    await rest(page)
    for (const drawing of ['all', 'chain'] as const) {
      if (drawing === 'all') await page.locator('.concept-drawings [role=tab]', { hasText: S.concepts.drawing.all }).click()
      else await page.locator(`.concept-node[aria-label="基于结构的推断"]`).click()
      await drawingIs(page, drawing); await nodesDrawn(page); await page.waitForTimeout(200)
      const opened = await opening(page, drawing === 'chain' ? hpcGraph.find(node => node.name === '基于结构的推断')!.id : null)
      check(`${tag} ${drawing}开局：内容放得下时每个节点完整可见；放不下时焦点可见，不会一侧留白超过 15% 另一侧切掉节点`, opened.ok, JSON.stringify(opened))
      const crossed = await routesCross(page)
      check(`${tag} ${drawing}：每条线都不进入不在它两端的节点框`, crossed.edges > 0 && crossed.hits.length === 0, JSON.stringify(crossed))
      await page.screenshot({ path: shot(drawing) })
    }
    check(`${tag} 无脚本错误`, !errors.length, errors.join('; ').slice(0, 200))
    await context.close()
  }

  const table: string[] = []
  for (const skin of listSkins()) for (const mode of ['light', 'dark'] as const) {
    const tag = `${prefix}contrast ${skin.id} ${mode}`
    const { context, page, errors } = await open('zh', 1440, 900, false, HPC_TOPIC, { skinId: skin.id, mode })
    await page.waitForSelector('.reading-section')
    await tab(page, catalogs.zh.studio.views.map); await drawingIs(page, 'bom'); await nodesDrawn(page)
    const measured = await page.evaluate(() => {
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1
      const pen = canvas.getContext('2d', { willReadFrequently: true })!
      const rgba = (color: string) => { pen.clearRect(0, 0, 1, 1); pen.fillStyle = '#000'; pen.fillStyle = color; pen.fillRect(0, 0, 1, 1); const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data; return [r!, g!, b!, a! / 255] }
      const over = (top: number[], under: number[]) => [0, 1, 2].map(i => top[i]! * top[3]! + under[i]! * (1 - top[3]!)).concat(1)
      const lum = (c: number[]) => { const l = c.slice(0, 3).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * l[0]! + 0.7152 * l[1]! + 0.0722 * l[2]! }
      const ratio = (a: number[], b: number[]) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
      const stage = document.querySelector('.concept-stage')!
      const layers: number[][] = []
      for (let at: Element | null = stage; at; at = at.parentElement) { const c = rgba(getComputedStyle(at).backgroundColor); if (c[3]! > 0) layers.push(c); if (c[3] === 1) break }
      const probe = document.createElement('i'); stage.append(probe)
      const token = (value: string) => { probe.style.color = value; return rgba(getComputedStyle(probe).color) }
      const base = token('var(--surface-base)')
      let behind = layers.at(-1)?.[3] === 1 ? layers.at(-1)! : over(layers.at(-1) ?? [0, 0, 0, 0], base)
      for (const layer of layers.slice(0, -1).reverse()) behind = over(layer, behind)
      const elevated = token('var(--surface-elevated)')
      const wanted = { feeds: 'var(--text-muted)', builds: 'var(--accent-ink, var(--accent))', alike: 'var(--warning)' }
      const rows = Object.fromEntries(Object.entries(wanted).map(([tone, value]) => {
        const path = document.querySelector(`[data-testid=concept-edge][data-tone=${tone}]`)!
        const drawn = rgba(getComputedStyle(path).stroke), expected = token(value)
        return [tone, { same: drawn.join() === expected.join(), drawn: drawn.join(','), stage: Number(ratio(over(drawn, behind), behind).toFixed(2)), elevated: Number(ratio(over(drawn, over(elevated, base)), over(elevated, base)).toFixed(2)) }]
      }))
      probe.remove()
      return { material: document.documentElement.dataset.material ?? '', scheme: getComputedStyle(document.documentElement).colorScheme, behind: behind.map(Math.round).join(','), rows }
    })
    const r = measured.rows as Record<string, { same: boolean; drawn: string; stage: number; elevated: number }>
    table.push(`| ${skin.id} | ${mode} | ${measured.material} | rgb(${measured.behind}) | ${r.feeds!.stage} (${r.feeds!.elevated}) | ${r.builds!.stage} (${r.builds!.elevated}) | ${r.alike!.stage} (${r.alike!.elevated}) |`)
    check(`${tag}：三种线的计算色等于 §1.1 的 token，对画布背景都 ≥ 3:1 — 用到 ${r.feeds!.stage}、builds_on ${r.builds!.stage}、alike ${r.alike!.stage}`,
      Object.values(r).every(row => row.same && row.stage >= 3), JSON.stringify(measured))
    check(`${tag} 无脚本错误`, !errors.length, errors.join('; ').slice(0, 200))
    await context.close()
  }
  await writeFile(`${out}/${prefix}contrast.md`, ['| 皮肤 | 明暗 | 材质 | 画布背景 | 用到/提出 --text-muted | builds_on --accent-ink | alike --warning |', '|---|---|---|---|---|---|---|', ...table,
    '', '数值是线色对画布实际背景（.concept-stage 向上逐层合成的背景色）的对比度；括号里是对 --surface-elevated 的对比度（管理者的计算口径）。'].join('\n'))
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
