/**
 * [INPUT]: an explicit /tmp/lumen-el-* data root; the real mastra-service (createHttpService, service lock, discovery) with only the provider network replaced;
 *          visual-fixture-page's ring page and data script, visual-loop-pages' STUCK_PAGES; test fixtures (pagedPdf, ensureTopic)
 * [OUTPUT]: a running isolated service the desktop shell discovers, seeded with the topic 「圆上的点」, its circle paper and a reading; the fixture model answers
 *           「PAGE:<name>」 with run_code and visual_write (names ok* write the ring page, stuck* the fib(60) page), so a write in the app's own conversation reaches the view
 *           the way a model's would; stdin commands (one at a time): PAGE <name> writes from a server-side session and answers `wrote <version>`; prints `ready <version>`; stops on SIGTERM
 * [POS]: the data behind assert-visual.mts; desktop-fixture.ts stays the data of the shell and screenshot asserts. Never reads a formal root
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { serve } from '@hono/node-server'
import { mkdir, rm } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { createHttpService, DESKTOP_ORIGINS } from '../../../mastra-service/src/server.ts'
import { acquireServiceLock } from '../../../mastra-service/src/deployment/lock.ts'
import { publishDiscovery, removeDiscovery } from '../../../mastra-service/src/deployment/discovery.ts'
import { fixtureProvider, textReply, toolReply } from '../../../mastra-service/tests/provider-fixture.ts'
import { pagedPdf } from '../../../mastra-service/tests/studio/library-fixtures.ts'
import { ensureTopic } from '../../../mastra-service/tests/topic-fixture.ts'
import { RING_ANSWERS, RING_DATA, RING_PAGE, RING_QUOTE } from '../sprite/visual-fixture-page.ts'
import { STUCK_PAGES } from '../sprite/visual-loop-pages.ts'

const root = process.argv[2]
if (!root?.startsWith('/tmp/lumen-el-')) throw new Error('explicit /tmp/lumen-el-* root required')
const TOPIC = '圆上的点'
const TOPIC_ID = 'ring'
const pageFor = (name: string) => name.startsWith('stuck') ? STUCK_PAGES.load.html : name.startsWith('ok') ? RING_PAGE : undefined

await rm(root, { recursive: true, force: true })
await mkdir(root, { recursive: true, mode: 0o700 })
let paper = '', calls = 0
const call = (name: string, args: unknown) => toolReply(name, args, `call-${++calls}`)
const model = fixtureProvider(async request => {
  const index = request.messages.map(message => message.role).lastIndexOf('user')
  const name = /PAGE:(\w+)/.exec(JSON.stringify(request.messages[index]))?.[1]
  const tools = request.messages.slice(index).filter(message => message.role === 'tool')
  const html = name ? pageFor(name) : undefined
  if (!name || !html) return textReply('好的。')
  if (tools.length === 0) return call('run_code', { language: 'node', code: RING_DATA })
  if (tools.length === 1) {
    const run = JSON.parse(String(tools[0]!.content)).runPath
    return call('visual_write', { itemId: paper, title: `圆上的点（${name}）`, html, files: [{ path: 'out/ring.json', run }], sealedFiles: [{ path: 'sealed/pick.json', run }], answers: RING_ANSWERS })
  }
  if (!String(tools[1]!.content).includes('"version"')) throw new Error(`visual_write refused ${name}: ${String(tools[1]!.content).slice(0, 300)}`)
  return textReply('写好了。')
})
const lock = acquireServiceLock(root)
const service = await createHttpService({ dataRoot: root, token: lock.identity, exclusiveStartup: true, allowedOrigins: [...DESKTOP_ORIGINS],
  model: { baseURL: 'https://fixture.invalid/v1', apiKey: 'fixture', model: 'test', fetch: model.fetch } })
const studio = service.application.studio
ensureTopic({ studio }, TOPIC_ID, TOPIC)
paper = (await studio.library.add({ name: 'circle.pdf', title: 'Points on a circle', bytes: pagedPdf([[RING_QUOTE, 'The height of the point is the sine of the angle']]), addedBy: 'you' })).item.id
studio.topics.reference(TOPIC_ID, paper)
studio.readings.write(TOPIC_ID, paper, { title: '圆上的点', paragraphs: [{ text: '点沿着圆转，高度是角度的正弦。', source: { kind: 'paper', page: 1, quote: RING_QUOTE } }] }, { threadId: null, runId: null })
const shown = () => (studio.db.prepare('SELECT version FROM visuals').get() as { version: number } | undefined)?.version ?? 0
async function write(name: string) {
  const taskId = `w${++calls}`
  await service.catalog.createSession(TOPIC_ID, taskId)
  await (await service.application.session(TOPIC_ID, taskId)).sendMessage({ content: `PAGE:${name}` })
  return shown()
}
await write('ok0')

const network = serve({ hostname: '127.0.0.1', port: 0, fetch: request => service.app.fetch(request) })
if (!network.listening) await new Promise<void>(resolve => network.once('listening', resolve))
const address = network.address()
if (!address || typeof address === 'string') throw new Error('no address')
await publishDiscovery(lock, `http://127.0.0.1:${address.port}`)
process.stdout.write(`ready ${shown()}\n`)

let queue: Promise<void> = Promise.resolve()
createInterface({ input: process.stdin }).on('line', line => {
  const [command, arg] = line.trim().split(/\s+/)
  queue = queue.then(async () => { if (command === 'PAGE' && arg) process.stdout.write(`wrote ${await write(arg)}\n`) }).catch(error => { process.stdout.write(`error ${String(error)}\n`) })
})
async function close() { network.close(); await service.close(); await removeDiscovery(lock); lock.release(); process.exit(0) }
process.once('SIGTERM', () => { void close() }); process.once('SIGINT', () => { void close() })
