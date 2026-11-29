/**
 * [INPUT]: the real HTTP service and application root, the Mastra Controller tool loop, catalog.sqlite, a deterministic model network, multi-page PDF fixtures, the stored message formats of a reading question and a half-step question
 * [OUTPUT]: evidence for the concept map (2026-11-29): concept_write stores one batch with new concepts, mentions (paper, user and AI sources, a finding, a reading block) and a builds_on edge with a stair,
 *           referring to concepts new in the same batch by name; each promise refuses once with the next step and leaves every concept table unchanged (an unreferenced material, a quote off its page,
 *           user words not in any user message or only in a question's program lines, AI words not in the pointed message, a taken name naming its node id, a tombstoned name, renaming the user's name,
 *           a builds_on cycle, a sourced edge without a source, more than 30 entries); the tools are read and edit and the main agent's only; mentions cascade with the material and the topic;
 *           the user's delete leaves tombstones in the same transaction; topicState stays byte-identical for a topic without concepts and gains only its concept section otherwise;
 *           the concept HTTP routes answer right and wrong requests and refuse without the token; POST …/ask records an accepted reading question (204, 400, 404, 401) and cascades with the material and the topic;
 *           depth (read, asked, yours) follows a reading open, a recorded question on a mention's block (a question stored only in the conversation never counts, R25) and the user's words; the concept routes never read Memory;
 *           a mention's introduced stores true, false and not said as 1, 0 and NULL and only true lists the material in introducedIn; the search route finds names and aliases as concept_view does;
 *           the user's merge moves names (aliases, concept_names, no tombstone), mentions and edges, drops the self-loop, keeps one edge of a pair and kind with the sources united, makes the name the user's,
 *           and the AI's old name then lands on the target; a merge closing a builds_on cycle (named in the refusal), into itself, into or from a missing node, or without the token changes nothing
 * [POS]: the concept map's end-to-end proof on the service side; the controllable model proves mechanism only and never stands in for real-model acceptance
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SPECIALIST_ROLES } from '../../src/agents/roles.ts'
import { toolCategory } from '../../src/permissions.ts'
import { createHttpService } from '../../src/server.ts'
import { topicState } from '../../src/studio/board-tools.ts'
import { fixtureProvider, textReply, toolReply, type ProviderRequest } from '../provider-fixture.ts'
import { ensureTopic } from '../topic-fixture.ts'
import { pagedPdf } from './library-fixtures.ts'

const PAGE_1 = ['Self-attention relates different positions of a single sequence', 'Recurrent networks compute hidden states step by step']
const PAGE_2 = ['Rotary position embedding encodes absolute position with a rotation matrix', 'Sinusoidal position encoding was used by the Transformer']
const token = 'concept-map-token-at-least-24-chars'
const headers = { Authorization: `Bearer ${token}` }
const json = { ...headers, 'Content-Type': 'application/json' }
const TABLES = ['concepts', 'concept_names', 'concept_mentions', 'concept_edges', 'concept_tombstones']

const said = (request: ProviderRequest) => {
  const lastUser = request.messages.map(message => message.role).lastIndexOf('user')
  return request.messages.slice(lastUser).some(message => message.role === 'tool')
}

async function environment() {
  const dataRoot = await mkdtemp(join(tmpdir(), 'lumen-concepts-'))
  let next: { name: string; args: unknown } | null = null, calls = 0, reply = '好'
  const fixture = fixtureProvider(request => said(request) || !next ? textReply(reply) : toolReply(next.name, next.args, `call-${++calls}`))
  const service = await createHttpService({ dataRoot, token, model: { baseURL: 'https://fixture.invalid/v1', apiKey: 'fixture', model: 'test', fetch: fixture.fetch } })
  ensureTopic(service, 'p'); ensureTopic(service, 'q')
  await service.catalog.createSession('p', 'a')
  const session = await service.application.session('p', 'a')
  const upload = async (name: string, bytes: Uint8Array<ArrayBuffer>, topicId: string) => {
    const form = new FormData()
    form.set('file', new File([bytes], name))
    form.set('topicId', topicId)
    return (await (await service.app.request('/lumen/library', { method: 'POST', headers, body: form })).json()).item.id as string
  }
  const lastTool = () => String(fixture.requests.at(-1)!.messages.filter(message => message.role === 'tool').at(-1)?.content ?? '')
  const call = async (name: string, args: unknown) => { next = { name, args }; await session.sendMessage({ content: `call ${name} ${++calls}` }); next = null; return lastTool() }
  const say = async (content: string, answer = '好') => { reply = answer; await session.sendMessage({ content }); reply = '好' }
  const db = service.application.studio.db
  const snapshot = () => Object.fromEntries(TABLES.map(table => [table, db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all()]))
  const http = (path: string, init: RequestInit = {}) => service.app.request(`/lumen${path}`, { ...init, headers: { ...json, ...init.headers } })
  const close = async () => { await service.close(); await rm(dataRoot, { recursive: true, force: true }) }
  return { service, fixture, upload, call, say, db, snapshot, http, close }
}

test('concept_write: one batch, the ten refusals, tools and audience, cascades, tombstones, topicState, HTTP and depth', { timeout: 180000 }, async () => {
  const env = await environment()
  try {
    const pdf = await env.upload('att.pdf', new Uint8Array(pagedPdf([PAGE_1, PAGE_2])), 'p')
    const foreign = await env.upload('other.pdf', new Uint8Array(pagedPdf([['Foreign topic page with a secret line']])), 'q')
    const paper = (page: number, quote: string) => ({ kind: 'paper', itemId: pdf, page, quote })
    await env.call('reading_write', { itemId: pdf, title: '为什么值得读', paragraphs: [{ text: '自注意力让位置彼此相连。', source: { kind: 'paper', page: 1, quote: PAGE_1[0] } }] })
    const second = await env.upload('two.pdf', new Uint8Array(pagedPdf([['A second paper about something else']])), 'p')
    await env.call('reading_write', { itemId: second, title: '另一篇', paragraphs: [{ text: '另一篇的一句。', source: { kind: 'paper', page: 1, quote: 'A second paper about something else' } }] })
    const reading = await (await env.http(`/topics/p/readings/${pdf}`)).json()
    const block = reading.sections[0].paragraphs[0].id as string
    const title = reading.itemTitle as string
    const baseline = { p: topicState(env.service.application.studio, 'p'), q: topicState(env.service.application.studio, 'q') }

    await env.say('旋转位置编码到底转的是什么？', 'RoPE 用位置控制旋转，内积只看相对位置。')
    await env.say(`> 半步「去掉位置编码会怎样」\n> 答案在 p.2\n— 解读《${title}》· 1. 为什么值得读（段 ${block}）\n\n这是什么`)

    const written = await env.call('concept_write', {
      concepts: [
        { name: '自注意力', aliases: ['self-attention'], definition: { text: '同一序列里各位置彼此关联', source: paper(1, PAGE_1[0]!) } },
        { name: '循环神经网络', aliases: ['RNN'], definition: { text: '按位置逐步算隐状态', source: paper(1, PAGE_1[1]!) } },
        { name: '旋转位置编码', aliases: ['RoPE'], definition: { text: '用旋转矩阵编码绝对位置', source: paper(2, PAGE_2[0]!) } },
      ],
      mentions: [
        { concept: '自注意力', source: paper(1, PAGE_1[0]!), blockId: block, finding: '位置之间只隔一步' },
        { concept: 'RoPE', source: { kind: 'user', quote: '旋转位置编码到底转的是什么' } },
        { concept: 'rope', source: { kind: 'ai', quote: 'RoPE 用位置控制旋转' } },
      ],
      edges: [
        { from: '旋转位置编码', to: '自注意力', kind: 'builds_on', sources: [paper(2, PAGE_2[0]!)],
          step: { who: 'Su 等', year: 2021, added: '把位置写成旋转', ref: paper(2, PAGE_2[0]!), at: paper(2, PAGE_2[0]!) } },
        { from: '自注意力', to: '循环神经网络', kind: 'alike', status: 'conjecture' },
      ],
    })
    assert.match(written, /"created":true/, written)
    const ids = Object.fromEntries((env.db.prepare('SELECT id, name FROM concepts').all()).map(row => [String(row.name), String(row.id)]))
    assert.deepEqual(Object.keys(ids).sort(), ['循环神经网络', '旋转位置编码', '自注意力'].sort())
    const sources = env.db.prepare('SELECT source, block_id, finding FROM concept_mentions ORDER BY created_at, rowid').all().map(row => ({ ...JSON.parse(String(row.source)), block: row.block_id, finding: row.finding }))
    assert.equal(sources[0]!.block, block)
    assert.equal(sources[0]!.finding, '位置之间只隔一步')
    assert.equal(sources[1]!.kind, 'user')
    assert.ok(sources[1]!.messageId && sources[1]!.threadId === 'p:a', 'the service binds the user message')
    assert.equal(sources[2]!.kind, 'ai')
    const stair = JSON.parse(String(env.db.prepare(`SELECT step FROM concept_edges WHERE kind = 'builds_on'`).get()!.step))
    assert.equal(stair.who, 'Su 等')
    assert.equal(stair.ref.page, 2)

    const kept = env.snapshot()
    const many = Array.from({ length: 31 }, () => ({ concept: '自注意力', source: paper(1, PAGE_1[0]!) }))
    const refusals: [unknown, RegExp][] = [
      [{ mentions: [{ concept: '自注意力', source: { kind: 'paper', itemId: foreign, page: 1, quote: 'Foreign topic page with a secret line' } }] }, /不在这个主题的引用清单里.*list_materials/],
      [{ mentions: [{ concept: '自注意力', source: paper(2, PAGE_1[0]!) }] }, /不在第 2 页上.*read_material/],
      [{ mentions: [{ concept: '自注意力', source: { kind: 'user', quote: '这句话用户从来没说过' } }] }, /不在这个主题任何一条用户消息里.*照用户原话/],
      [{ mentions: [{ concept: '自注意力', source: { kind: 'user', quote: '答案在 p.2' } }] }, /不在这个主题任何一条用户消息里.*程序写的/],
      [{ mentions: [{ concept: 'RoPE', source: { kind: 'ai', quote: 'RoPE 用位置控制旋转', messageId: 'not-that-message' } }] }, /不在消息 not-that-message 里/],
      [{ concepts: [{ name: 'Self-Attention', definition: { text: '重复', source: paper(1, PAGE_1[0]!) } }] }, new RegExp(`已经是节点 ${ids['自注意力']}「自注意力」.*concept: "${ids['自注意力']}"`)],
      [{ edges: [{ from: '自注意力', to: '旋转位置编码', kind: 'builds_on', status: 'conjecture' }] }, /会成环.*方向反了就对调/],
      [{ edges: [{ from: '自注意力', to: '循环神经网络', kind: 'builds_on', status: 'sourced' }] }, /至少要一条出处.*conjecture/],
      [{ mentions: many }, /每批最多 30 条.*拆成几批/],
    ]
    for (const [args, refusal] of refusals) {
      assert.match(await env.call('concept_write', args), refusal, JSON.stringify(args).slice(0, 120))
      assert.deepEqual(env.snapshot(), kept, `unchanged after ${JSON.stringify(args).slice(0, 120)}`)
    }

    assert.equal(toolCategory('concept_view'), 'read')
    assert.equal(toolCategory('concept_write'), 'edit')
    for (const name of ['concept_view', 'concept_write']) {
      assert.ok(env.fixture.requests.some(request => request.tools?.some(tool => tool.function.name === name)), `the main agent sees ${name}`)
      for (const role of SPECIALIST_ROLES) assert.ok(!(role.tools as readonly string[]).includes(name), `${role.id} lacks ${name}`)
    }
    assert.match(await env.call('concept_view', {}), /"mentions":1,"name":"自注意力"/)
    assert.match(await env.call('concept_view', { query: 'rope' }), new RegExp(ids['旋转位置编码']!))
    assert.match(await env.call('concept_view', { conceptId: ids['旋转位置编码'] }), /"who":"Su 等"/)

    const withConcepts = topicState(env.service.application.studio, 'p')
    const added = withConcepts.split('\n').filter(line => !baseline.p.split('\n').includes(line))
    assert.equal(added[0], '本主题已登记的概念（登记前先查重，能复用就复用）：', added.join('\n'))
    assert.deepEqual(added.slice(1).join('').replace(/^- /, '').split('、').sort(), ['旋转位置编码', '自注意力'].sort(), added.join('\n'))
    assert.ok(withConcepts.includes('本主题已登记的概念（登记前先查重，能复用就复用）：'))
    assert.equal(topicState(env.service.application.studio, 'q'), baseline.q, 'a topic without concepts keeps topicState byte for byte')

    const graph = async (query = '') => (await env.http(`/concepts${query}`)).json()
    const memory = env.service.application.memory as unknown as Record<'recall' | 'listThreads', (...args: unknown[]) => unknown>
    let memoryReads = 0
    for (const name of ['recall', 'listThreads'] as const) { const original = memory[name].bind(memory); memory[name] = (...args) => { memoryReads++; return original(...args) } }
    let depth = Object.fromEntries((await graph()).concepts.map((node: { name: string; depth: unknown }) => [node.name, node.depth]))
    assert.equal((depth['自注意力'] as { asked: boolean }).asked, false, 'a stored question in the conversation is not parsed back (R25)')
    const ask = (itemId: string, body: unknown, init: RequestInit = {}) => env.http(`/topics/p/readings/${itemId}/ask`, { method: 'POST', body: JSON.stringify(body), ...init })
    assert.equal((await ask(pdf, {})).status, 204, 'a question without a block is recorded')
    assert.equal((await ask(foreign, { blockId: block })).status, 404, 'no reading of that material in this topic')
    assert.equal((await ask(pdf, { blockId: '' })).status, 400)
    assert.equal((await env.service.app.request(`/lumen/topics/p/readings/${pdf}/ask`, { method: 'POST', body: JSON.stringify({ blockId: block }), headers: { 'Content-Type': 'application/json' } })).status, 401)
    assert.equal((await graph()).concepts.find((node: { name: string }) => node.name === '自注意力').depth.asked, false, 'a question without a block marks no block')
    assert.equal((await ask(pdf, { blockId: block })).status, 204)
    assert.equal((await ask(second, { blockId: 'b-elsewhere' })).status, 204)
    assert.deepEqual(env.db.prepare('SELECT block_id FROM reading_asks ORDER BY id').all().map(row => row.block_id), [null, block, 'b-elsewhere'], 'one row an accepted question, no text or quote')
    depth = Object.fromEntries((await graph()).concepts.map((node: { name: string; depth: unknown }) => [node.name, node.depth]))
    assert.deepEqual(depth['自注意力'], { read: false, asked: true, yours: false }, 'the recorded question sat on the mention block')
    assert.deepEqual(depth['旋转位置编码'], { read: false, asked: false, yours: true }, 'the user words make it yours')
    assert.equal((await env.http(`/topics/p/readings/${pdf}/open`, { method: 'POST' })).status, 204)
    assert.equal((await env.http(`/topics/p/readings/${foreign}/open`, { method: 'POST' })).status, 404)
    depth = Object.fromEntries((await graph()).concepts.map((node: { name: string; depth: unknown }) => [node.name, node.depth]))
    assert.equal((depth['自注意力'] as { read: boolean }).read, true, 'its reading was opened')
    assert.equal((depth['旋转位置编码'] as { read: boolean }).read, false, 'its mentions sit on no reading')
    assert.equal(depth['循环神经网络'], undefined, 'a definition source is not a mention, so a concept without mentions is not drawn')

    const first = await env.http('/concepts')
    const etag = first.headers.get('ETag')!
    assert.equal((await env.http('/concepts', { headers: { 'If-None-Match': etag } })).status, 304)
    assert.equal((await graph(`?itemId=${pdf}`)).concepts.length, 2, 'the material view: its own mentions and their neighbours')
    assert.equal((await env.http('/concepts?topicId=bad id')).status, 400)
    assert.equal((await env.http('/concepts?topicId=nope')).status, 404)
    const detail = await (await env.http(`/concepts/${ids['旋转位置编码']}`)).json()
    assert.equal(detail.mentions.length, 2)
    assert.equal(detail.edges.length, 1)
    assert.equal((await env.http('/concepts/c0000000000')).status, 404)
    assert.equal((await env.http('/concepts/not-an-id')).status, 400)
    assert.equal(memoryReads, 0, 'the concept routes never read Memory')

    const rename = (id: string, name: string) => env.http(`/concepts/${id}`, { method: 'PATCH', body: JSON.stringify({ name }) })
    const renamed = await rename(ids['旋转位置编码']!, '旋转式位置编码')
    assert.equal(renamed.status, 200)
    assert.equal((await renamed.json()).nameBy, 'user')
    assert.equal((await rename(ids['旋转位置编码']!, '  ')).status, 400)
    assert.equal(((await (await rename(ids['旋转位置编码']!, 'RNN')).json()) as { code: string }).code, 'concept.name_taken')
    assert.equal((await rename('c0000000000', '任意')).status, 404)
    const afterRename = env.snapshot()
    assert.match(await env.call('concept_write', { concepts: [{ id: ids['旋转位置编码'], name: '旋转位置嵌入' }] }), /名字是用户改的，AI 不能再改/)
    assert.deepEqual(env.snapshot(), afterRename)
    assert.match(await env.call('concept_write', { mentions: [{ concept: '旋转位置编码', source: paper(2, PAGE_2[1]!) }] }), /"mentions":\["m/, 'the old name still lands on the renamed node')

    assert.equal((await env.http(`/concepts/${ids['循环神经网络']}`, { method: 'DELETE' })).status, 204)
    assert.equal((await env.http(`/concepts/${ids['循环神经网络']}`, { method: 'DELETE' })).status, 404)
    assert.deepEqual(env.db.prepare('SELECT name FROM concept_tombstones ORDER BY name').all().map(row => row.name), ['RNN', '循环神经网络'])
    assert.equal(env.db.prepare(`SELECT COUNT(*) AS n FROM concept_edges WHERE kind = 'alike'`).get()!.n, 0, 'its edge went with it')
    const afterDelete = env.snapshot()
    assert.match(await env.call('concept_write', { concepts: [{ name: 'rnn', definition: { text: '又来', source: paper(1, PAGE_1[1]!) } }] }), /用户删过的名字.*不能用它或它的写法加回来/)
    assert.deepEqual(env.snapshot(), afterDelete)

    for (const [path, method] of [['/concepts', 'GET'], [`/concepts/${ids['自注意力']}`, 'GET'], [`/concepts/${ids['自注意力']}`, 'PATCH'], [`/concepts/${ids['自注意力']}`, 'DELETE']] as const)
      assert.equal((await env.service.app.request(`/lumen${path}`, { method, ...(method === 'PATCH' ? { body: JSON.stringify({ name: 'x' }), headers: { 'Content-Type': 'application/json' } } : {}) })).status, 401, `${method} ${path}`)

    const mentions = () => Number(env.db.prepare('SELECT COUNT(*) AS n FROM concept_mentions').get()!.n)
    const before = mentions()
    env.db.prepare('DELETE FROM library_items WHERE id = ?').run(pdf)
    assert.ok(mentions() < before && mentions() > 0, 'paper mentions went with the material, the user and AI ones stayed')
    const asks = () => env.db.prepare('SELECT block_id FROM reading_asks').all().map(row => row.block_id)
    assert.deepEqual(asks(), ['b-elsewhere'], 'the questions about a material went with it')
    await env.service.application.stop('p', 'a')
    assert.equal((await env.http('/topics/p', { method: 'DELETE' })).status, 204)
    assert.equal(mentions(), 0, 'gone with the topic')
    assert.deepEqual(asks(), [], 'and so did the questions')
    assert.equal(env.db.prepare('SELECT COUNT(*) AS n FROM concepts').get()!.n, 2, 'concepts stay; without a mention they are not drawn')
    assert.equal((await graph()).concepts.length, 0)
  } finally { await env.close() }
})

test('introduced and merge: three introduced values, the user folds one node into another, the refusals leave every table unchanged', { timeout: 180000 }, async () => {
  const env = await environment()
  try {
    const pdf = await env.upload('hpc.pdf', new Uint8Array(pagedPdf([PAGE_1, PAGE_2])), 'p')
    const paper = (page: number, quote: string) => ({ kind: 'paper', itemId: pdf, page, quote })
    const p1 = paper(1, PAGE_1[0]!), p2 = paper(1, PAGE_1[1]!), p3 = paper(2, PAGE_2[0]!), p4 = paper(2, PAGE_2[1]!)
    const define = (name: string, aliases: string[] = []) => ({ name, aliases, definition: { text: `${name}的定义`, source: p1 } })
    assert.match(await env.call('concept_write', {
      concepts: [define('海马体', ['HPC']), define('Hippocampus', ['hippo']), define('认知地图'), define('眶额皮层'), define('位置编码'), define('旋转位置编码'), define('相对位置编码')],
      mentions: [
        { concept: '海马体', source: p1, introduced: true }, { concept: 'Hippocampus', source: p2, introduced: false }, { concept: '认知地图', source: p3 }, { concept: '眶额皮层', source: p4 },
        { concept: '位置编码', source: p1 }, { concept: '旋转位置编码', source: p1 }, { concept: '相对位置编码', source: p1 },
      ],
      edges: [
        { from: '海马体', to: '认知地图', kind: 'builds_on', status: 'conjecture' },
        { from: 'Hippocampus', to: '认知地图', kind: 'builds_on', sources: [p3] },
        { from: '海马体', to: 'Hippocampus', kind: 'alike', status: 'conjecture' },
        { from: '认知地图', to: 'Hippocampus', kind: 'alike', status: 'conjecture' },
        { from: '眶额皮层', to: '海马体', kind: 'alike', status: 'conjecture' },
        { from: 'Hippocampus', to: '眶额皮层', kind: 'alike', sources: [p4] },
        { from: '旋转位置编码', to: '位置编码', kind: 'builds_on', status: 'conjecture' },
        { from: '相对位置编码', to: '旋转位置编码', kind: 'builds_on', status: 'conjecture' },
      ],
    }), /"created":true/)
    const ids = Object.fromEntries(env.db.prepare('SELECT id, name FROM concepts').all().map(row => [String(row.name), String(row.id)])) as Record<string, string>
    const introduced = Object.fromEntries(env.db.prepare('SELECT c.name, m.introduced FROM concept_mentions m JOIN concepts c ON c.id = m.concept_id').all().map(row => [String(row.name), row.introduced]))
    assert.deepEqual([introduced['海马体'], introduced['Hippocampus'], introduced['认知地图']], [1, 0, null], 'true, false and not said are stored as 1, 0 and NULL')
    const node = async (id: string) => (await (await env.http('/concepts')).json()).concepts.find((item: { id: string }) => item.id === id)
    assert.deepEqual((await node(ids['海马体']!)).introducedIn, [pdf])
    assert.deepEqual((await node(ids['Hippocampus']!)).introducedIn, [], 'false only used it')
    assert.deepEqual((await node(ids['认知地图']!)).introducedIn, [], 'not said counts as used')
    assert.match(await env.call('concept_view', { conceptId: ids['海马体'] }), /"introduced":true/)

    const search = async (q: string) => ((await (await env.http(`/concepts/search?q=${encodeURIComponent(q)}`)).json()) as { matches: { id: string }[] }).matches.map(item => item.id)
    assert.deepEqual(await search('HIPPO'), [ids['Hippocampus']], 'the panel searches names and aliases as concept_view does')
    assert.deepEqual((await search('位置编码')).sort(), [ids['位置编码'], ids['旋转位置编码'], ids['相对位置编码']].sort())
    assert.equal((await env.http('/concepts/search?q=')).status, 400)
    assert.equal((await env.service.app.request('/lumen/concepts/search?q=hippo')).status, 401)
    const merge = (id: string, into: string) => env.http(`/concepts/${id}/merge`, { method: 'POST', body: JSON.stringify({ into }) })
    const kept = env.snapshot()
    const cycle = await merge(ids['位置编码']!, ids['相对位置编码']!)
    assert.equal(cycle.status, 409)
    const refused = await cycle.json() as { code: string; params: { cycle: string } }
    assert.equal(refused.code, 'concept.merge_cycle')
    assert.equal(refused.params.cycle, '相对位置编码 → 旋转位置编码 → 相对位置编码', 'the refusal names the cycle')
    for (const [response, status, code] of [
      [await merge(ids['海马体']!, ids['海马体']!), 400, 'concept.invalid'],
      [await merge(ids['海马体']!, 'c0000000000'), 404, 'concept.not_found'],
      [await merge('c0000000000', ids['海马体']!), 404, 'concept.not_found'],
      [await merge(ids['海马体']!, 'not-an-id'), 400, 'request.invalid'],
    ] as const) {
      assert.equal(response.status, status)
      assert.equal((await response.json() as { code: string }).code, code)
    }
    assert.equal((await env.service.app.request(`/lumen/concepts/${ids['Hippocampus']}/merge`, { method: 'POST', body: JSON.stringify({ into: ids['海马体'] }), headers: { 'Content-Type': 'application/json' } })).status, 401)
    assert.deepEqual(env.snapshot(), kept, 'every refusal leaves the tables as they were')

    const merged = await merge(ids['Hippocampus']!, ids['海马体']!)
    assert.equal(merged.status, 200)
    const target = await merged.json() as { name: string; aliases: string[]; nameBy: string }
    assert.equal(target.name, '海马体')
    assert.deepEqual(target.aliases, ['HPC', 'Hippocampus', 'hippo'], 'the folded name and aliases become aliases')
    assert.equal(target.nameBy, 'user', 'the merge is the user\'s decision')
    assert.equal(env.db.prepare('SELECT COUNT(*) AS n FROM concepts WHERE id = ?').get(ids['Hippocampus']!)!.n, 0)
    assert.deepEqual(env.db.prepare('SELECT norm FROM concept_names WHERE concept_id = ? ORDER BY norm').all(ids['海马体']!).map(row => row.norm), ['hippo', 'hippocampus', 'hpc', '海马体'])
    assert.equal(env.db.prepare('SELECT COUNT(*) AS n FROM concept_tombstones').get()!.n, 0, 'no tombstone')
    assert.equal(env.db.prepare('SELECT COUNT(*) AS n FROM concept_mentions WHERE concept_id = ?').get(ids['海马体']!)!.n, 2, 'the mentions moved')
    const name = (id: unknown) => Object.entries(ids).find(([, value]) => value === id)![0]
    const edges = env.db.prepare(`SELECT from_id, to_id, kind, status, sources FROM concept_edges WHERE from_id IN (?, ?, ?) OR to_id IN (?, ?, ?) `)
      .all(ids['海马体']!, ids['认知地图']!, ids['眶额皮层']!, ids['海马体']!, ids['认知地图']!, ids['眶额皮层']!)
      .map(row => ({ edge: `${name(row.from_id)} ${row.kind} ${name(row.to_id)}`, status: row.status, sources: JSON.parse(String(row.sources)).length }))
      .sort((a, b) => a.edge.localeCompare(b.edge))
    assert.deepEqual(edges, [
      { edge: '海马体 builds_on 认知地图', status: 'sourced', sources: 1 },
      { edge: '眶额皮层 alike 海马体', status: 'sourced', sources: 1 },
      { edge: '认知地图 alike 海马体', status: 'conjecture', sources: 0 },
    ], 'the self-loop went, duplicates of one pair and kind kept one with the sources united')
    assert.equal((await env.http(`/concepts/${ids['Hippocampus']}`)).status, 404)

    assert.match(await env.call('concept_write', { mentions: [{ concept: 'Hippocampus', source: p2 }] }), /"mentions":\["m/)
    assert.equal(env.db.prepare('SELECT COUNT(*) AS n FROM concept_mentions WHERE concept_id = ?').get(ids['海马体']!)!.n, 3, 'the AI using the old name lands on the target')
    assert.match(await env.call('concept_write', { concepts: [define('hippo')] }), new RegExp(`已经是节点 ${ids['海马体']}「海马体」`), 'and cannot register it again as a new node')
  } finally { await env.close() }
})
