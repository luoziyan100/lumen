/**
 * [INPUT]: an explicit /tmp/lumen-el-* data root; the real mastra-service (createHttpService, service lock, discovery) with only the provider network replaced; test fixtures (pagedPdf, ensureTopic)
 * [OUTPUT]: a running isolated service whose discovery the desktop shell reads, seeded with one topic that fills every view: a two-section reading with a widget,
 *           a concept map (8 concepts, builds_on and alike), a board sheet drawn by the AI, two takeaways; a message containing WIDGET gets write_file preview.html, then a reply
 *           with a show-widget fence and a link to preview.html (the conversation widget and the workspace HTML preview for assert-shell's frame walk); prints `ready <port>` and stops on SIGTERM
 * [POS]: the data both shells (Electron and the Tauri baseline) open for the side-by-side screenshots and the packaged-app assertions; never reads a formal root
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { serve } from '@hono/node-server'
import { mkdir, rm } from 'node:fs/promises'
import { createHttpService, DESKTOP_ORIGINS } from '../../../mastra-service/src/server.ts'
import { acquireServiceLock } from '../../../mastra-service/src/deployment/lock.ts'
import { publishDiscovery, removeDiscovery } from '../../../mastra-service/src/deployment/discovery.ts'
import { fixtureProvider, textReply, toolReply } from '../../../mastra-service/tests/provider-fixture.ts'
import { pagedPdf } from '../../../mastra-service/tests/studio/library-fixtures.ts'
import { ensureTopic } from '../../../mastra-service/tests/topic-fixture.ts'

const root = process.argv[2]
if (!root?.startsWith('/tmp/lumen-el-')) throw new Error('explicit /tmp/lumen-el-* root required')
await rm(root, { recursive: true, force: true })
await mkdir(root, { recursive: true, mode: 0o700 })

const CONCEPTS = ['认知地图', '关系结构表征', '基于结构的推断', '潜状态推断', '海马体', '眶额皮层', '表征相似性分析', '元强化学习']
const PAGES = [
  ['The cognitive map organizes knowledge of the task', 'Relational structure is represented across tasks', 'Structure-based inference generalizes to new states', 'Latent state inference tracks hidden task states'],
  ['The hippocampus is necessary for this inference', 'The orbitofrontal cortex encodes the current state', 'Representational similarity analysis compares the patterns', 'Meta reinforcement learning explains fast adaptation'],
]
const WIDGET = `<div style="padding:14px 16px;font-family:system-ui,sans-serif;background:#fcfbf8"><strong id="v">3</strong>
<input id="g" type="range" min="1" max="10" value="3" style="width:60%"/>
<script>document.getElementById('g').addEventListener('input',function(e){document.getElementById('v').textContent=e.target.value})</script></div>`

const PREVIEW = '<p id="p">preview</p><script>document.getElementById(\'p\').dataset.ready=\'1\'</script>'
const CHAT_WIDGET = JSON.stringify({ title: '对话小实验', widget_code: '<div id="c">chat</div><script>document.getElementById(\'c\').dataset.ready=\'1\'</script>' })

let item = '', calls = 0
const quote = (i: number) => ({ kind: 'paper', itemId: item, page: i < 4 ? 1 : 2, quote: PAGES[i < 4 ? 0 : 1]![i % 4]! })
const model = fixtureProvider(async request => {
  const index = request.messages.map(m => m.role).lastIndexOf('user')
  const done = request.messages.slice(index).filter(m => m.role === 'tool')
  const call = (name: string, args: unknown) => toolReply(name, args, `seed-${++calls}`)
  if (JSON.stringify(request.messages[index]).includes('WIDGET')) {
    return done.length === 0 ? call('write_file', { path: 'preview.html', content: PREVIEW }) : textReply(`看这个：\n\n\`\`\`show-widget\n${CHAT_WIDGET}\n\`\`\`\n\n[预览](preview.html)`)
  }
  if (done.length === 0) return call('concept_write', {
    concepts: CONCEPTS.map((name, i) => ({ name, definition: { text: `${name}的一句定义`, source: quote(i) } })),
    mentions: CONCEPTS.map((name, i) => ({ concept: name, source: quote(i), ...(name === '基于结构的推断' ? { introduced: true } : {}) })),
    edges: [
      { from: '关系结构表征', to: '认知地图', kind: 'builds_on', sources: [quote(1)] },
      { from: '基于结构的推断', to: '关系结构表征', kind: 'builds_on', sources: [quote(2)] },
      { from: '基于结构的推断', to: '海马体', kind: 'builds_on', sources: [quote(4)] },
      { from: '认知地图', to: '元强化学习', kind: 'alike', status: 'conjecture' },
      { from: '潜状态推断', to: '基于结构的推断', kind: 'alike', sources: [quote(3)] },
    ],
  })
  if (done.length === 1) return call('board_view', {})
  if (done.length === 2) return call('board_draw', { title: '推断的来路', elements: [
    { type: 'rectangle', id: 'map', x: 80, y: 80, width: 200, height: 80, label: { text: '认知地图' } },
    { type: 'ellipse', id: 'infer', x: 420, y: 220, width: 220, height: 90, label: { text: '基于结构的推断' } },
    { type: 'arrow', id: 'link', x: 0, y: 0, start: { id: 'map' }, end: { id: 'infer' } },
  ] })
  return textReply('好了。')
})

const lock = acquireServiceLock(root)
const service = await createHttpService({ dataRoot: root, token: lock.identity, exclusiveStartup: true, allowedOrigins: [...DESKTOP_ORIGINS, 'http://localhost:5180'],
  model: { baseURL: 'https://fixture.invalid/v1', apiKey: 'fixture', model: 'test', fetch: model.fetch } })
const studio = service.application.studio
ensureTopic({ studio }, 'hpc', '海马与认知地图')
item = (await studio.library.add({ name: 'hippocampus.pdf', title: 'Causal necessity of the hippocampus for structure-based inference', bytes: pagedPdf(PAGES), addedBy: 'you' })).item.id
studio.topics.reference('hpc', item)
studio.readings.write('hpc', item, { title: '为什么值得读', paragraphs: [
  { text: '海马体对基于结构的推断是必要的：损伤之后，动物还能学会单个联系，却不能把学过的结构推到新状态上。', source: { kind: 'paper', page: 2, quote: PAGES[1]![0]! } },
  { kind: 'widget', title: '结构推断的增益', html: WIDGET, caption: '拖动滑块', source: { kind: 'inference' } },
  { text: '这一节先说清楚论文要证明什么，再看它用哪几种证据。', source: { kind: 'inference' } },
] }, { threadId: null, runId: null })
studio.readings.write('hpc', item, { title: '核心主张', paragraphs: [
  { text: '认知地图把任务的知识组织成关系结构，推断沿着结构走，而不是沿着单个联系走。', source: { kind: 'paper', page: 1, quote: PAGES[0]![0]! } },
] }, { threadId: null, runId: null })
await service.catalog.createSession('hpc', 'seed')
await (await service.application.session('hpc', 'seed')).sendMessage({ content: 'SEED' })
studio.sediment.create('hpc', { text: '推断沿着结构走，不沿着单个联系走。', origin: 'typed' })
studio.sediment.create('hpc', { text: '海马损伤后单个联系还在，结构推广没了。', origin: 'typed' })

const network = serve({ hostname: '127.0.0.1', port: 0, fetch: request => service.app.fetch(request) })
if (!network.listening) await new Promise<void>(resolve => network.once('listening', resolve))
const address = network.address()
if (!address || typeof address === 'string') throw new Error('no address')
await publishDiscovery(lock, `http://127.0.0.1:${address.port}`)
process.stdout.write(`ready ${address.port}\n`)
async function close() { network.close(); await service.close(); await removeDiscovery(lock); lock.release(); process.exit(0) }
process.once('SIGTERM', () => { void close() }); process.once('SIGINT', () => { void close() })
