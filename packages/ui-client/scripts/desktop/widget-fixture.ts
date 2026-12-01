/**
 * [INPUT]: an explicit /tmp/lumen-el-* data root; the real mastra-service (createHttpService, service lock, discovery) with only the provider network replaced; test fixtures (pagedPdf, ensureTopic)
 * [OUTPUT]: a running isolated service the desktop shell discovers, seeded with three topics of reading widgets: 「卡住的小实验」 (a fib(60) widget first, two working ones, a fourth that waits for 「打开」),
 *           「十个小实验」 (ten working widgets, five to a section: a section holds at most eight paragraphs) and 「报错的小实验」 (one widget whose script throws on its fourth line); every working widget marks #ok with data-ready=1; prints `ready <port>`, stops on SIGTERM
 * [POS]: the data behind assert-widget.mts; desktop-fixture.ts stays the data of the shell and screenshot asserts. Never reads a formal root
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { serve } from '@hono/node-server'
import { mkdir, rm } from 'node:fs/promises'
import { createHttpService, DESKTOP_ORIGINS } from '../../../mastra-service/src/server.ts'
import { acquireServiceLock } from '../../../mastra-service/src/deployment/lock.ts'
import { publishDiscovery, removeDiscovery } from '../../../mastra-service/src/deployment/discovery.ts'
import { fixtureProvider, textReply } from '../../../mastra-service/tests/provider-fixture.ts'
import { pagedPdf } from '../../../mastra-service/tests/studio/library-fixtures.ts'
import { ensureTopic } from '../../../mastra-service/tests/topic-fixture.ts'

const root = process.argv[2]
if (!root?.startsWith('/tmp/lumen-el-')) throw new Error('explicit /tmp/lumen-el-* root required')
await rm(root, { recursive: true, force: true })
await mkdir(root, { recursive: true, mode: 0o700 })

const QUOTE = 'Each widget runs on its own'
const box = (label: string) => `<div id="ok" style="padding:12px 16px;font-family:system-ui,sans-serif;background:#fcfbf8">${label} <b id="v">…</b></div>`
const working = (label: string) => `${box(label)}
<script>document.getElementById('v').textContent='ready';document.getElementById('ok').dataset.ready='1'</script>`
const STUCK = `${box('fib(60)')}
<script>function fib(n){return n<2?n:fib(n-1)+fib(n-2)}document.getElementById('v').textContent=String(fib(60))</script>`
const THROWS = `${box('throws')}
<script>
var first = 1;
var second = 2;
null.boom;
</script>`
const widget = (title: string, html: string) => ({ kind: 'widget', title, html, source: { kind: 'inference' } })

const model = fixtureProvider(async () => textReply('好的。'))
const lock = acquireServiceLock(root)
const service = await createHttpService({ dataRoot: root, token: lock.identity, exclusiveStartup: true, allowedOrigins: [...DESKTOP_ORIGINS],
  model: { baseURL: 'https://fixture.invalid/v1', apiKey: 'fixture', model: 'test', fetch: model.fetch } })
const studio = service.application.studio
const paper = (await studio.library.add({ name: 'widgets.pdf', title: 'Widgets on their own', bytes: pagedPdf([[QUOTE]]), addedBy: 'you' })).item.id
const lead = { text: '每个小实验各跑各的。', source: { kind: 'paper', page: 1, quote: QUOTE } }
const topics: [string, string, unknown[]][] = [
  ['stuck', '卡住的小实验', [widget('卡住', STUCK), widget('甲', working('甲')), widget('乙', working('乙')), widget('丙', working('丙'))]],
  ['ten', '十个小实验', Array.from({ length: 10 }, (_, i) => widget(`第${i + 1}个`, working(`第${i + 1}个`)))],
  ['err', '报错的小实验', [widget('报错', THROWS)]],
]
for (const [id, name, widgets] of topics) {
  ensureTopic({ studio }, id, name)
  studio.topics.reference(id, paper)
  for (let at = 0; at < widgets.length; at += 5) {
    studio.readings.write(id, paper, { title: `${name} ${at / 5 + 1}`, paragraphs: [lead, ...widgets.slice(at, at + 5)] } as Parameters<typeof studio.readings.write>[2], { threadId: null, runId: null })
  }
}

const network = serve({ hostname: '127.0.0.1', port: 0, fetch: request => service.app.fetch(request) })
if (!network.listening) await new Promise<void>(resolve => network.once('listening', resolve))
const address = network.address()
if (!address || typeof address === 'string') throw new Error('no address')
await publishDiscovery(lock, `http://127.0.0.1:${address.port}`)
process.stdout.write(`ready ${address.port}\n`)
async function close() { network.close(); await service.close(); await removeDiscovery(lock); lock.release(); process.exit(0) }
process.once('SIGTERM', () => { void close() }); process.once('SIGINT', () => { void close() })
