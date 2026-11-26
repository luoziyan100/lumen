/**
 * [INPUT]: the real HTTP service and application root, the Mastra Controller tool loop, catalog.sqlite, a deterministic model network, multi-page PDF fixtures, research/pdf's tool with a stub intake
 * [OUTPUT]: evidence for the half-step task (2026-11-26): reading_step writes once and a second write replaces it; a missing block, a page past the end, a missing answer block and an
 *           unreferenced material are each refused with the next step and leave the table unchanged; the tool is `edit` and only the main agent has it; GET reading carries `step` and the list its stepAt,
 *           DELETE …/step makes it null and moves the ETag; reading_steps cascade with the topic and with the library item; topicState gains one line for an undismissed half-step and is
 *           otherwise byte-identical; B1's note appears only on a whole-text read of a PDF without a reading in this topic and on extract_pdf's intake; POST /lumen/usage takes the two kinds only and needs auth
 * [POS]: the half-step mechanism's end-to-end proof; the controllable model proves mechanism only and never stands in for real-model acceptance
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SPECIALIST_ROLES } from '../../src/agents/roles.ts'
import { toolCategory } from '../../src/permissions.ts'
import { createPdfTool } from '../../src/research/pdf.ts'
import { createHttpService } from '../../src/server.ts'
import { topicState } from '../../src/studio/board-tools.ts'
import { FIRST_SECTION_NOTE } from '../../src/studio/tools.ts'
import { fixtureProvider, textReply, toolReply, type ProviderRequest } from '../provider-fixture.ts'
import { ensureTopic } from '../topic-fixture.ts'
import { pagedPdf } from './library-fixtures.ts'

const PAGE_1 = ['Free energy bounds surprise in the cortex', 'Forward connections carry prediction error']
const PAGE_2 = ['Backward connections carry predictions', 'Repetition suppression reflects perceptual learning']
const token = 'reading-step-token-at-least-24-chars'
const headers = { Authorization: `Bearer ${token}` }

const said = (request: ProviderRequest) => {
  const lastUser = request.messages.map(message => message.role).lastIndexOf('user')
  return request.messages.slice(lastUser).some(message => message.role === 'tool')
}
const paper = (text: string, page: number, quote: string) => ({ text, source: { kind: 'paper' as const, page, quote } })

async function environment(network?: typeof fetch) {
  const dataRoot = await mkdtemp(join(tmpdir(), 'lumen-step-'))
  let next: { name: string; args: unknown } | null = null, calls = 0
  const fixture = fixtureProvider(request => said(request) || !next ? textReply('好') : toolReply(next.name, next.args, `call-${++calls}`))
  const service = await createHttpService({ dataRoot, token, ...(network ? { research: { fetch: network } } : {}),
    model: { baseURL: 'https://fixture.invalid/v1', apiKey: 'fixture', model: 'test', fetch: fixture.fetch } })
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
  const db = service.application.studio.db
  const rows = () => db.prepare('SELECT reading_id, block_id, unknown, answer_at, dismissed_at FROM reading_steps ORDER BY reading_id').all()
  const close = async () => { await service.close(); await rm(dataRoot, { recursive: true, force: true }) }
  return { service, fixture, upload, call, rows, db, close }
}

test('reading_step: writes, replaces, refuses four ways with the next step and no change; edit, main agent only; GET/DELETE step with ETag; cascade; topicState line', { timeout: 120000 }, async () => {
  const env = await environment()
  try {
    const pdf = await env.upload('cortex.pdf', new Uint8Array(pagedPdf([PAGE_1, PAGE_2])), 'p')
    const foreign = await env.upload('other.pdf', new Uint8Array(pagedPdf([['Foreign topic page with a secret line']])), 'q')
    await env.call('reading_write', { itemId: pdf, title: '为什么值得读', paragraphs: [paper('自由能是惊讶的上界。', 1, 'Free energy bounds surprise in the cortex'), paper('重复抑制是学习的签名。', 2, 'Repetition suppression reflects perceptual learning')] })
    const read = (etag?: string) => env.service.app.request(`/lumen/topics/p/readings/${pdf}`, { headers: { ...headers, ...(etag ? { 'If-None-Match': etag } : {}) } })
    let reading = await (await read()).json()
    const [first, second] = reading.sections[0].paragraphs.map((paragraph: { id: string }) => paragraph.id) as [string, string]
    assert.equal(reading.step, null, 'no half-step yet')
    const baseline = topicState(env.service.application.studio, 'p')

    // ---- One write, then a second that replaces it ----
    assert.match(await env.call('reading_step', { itemId: pdf, blockId: first, unknown: '去掉前向连接后，预测误差还会往上传吗？', answerAt: { page: 2 } }), /"replaced":false/)
    assert.equal(env.rows().length, 1)
    assert.match(await env.call('reading_step', { itemId: pdf, blockId: second, unknown: '重复抑制在第几次重复时最弱？', answerAt: { blockId: first } }), /"replaced":true/)
    const kept = env.rows()
    assert.equal(kept.length, 1, 'one half-step per reading')
    assert.equal(kept[0]!.block_id, second)
    assert.deepEqual(JSON.parse(String(kept[0]!.answer_at)), { blockId: first })

    // ---- Four refusals: each names the next step and leaves the table as it was ----
    const refusals: [Record<string, unknown>, RegExp][] = [
      [{ itemId: pdf, blockId: 'p0000000000', unknown: '一个未知', answerAt: { page: 1 } }, /没有 id 为 p0000000000 的块.*reading_view\(\{ itemId \}\)/],
      [{ itemId: pdf, blockId: first, unknown: '一个未知', answerAt: { page: 9 } }, /第 9 页，这份 PDF 只有 2 页.*read_material/],
      [{ itemId: pdf, blockId: first, unknown: '一个未知', answerAt: { blockId: 'p9999999999' } }, /p9999999999 不在这份解读里.*reading_view\(\{ itemId \}\)/],
      [{ itemId: foreign, blockId: first, unknown: '一个未知', answerAt: { page: 1 } }, /不在这个主题的引用清单里.*list_materials/],
    ]
    for (const [args, refusal] of refusals) {
      assert.match(await env.call('reading_step', args), refusal)
      assert.deepEqual(env.rows(), kept, `unchanged after ${JSON.stringify(args)}`)
    }

    // ---- Permission and audience: an edit tool, absent from every specialist role ----
    assert.equal(toolCategory('reading_step'), 'edit')
    assert.ok(env.fixture.requests.some(request => request.tools?.some(tool => tool.function.name === 'reading_step')), 'the main agent sees it')
    for (const role of SPECIALIST_ROLES) assert.ok(!(role.tools as readonly string[]).includes('reading_step'), role.id)

    // ---- topicState: exactly one more line while the half-step stands ----
    const withStep = topicState(env.service.application.studio, 'p')
    const added = withStep.split('\n').filter(line => !baseline.split('\n').includes(line))
    assert.deepEqual(added, [`  你留的半步（钉在块 ${second}，用户还没收起）：「重复抑制在第几次重复时最弱？」`])

    // ---- HTTP: the step rides the reading and its ETag; the user's × dismisses it ----
    let response = await read()
    const etag = response.headers.get('ETag')!
    reading = await response.json()
    assert.deepEqual({ ...reading.step, createdAt: undefined }, { blockId: second, unknown: '重复抑制在第几次重复时最弱？', answerAt: { blockId: first }, createdAt: undefined })
    assert.equal((await read(etag)).status, 304)
    const list = async () => (await (await env.service.app.request('/lumen/topics/p/readings', { headers })).json()).items.find((item: { itemId: string }) => item.itemId === pdf).stepAt
    assert.equal(await list(), reading.step.createdAt, 'the list carries when the half-step was left')
    assert.equal((await env.service.app.request(`/lumen/topics/p/readings/${pdf}/step`, { method: 'DELETE', headers })).status, 204)
    response = await read(etag)
    assert.equal(response.status, 200, 'the ETag moved')
    assert.equal((await response.json()).step, null)
    assert.ok(env.rows()[0]!.dismissed_at, 'dismissed, not deleted')
    assert.equal(await list(), null)
    assert.equal(topicState(env.service.application.studio, 'p'), baseline, 'without a half-step topicState is the baseline, byte for byte')
    assert.equal((await env.service.app.request(`/lumen/topics/p/readings/${foreign}/step`, { method: 'DELETE', headers })).status, 404)

    // ---- Cascade: the library item's delete takes its half-step; the topic's delete takes the rest ----
    const other = await env.upload('notes.pdf', new Uint8Array(pagedPdf([['Notes about learning signals in cortex']])), 'p')
    await env.call('reading_write', { itemId: other, title: '笔记', paragraphs: [paper('学习信号。', 1, 'Notes about learning signals in cortex')] })
    const otherBlock = (await (await env.service.app.request(`/lumen/topics/p/readings/${other}`, { headers })).json()).sections[0].paragraphs[0].id
    await env.call('reading_step', { itemId: other, blockId: otherBlock, unknown: '学习信号从哪一层来？', answerAt: { page: 1 } })
    assert.equal(env.rows().length, 2)
    env.db.prepare('DELETE FROM library_items WHERE id = ?').run(other)
    assert.equal(env.rows().length, 1, 'gone with the library item')
    await env.service.application.stop('p', 'a')
    assert.equal((await env.service.app.request('/lumen/topics/p', { method: 'DELETE', headers })).status, 204)
    assert.equal(env.rows().length, 0, 'gone with the topic')
  } finally { await env.close() }
})

test('B1 note: only on a whole-text read of a PDF with no reading here, and on extract_pdf intake; never on page reads, read PDFs or non-PDFs', { timeout: 120000 }, async () => {
  const network: typeof fetch = async () => new Response(new Uint8Array(pagedPdf([['Remote paper first page abstract text'], ['Remote paper second page']])), { headers: { 'content-type': 'application/pdf' } })
  const env = await environment(network)
  try {
    const fresh = await env.upload('fresh.pdf', new Uint8Array(pagedPdf([PAGE_1, PAGE_2])), 'p')
    const text = await env.upload('notes.md', new TextEncoder().encode('# Notes\n\nPlain text material.'), 'p')
    const note = (result: string) => result.includes(FIRST_SECTION_NOTE)

    assert.ok(note(await env.call('read_material', { itemId: fresh })), 'whole-text read of an unread PDF')
    assert.ok(!note(await env.call('read_material', { itemId: fresh, page: 1 })), 'page read')
    assert.ok(!note(await env.call('read_material', { itemId: text })), 'not a PDF')
    await env.call('reading_write', { itemId: fresh, title: '开头', paragraphs: [paper('自由能。', 1, 'Free energy bounds surprise in the cortex')] })
    assert.ok(!note(await env.call('read_material', { itemId: fresh })), 'a reading exists in this topic')

    const intake = await env.call('extract_pdf', { source: 'https://paper.example/files/remote.pdf', to_library: true })
    assert.ok(note(intake), 'extract_pdf intake of a PDF with no reading')
    assert.match(intake, /"libraryItemId"/)

    const http = async (source: string) => ({ bytes: new Uint8Array(pagedPdf([['Remote paper first page abstract text']])), contentType: 'application/pdf', url: source })
    const tool = createPdfTool(http, async () => ({ itemId: 'x', title: 'Remote', created: true, note: 'stub note' }))
    const stubbed = await tool.execute!({ source: 'https://paper.example/r.pdf', to_library: true, offset: 0, limit: 100 }, {} as never) as Record<string, unknown>
    assert.equal(stubbed.note, 'stub note', 'the research tool passes the note through without a database')
    const plain = await createPdfTool(http).execute!({ source: 'https://paper.example/r.pdf', to_library: false, offset: 0, limit: 100 }, {} as never) as Record<string, unknown>
    assert.ok(!('note' in plain))
  } finally { await env.close() }
})

test('POST /lumen/usage: open and first_action are stored with the topic and time only; another kind is 400; no token is 401', { timeout: 60000 }, async () => {
  const env = await environment()
  try {
    const post = (body: unknown, auth = true) => env.service.app.request('/lumen/usage', { method: 'POST', headers: { ...(auth ? headers : {}), 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    assert.equal((await post({ kind: 'open', topicId: 'p' })).status, 204)
    assert.equal((await post({ kind: 'first_action', topicId: 'p' })).status, 204)
    assert.equal((await post({ kind: 'scroll', topicId: 'p' })).status, 400)
    assert.equal((await post({ kind: 'open', topicId: 'p', text: '正文' })).status, 400, 'nothing but kind and topic')
    assert.equal((await post({ kind: 'open', topicId: 'p' }, false)).status, 401)
    const rows = env.db.prepare('SELECT kind, topic_id, at FROM usage_events ORDER BY id').all()
    assert.deepEqual(rows.map(row => [row.kind, row.topic_id]), [['open', 'p'], ['first_action', 'p']])
    assert.ok(String(rows[0]!.at) <= String(rows[1]!.at))
  } finally { await env.close() }
})
