/**
 * [INPUT]: the real HTTP service and application root, the Mastra Controller tool loop (run_code included), catalog.sqlite, a deterministic model network, a multi-page PDF fixture,
 *          visual-guide's example and visual-check's static check
 * [OUTPUT]: evidence for the visual (2026-11-29): the guide stays under 10KB and its example passes the static check; run_code writes the data, visual_write stores a page with data files whose
 *           provenance names that run; the three tools are read/edit/read and the main agent's only; every static refusal answers once with its rule and the next step and leaves the visual tables
 *           unchanged; the answer is sealed (neither the tool result nor GET carries it) until a bet, which judges, records one row and returns the same verdict to a second bet; rollback flips between
 *           the two kept versions and a new write keeps only itself and the version shown before it; the store keeps the page as written while GET serves the loop-guarded copy and, beside it since 2026-11-30, `source` (the page as written, for a runtime error's code frame), its ETag over ROUTE_VERSION so an answer cached before `source` existed is fetched again (304 with the current tag, 200 with the tag a client would have held before); the app's look reaches visual_look and its PNG rides the next provider request once;
 *           with vision off the same look queues nothing, no request carries the PNG and the note says the report is all there is;
 *           the breaker: an open the app never answered turns hung at the next open, is reported once, stays hung until forced, reaches visual_look, and leaves a new version alone;
 *           the visual routes refuse without the token; everything cascades with the material and the topic
 * [POS]: the visual's end-to-end proof on the service side; the controllable model proves mechanism only and never stands in for real-model acceptance
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { SPECIALIST_ROLES } from '../../src/agents/roles.ts'
import { toolCategory } from '../../src/permissions.ts'
import { createHttpService } from '../../src/server.ts'
import { checkVisualHtml } from '../../src/studio/visual-check.ts'
import { guardVisualHtml, GUARD_VERSION } from '../../src/studio/visual-guard.ts'
import { VISUAL_GUIDE, VISUAL_GUIDE_EXAMPLE } from '../../src/studio/visual-guide.ts'
import { fixtureProvider, textReply, toolReply, type ProviderRequest } from '../provider-fixture.ts'
import { ensureTopic } from '../topic-fixture.ts'
import { pagedPdf } from './library-fixtures.ts'

const LINE = 'Each atom decays with a fixed probability p at every step'
const token = 'visuals-token-at-least-24-characters'
const headers = { Authorization: `Bearer ${token}` }
const json = { ...headers, 'Content-Type': 'application/json' }
const TABLES = ['visuals', 'visual_versions', 'visual_bets', 'visual_looks', 'visual_opens']
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=='

const said = (request: ProviderRequest) => {
  const lastUser = request.messages.map(message => message.role).lastIndexOf('user')
  return request.messages.slice(lastUser).some(message => message.role === 'tool')
}

const DATA = `import fs from 'node:fs'
fs.mkdirSync('out', { recursive: true }); fs.mkdirSync('sealed', { recursive: true })
const curve = Array.from({ length: 41 }, (_, t) => [t, Math.round(1000 * 0.92 ** t)])
fs.writeFileSync('out/decay.json', JSON.stringify({ n: 1000, mid_p: 0.08, fast: { curve }, slow: { curve } }))
fs.writeFileSync('sealed/half.json', JSON.stringify({ half_step: 8, left: 513, curve }))
console.log('ok')`

const page = VISUAL_GUIDE_EXAMPLE.html.replaceAll('每个原子每一步衰变的概率固定为 p', LINE)

async function environment(vision?: 'off') {
  const dataRoot = await mkdtemp(join(tmpdir(), 'lumen-visuals-'))
  let next: { name: string; args: unknown } | null = null, calls = 0
  const fixture = fixtureProvider(request => said(request) || !next ? textReply('好') : toolReply(next.name, next.args, `call-${++calls}`))
  const service = await createHttpService({ dataRoot, token, model: { baseURL: 'https://fixture.invalid/v1', apiKey: 'fixture', model: 'test', fetch: fixture.fetch, vision } })
  ensureTopic(service, 'p')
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
  const snapshot = () => Object.fromEntries(TABLES.map(table => [table, db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all()]))
  const http = (path: string, init: RequestInit = {}) => service.app.request(`/lumen${path}`, { ...init, headers: { ...json, ...init.headers } })
  const close = async () => { await service.close(); await rm(dataRoot, { recursive: true, force: true }) }
  return { service, fixture, upload, call, db, snapshot, http, dataRoot, close }
}

test('visual guide: under 10KB, and its example passes the static check', () => {
  assert.ok(Buffer.byteLength(VISUAL_GUIDE) <= 10 * 1024, `${Buffer.byteLength(VISUAL_GUIDE)} bytes`)
  const checked = checkVisualHtml(VISUAL_GUIDE_EXAMPLE.html, { visible: VISUAL_GUIDE_EXAMPLE.visible, sealedPaths: Object.keys(VISUAL_GUIDE_EXAMPLE.sealed), answers: { half: { kind: 'value', secrets: [] } } })
  assert.deepEqual(checked.questions, [{ id: 'half', kind: 'value' }])
  assert.deepEqual(checked.pins, [{ page: 1, quote: '每个原子每一步衰变的概率固定为 p' }])
  assert.ok(VISUAL_GUIDE.includes(VISUAL_GUIDE_EXAMPLE.html), 'the guide shows the checked example verbatim')
})

test('visual tools: write with provenance, refusals, sealing and bets, rollback, look, HTTP and cascades', { timeout: 240000 }, async () => {
  const env = await environment()
  try {
    const pdf = await env.upload('decay.pdf', new Uint8Array(pagedPdf([[LINE], ['Second page about half lives']])), 'p')
    const ran = JSON.parse(await env.call('run_code', { language: 'node', code: DATA }))
    assert.equal(ran.exitCode, 0, JSON.stringify(ran))
    const run = ran.runPath as string
    const write = (extra: Record<string, unknown> = {}) => env.call('visual_write', {
      itemId: pdf, title: '半衰期', html: page, files: [{ path: 'out/decay.json', run }], sealedFiles: [{ path: 'sealed/half.json', run }],
      answers: { half: { ...VISUAL_GUIDE_EXAMPLE.answers.half, secrets: ['half_step'] } }, ...extra })

    const first = await write()
    assert.deepEqual(JSON.parse(first).questions, ['half'], first)
    assert.equal(JSON.parse(first).version, 1)
    assert.equal(JSON.parse(first).replaced, false)
    assert.doesNotMatch(first, /half_step|只剩/, 'the tool result does not carry the answer')
    const file = JSON.parse(String(env.db.prepare('SELECT files FROM visual_versions').get()!.files))['out/decay.json']
    assert.equal(file.prov.run, run)
    assert.equal(file.prov.language, 'node')
    assert.match(file.prov.script, new RegExp(`^${run}/code\\.mjs$`))
    assert.match(file.prov.sha256, /^[0-9a-f]{64}$/)

    assert.equal(toolCategory('visual_guide'), 'read')
    assert.equal(toolCategory('visual_look'), 'read')
    assert.equal(toolCategory('visual_write'), 'edit')
    for (const name of ['visual_guide', 'visual_write', 'visual_look']) {
      assert.ok(env.fixture.requests.some(request => request.tools?.some(tool => tool.function.name === name)), `the main agent sees ${name}`)
      for (const role of SPECIALIST_ROLES) assert.ok(!(role.tools as readonly string[]).includes(name), `${role.id} lacks ${name}`)
    }
    assert.match(await env.call('visual_guide', {}), /Lumen 可视化手册/)

    const kept = env.snapshot()
    await writeFile(join(env.dataRoot, 'topics', 'p', 'work', 'out', 'late.json'), '{"late":1}')
    const swap = (from: string, to: string) => ({ html: page.replace(from, to) })
    const refusals: [Record<string, unknown>, RegExp][] = [
      [swap('<p class="lm-sub" id="lead">', '<img src="https://example.com/x.png"><p class="lm-sub" id="lead">'), /外网地址.*import map/],
      [swap('class="lm-shell"', 'class="shell"'), /kit 的壳子.*visual_guide/],
      [swap('stage.rendered()', 'new THREE.MeshBasicMaterial(); stage.rendered()'), /MeshBasicMaterial.*scene3d/],
      [swap('const t = p.values.t', 'const t = p.values.t + p.values.speed'), /p\.values\.speed.*补上声明/],
      [swap("data.load('out/decay.json')", "data.load('out/other.json')"), /files 里没有它.*out\/decay\.json/],
      [swap("data.load('out/decay.json')", "data.load('sealed/half.json')"), /封存文件/],
      [swap(`{ page: 1, quote: '${LINE}' }`, `{ page: 2, quote: '${LINE}' }`), /不在第 2 页上.*read_material/],
      [swap("moment: { params: { t: { from: 'answer' } } },", ''), /没有 moment/],
      [swap('stage.rendered()', "calc('h', x => x, { check: fn => fn(1) === 1 }); stage.rendered()"), /check 写成了函数.*样本数组/],
      [swap('stage.rendered()', 'const g = document.body; while (g.firstChild) g.remove(); stage.rendered()'), /删的是 g 自己.*replaceChildren/],
      [{ answers: {} }, /在 answers 里没有封存答案/],
      [{ answers: { half: { kind: 'choice', answer: 'a' } } }, /在页面里是 value，封存答案却是 choice/],
      [{ answers: { half: { ...VISUAL_GUIDE_EXAMPLE.answers.half, secrets: ['mid_p'] } } }, /揭晓前就看得到.*sealedFiles/],
      [{ answers: { half: { ...VISUAL_GUIDE_EXAMPLE.answers.half, answer: { from: 'sealed/half.json#nope' } } } }, /取不到值/],
      [{ files: [{ path: 'out/late.json', run }] }, /不是 runs\/.*这次运行写的/],
      [{ files: [{ path: '../secret.json', run }] }, /不合格式/],
    ]
    for (const [extra, expected] of refusals) {
      const refused = await write(extra)
      assert.match(refused, expected, refused)
      assert.deepEqual(env.snapshot(), kept, `nothing written for ${expected}`)
    }

    const shown = await (await env.http(`/topics/p/visuals/${pdf}`)).json()
    assert.equal(shown.version, 1)
    assert.deepEqual(shown.questions, [{ id: 'half', kind: 'value' }])
    assert.equal(shown.files['out/decay.json'].prov.run, run)
    const text = JSON.stringify(shown)
    assert.ok(!text.includes('sealed') && !text.includes('只剩') && !text.includes('half_step'), 'GET never carries the sealed answer')
    assert.equal(env.db.prepare('SELECT html FROM visual_versions WHERE version = 1').get()!.html, page, 'the store keeps the page as the model wrote it')
    assert.equal(shown.html, guardVisualHtml(page), 'GET serves the loop-guarded copy')
    assert.ok(shown.html.includes('globalThis.__lumenLoop'))
    assert.equal(shown.source, page, 'GET also serves the page as the model wrote it, for a runtime error\'s code frame')
    const etag = (await env.http(`/topics/p/visuals/${pdf}`)).headers.get('ETag')!
    assert.equal((await env.http(`/topics/p/visuals/${pdf}`, { headers: { 'If-None-Match': etag } })).status, 304)
    const older = `"${createHash('sha1').update(`${GUARD_VERSION}|${shown.id}|${shown.version}|${shown.updatedAt}|${Object.keys(shown.bets).sort().join(',')}`).digest('hex')}"`
    assert.equal((await env.http(`/topics/p/visuals/${pdf}`, { headers: { 'If-None-Match': older } })).status, 200, 'an answer cached before `source` was added is fetched again')
    assert.deepEqual((await (await env.http('/topics/p/visuals')).json()).items.map((item: { itemId: string }) => item.itemId), [pdf])

    const bet = (guess: unknown, version = 1) => env.http(`/topics/p/visuals/${pdf}/bets`, { method: 'POST', body: JSON.stringify({ version, questionId: 'half', question: '第几步剩一半？', kind: 'value', guess }) })
    assert.equal((await bet('eight')).status, 400)
    const verdict = await (await bet(9)).json()
    assert.equal(verdict.revealed.correct, true)
    assert.equal(verdict.revealed.answer, 8)
    assert.match(verdict.revealed.reveal.text, /第 8 步只剩 513 个原子/)
    assert.deepEqual(verdict.revealed.source, { kind: 'data', file: 'sealed/half.json' })
    const again = await (await bet(30)).json()
    assert.equal(again.guess, 9, 'a second bet gets the first verdict')
    assert.equal(env.db.prepare('SELECT COUNT(*) AS n FROM visual_bets').get()!.n, 1)
    assert.equal((await (await env.http(`/topics/p/visuals/${pdf}`)).json()).bets.half.revealed.answer, 8)

    assert.match(await env.call('visual_look', { itemId: pdf }), /没开着/)
    assert.equal((await env.http(`/topics/p/visuals/${pdf}/look`, { method: 'POST', body: JSON.stringify({ version: 2, png: PNG, width: 1, height: 1, report: {} }) })).status, 409)
    assert.equal((await env.http(`/topics/p/visuals/${pdf}/look`, { method: 'POST', body: JSON.stringify({ version: 1, png: PNG, width: 900, height: 620, report: { errors: [], manipulations: [{ name: 't', effect: 'view' }] } }) })).status, 204)
    const looked = await env.call('visual_look', { itemId: pdf })
    assert.equal(JSON.parse(looked).seen, true, looked)
    assert.equal(JSON.parse(looked).size, '900×620')
    assert.deepEqual(JSON.parse(looked).report.manipulations, [{ name: 't', effect: 'view' }])
    assert.match(JSON.parse(looked).note, /下一步可见/)
    const sawImage = env.fixture.requests.at(-1)!.messages.some(message => JSON.stringify(message.content).includes('iVBORw0KGgo'))
    assert.ok(sawImage, 'the screenshot rode the request after visual_look')
    await env.call('visual_guide', {})
    assert.ok(!env.fixture.requests.at(-1)!.messages.some(message => JSON.stringify(message.content).includes('iVBORw0KGgo')), 'only once')

    assert.equal((await env.http(`/topics/p/visuals/${pdf}/rollback`, { method: 'POST' })).status, 409)
    assert.equal(JSON.parse(await write({ title: '第二版' })).replaced, true)
    assert.equal((await (await env.http(`/topics/p/visuals/${pdf}`)).json()).previous, 1)
    assert.equal((await bet(8)).status, 409, 'a bet on the old version is stale')
    assert.deepEqual(await (await env.http(`/topics/p/visuals/${pdf}/rollback`, { method: 'POST' })).json(), { version: 1 })
    const back = await (await env.http(`/topics/p/visuals/${pdf}`)).json()
    assert.equal(back.title, '半衰期')
    assert.equal(back.previous, 2)
    assert.equal(back.bets.half.guess, 9, 'the bet on version 1 is still there')
    assert.equal(JSON.parse(await write({ title: '第三版' })).version, 3)
    assert.deepEqual(env.db.prepare('SELECT version FROM visual_versions ORDER BY version').all().map(row => row.version), [1, 3], 'the new one and the one shown before it')

    for (const [path, method] of [['/topics/p/visuals', 'GET'], [`/topics/p/visuals/${pdf}`, 'GET'], [`/topics/p/visuals/${pdf}/bets`, 'POST'], [`/topics/p/visuals/${pdf}/rollback`, 'POST'], [`/topics/p/visuals/${pdf}/open`, 'POST'], [`/topics/p/visuals/${pdf}/opened`, 'POST'], [`/topics/p/visuals/${pdf}/look`, 'POST']] as const)
      assert.equal((await env.service.app.request(`/lumen${path}`, { method })).status, 401, `${method} ${path}`)

    const count = (table: string) => Number(env.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()!.n)
    const other = await env.upload('other.pdf', new Uint8Array(pagedPdf([[LINE]])), 'p')
    await env.call('visual_write', { itemId: other, title: '另一件', html: page, files: [{ path: 'out/decay.json', run }], sealedFiles: [{ path: 'sealed/half.json', run }], answers: { half: VISUAL_GUIDE_EXAMPLE.answers.half } })
    assert.equal(count('visuals'), 2)
    const otherVersion = (await (await env.http(`/topics/p/visuals/${other}`)).json()).version
    for (const item of [pdf, other]) {
      const version = item === pdf ? (await (await env.http(`/topics/p/visuals/${pdf}`)).json()).version : otherVersion
      await env.http(`/topics/p/visuals/${item}/open`, { method: 'POST', body: JSON.stringify({ version }) })
    }
    assert.equal(count('visual_opens'), 2)
    env.db.prepare('DELETE FROM library_items WHERE id = ?').run(pdf)
    for (const table of TABLES) assert.equal(count(table), table === 'visual_bets' || table === 'visual_looks' ? 0 : 1, `${table} went with the material`)
    await env.service.application.stop('p', 'a')
    assert.equal((await env.http('/topics/p', { method: 'DELETE' })).status, 204)
    for (const table of TABLES) assert.equal(count(table), 0, `${table} went with the topic`)
  } finally { await env.close() }
})

test('visual_look with vision off: nothing is queued, and the note says the report is all there is', { timeout: 120000 }, async () => {
  const env = await environment('off')
  try {
    const pdf = await env.upload('decay.pdf', new Uint8Array(pagedPdf([[LINE]])), 'p')
    const run = JSON.parse(await env.call('run_code', { language: 'node', code: DATA })).runPath as string
    const written = await env.call('visual_write', { itemId: pdf, title: '半衰期', html: page, files: [{ path: 'out/decay.json', run }], sealedFiles: [{ path: 'sealed/half.json', run }],
      answers: { half: { ...VISUAL_GUIDE_EXAMPLE.answers.half, secrets: ['half_step'] } } })
    assert.equal(JSON.parse(written).version, 1, written)
    assert.equal((await env.http(`/topics/p/visuals/${pdf}/look`, { method: 'POST', body: JSON.stringify({ version: 1, png: PNG, width: 900, height: 620, report: { errors: [] } }) })).status, 204)
    const looked = JSON.parse(await env.call('visual_look', { itemId: pdf }))
    assert.equal(looked.seen, true)
    assert.match(looked.note, /没有截图（当前模型不看图）/)
    assert.doesNotMatch(looked.note, /下一步可见/)
    await env.call('visual_guide', {})
    const image = env.fixture.requests.slice(-3).some(request => request.messages.some(message => JSON.stringify(message.content).includes('iVBORw0KGgo')))
    assert.equal(image, false, 'no screenshot rides any request with vision off')
  } finally { await env.close() }
})

test('the breaker: an open never answered turns hung, stays hung until forced, tells visual_look, and spares other versions', { timeout: 120000 }, async () => {
  const env = await environment()
  try {
    const pdf = await env.upload('decay.pdf', new Uint8Array(pagedPdf([[LINE]])), 'p')
    const run = JSON.parse(await env.call('run_code', { language: 'node', code: DATA })).runPath as string
    const write = () => env.call('visual_write', { itemId: pdf, title: '半衰期', html: page, files: [{ path: 'out/decay.json', run }], sealedFiles: [{ path: 'sealed/half.json', run }],
      answers: { half: { ...VISUAL_GUIDE_EXAMPLE.answers.half, secrets: ['half_step'] } } })
    assert.equal(JSON.parse(await write()).version, 1)
    const open = async (version: number, force?: boolean) => (await env.http(`/topics/p/visuals/${pdf}/open`, { method: 'POST', body: JSON.stringify(force ? { version, force } : { version }) })).json()
    const opened = async (version: number) => (await env.http(`/topics/p/visuals/${pdf}/opened`, { method: 'POST', body: JSON.stringify({ version }) })).status
    assert.deepEqual(await open(1), { run: true, hung: false, first: false })
    assert.equal(await opened(1), 204)
    assert.deepEqual(await open(1), { run: true, hung: false, first: false }, 'an answered open leaves no mark')
    assert.deepEqual(await open(1), { run: false, hung: true, first: true }, 'the mark the app never cleared means it froze on this version')
    assert.deepEqual(await open(1), { run: false, hung: true, first: false }, 'the hang is reported once')
    assert.equal(await opened(1), 204)
    assert.deepEqual(await open(1), { run: false, hung: true, first: false }, 'opened clears an opening mark, never a hang')
    await env.http(`/topics/p/visuals/${pdf}/look`, { method: 'POST', body: JSON.stringify({ version: 1, png: null, width: 900, height: 620, report: { failed: true, hung: true, errors: ['这一版上次没交回就被中断'], warnings: [] } }) })
    const looked = JSON.parse(await env.call('visual_look', { itemId: pdf }))
    assert.equal(looked.hung, true)
    assert.equal(looked.report.hung, true)
    assert.match(looked.note, /没交回就被中断/)
    assert.deepEqual(await open(1, true), { run: true, hung: false, first: false }, 'open anyway runs it')
    assert.deepEqual(await open(1), { run: false, hung: true, first: true }, 'frozen again after open anyway: caught again')
    assert.equal(JSON.parse(await write()).version, 2)
    assert.deepEqual(await open(2), { run: true, hung: false, first: false }, 'a new version is not touched by the old mark')
    assert.equal((await env.http(`/topics/p/visuals/${pdf}/open`, { method: 'POST', body: JSON.stringify({ version: 1 }) })).status, 409, 'only the shown version opens')
    assert.deepEqual(await (await env.http(`/topics/p/visuals/${pdf}/rollback`, { method: 'POST' })).json(), { version: 1 })
    assert.deepEqual(await open(1), { run: false, hung: true, first: false }, 'rolling back to the hung version still finds it hung')
    assert.equal(JSON.parse(await env.call('visual_look', { itemId: pdf })).hung, true)
  } finally { await env.close() }
})
