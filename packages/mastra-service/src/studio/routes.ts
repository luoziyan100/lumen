/**
 * [INPUT]: Hono, zod, the studio stores (sediment included), visual-routes (mounted as is), the research network, the native running/waiting projection and the idle guard archiving waits on
 * [OUTPUT]: studioRoutes: topics; readings (the topic's list and one material's reading with its half-step, ETag-tagged; the user's only write is dismissing the half-step; opening one is recorded in reading_opens, an accepted question about one in reading_asks (with its block id when it has one));
 *           the global concept map (GET /concepts: every node with a mention and the edges between them with depth computed from those two records and the sources, never from conversation text (R25), narrowed to a topic or a material by query, ETag-tagged; GET /concepts/search?q= the same name and alias search as concept_view (for the user's merge target); GET /concepts/:id one node whole; the visual routes of visual-routes.ts (bets, rollback, looks);
 *           PATCH renames it as the user's name; POST /concepts/:id/merge folds it into { into } (names become the target's aliases, no tombstone; a builds_on cycle is refused); DELETE removes it with its mentions and edges and tombstones its names — the AI writes only through concept_write); usage (H7: open / first_action rows); sheets (ETag-tagged; the list carries the user's selection and the running turn's target; storing the selection; the ＋ sheet becomes the selection; the user deletes one, R17); the canvas (the scene by ETag, the user's save, the app's commit of an AI op, restore/dismiss of AI erasures, the viewport, image files, the latest glance, which sheet holds an element); sediment entries create/list/edit/delete with offer confirm/dismiss (R13: user HTTP only) and per-sheet invites; the library upload/link routes (arXiv links fetch the PDF), originals and their on-disk location (for the native "open in system" check); topic references
 * [POS]: the product routes behind auth; the user draws through the canvas routes, the AI only through board tools (R4) — an op commit only carries what the app laid out for that op, and the store re-checks the AI's rules; and no reading-write route — readings and half-steps only through the AI's tools, the user only dismisses a half-step; sheet deletion lives only here, the AI has no such tool (R17); so does sediment entry text (S2)
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { createHash } from 'node:crypto'
import { Hono, type Context } from 'hono'
import { z } from 'zod'
import type { ResearchHttp } from '../research/http.ts'
import { StudioError } from './errors.ts'
import { errorBody } from '../http/error-codes.ts'
import type { Studio } from './studio.ts'
import type { Topic } from './types.ts'
import { USAGE_KINDS } from './usage.ts'
import { visualRoutes } from './visual-routes.ts'

const id = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/)
const title = z.string().trim().min(1).max(200)
const topicCreate = z.object({ title }).strict()
// The store trims a new title and refuses an empty one with its own code (R18), so the patch takes it untrimmed
const topicPatch = z.object({ title: z.string().max(200).optional(), archived: z.boolean().optional() }).strict().refine(value => Object.keys(value).length > 0)
const sheetCreate = z.object({ title: title.optional() }).strict()
const sedimentCreate = z.union([
  z.object({ offerId: z.string().min(1).max(128), text: z.string().max(600).optional(), blocks: z.array(z.object({ id: z.string().min(1).max(128), rev: z.number().int().min(1) })).max(8).optional() }).strict(),
  z.object({ text: z.string().max(600), blocks: z.array(z.object({ id: z.string().min(1).max(128), rev: z.number().int().min(1) })).max(8).optional() }).strict(),
])
const sedimentEdit = z.object({ text: z.string().max(600) }).strict()
const selection = z.object({ sheetId: z.string().min(1).max(128) }).strict()
// Canvas bodies: elements are checked one by one in the store (id, type, version, size); files are data URLs
const canvasFile = z.object({ id: z.string().min(1).max(128), mimeType: z.string().max(64), dataURL: z.string() }).passthrough()
  .transform(file => ({ id: file.id, mimeType: file.mimeType, dataURL: file.dataURL }))
const canvasSave = z.object({ elements: z.array(z.unknown()), files: z.array(canvasFile).optional() }).strict()
const viewport = z.object({ x: z.number().finite(), y: z.number().finite(), width: z.number().finite().positive(), height: z.number().finite().positive() }).strict()
const glance = z.object({ sceneVersion: z.number().int().min(0), dataURL: z.string().startsWith('data:image/png;base64,').max(3 * 1024 * 1024) }).strict()
const sheetParam = (c: Context) => z.string().min(1).max(128).parse(c.req.param('sheetId'))
const link = z.object({ url: z.string().url(), topicId: id.optional() }).strict()
const reference = z.object({ itemId: z.string().min(1).max(128) }).strict()
const usage = z.object({ kind: z.enum(USAGE_KINDS), topicId: id }).strict()
const conceptId = z.string().regex(/^c[0-9a-f]{10}$/)
const conceptFilter = z.object({ topicId: id.optional(), itemId: z.string().min(1).max(128).optional() }).strict()
const conceptRename = z.object({ name: z.string().max(80) }).strict()
const conceptMerge = z.object({ into: conceptId }).strict()
const conceptSearch = z.object({ q: z.string().trim().min(1).max(80) }).strict()
const readingAsk = z.object({ blockId: z.string().min(1).max(128).optional() }).strict()
const archived = z.enum(['true', 'false', 'all']).default('false').transform(value => value === 'all' ? value : value === 'true')

type Activity = () => Promise<Map<string, { running: boolean; waiting: boolean }>>
type WhileIdle = <T>(topicId: string, taskId: string | null, work: () => Promise<T> | T) => Promise<T>

/** The topic's status light: folds the running/waiting state of every conversation (resourceId = topicId:taskId) into one. */
function withActivity(topics: Topic[], states: Map<string, { running: boolean; waiting: boolean }> | undefined): Topic[] {
  return topics.map(topic => {
    let running = false, waiting = false
    for (const [resourceId, state] of states ?? []) {
      if (!resourceId.startsWith(`${topic.id}:`)) continue
      running ||= state.running
      waiting ||= state.waiting
    }
    return { ...topic, running, waiting }
  })
}

function tagged(c: Context, body: unknown) {
  const etag = `"${createHash('sha1').update(JSON.stringify(body)).digest('hex')}"`
  c.header('ETag', etag)
  c.header('Cache-Control', 'no-cache')
  if (c.req.header('If-None-Match') === etag) return c.body(null, 304)
  return c.json(body)
}

export function studioRoutes(options: { studio: Studio; http: ResearchHttp; activity?: Activity; whileIdle?: WhileIdle }) {
  const { topics, board, sediment, readings, steps, usage: usageEvents, library, concepts } = options.studio
  const app = new Hono()
  app.onError((error, c) => {
    if (error instanceof StudioError) return c.json(errorBody(error.message, error.code, error.params, error.detail), error.status)
    if (error instanceof z.ZodError || error instanceof SyntaxError) return c.json(errorBody('请求格式不对，请检查后重试', 'request.invalid'), 400)
    throw error
  })

  // ---- Topics and their status lights ----
  app.get('/topics', async c => c.json({ items: withActivity(topics.list(archived.parse(c.req.query('archived'))), await options.activity?.()) }))
  app.post('/topics', async c => c.json(topics.create(topicCreate.parse(await c.req.json()).title), 201))
  app.get('/topics/:topicId', async c => c.json(withActivity([topics.get(id.parse(c.req.param('topicId')))], await options.activity?.())[0]))
  app.patch('/topics/:topicId', async c => {
    const topicId = id.parse(c.req.param('topicId')), patch = topicPatch.parse(await c.req.json())
    // R19: archiving waits until no conversation runs or waits (409 topic.running); renaming works while one runs (R18)
    const update = () => topics.update(topicId, patch)
    return c.json(patch.archived && options.whileIdle ? await options.whileIdle(topicId, null, update) : update())
  })

  // ---- Sheets: read-only for the user; ＋ opens one ----
  app.get('/topics/:topicId/sheets', async c => {
    const topicId = id.parse(c.req.param('topicId'))
    topics.get(topicId)
    // ---- No live sheet (all folded) is not an error: writable is null and the UI invites the ＋ ----
    let writable: string | null = null
    try { writable = board.writableSheet(topicId).id } catch (error) { if (!(error instanceof StudioError) || error.status !== 409) throw error }
    // ---- R16: selected = where the next message writes; target = where the run in progress writes (only while it runs or waits) ----
    const states = await options.activity?.()
    const target = board.runTargets(topicId).find(row => { const state = states?.get(row.threadId); return state?.running || state?.waiting })
    return c.json({ items: board.sheets(topicId), writable, selected: board.selectedSheet(topicId)?.id ?? null, target: target?.sheetId ?? null })
  })
  app.put('/topics/:topicId/selection', async c => {
    const topicId = id.parse(c.req.param('topicId'))
    topics.get(topicId)
    board.select(topicId, selection.parse(await c.req.json()).sheetId)
    return c.json({ selected: board.selectedSheet(topicId)?.id ?? null })
  })
  app.post('/topics/:topicId/sheets', async c => {
    const topicId = id.parse(c.req.param('topicId'))
    topics.get(topicId)
    return c.json(board.createSheet(topicId, sheetCreate.parse(await c.req.json().catch(() => ({}))).title), 201)
  })
  // ---- R17: only the user deletes. A sheet with blocks needs ?confirm=true; the target of a run that runs or waits cannot go ----
  app.delete('/topics/:topicId/sheets/:sheetId', async c => {
    const topicId = id.parse(c.req.param('topicId')), sheetId = z.string().min(1).max(128).parse(c.req.param('sheetId'))
    topics.get(topicId)
    const since = new Date().toISOString(), states = await options.activity?.()
    const busy = new Set([...states ?? []].filter(([, state]) => state.running || state.waiting).map(([threadId]) => threadId))
    return c.json(board.deleteSheet(topicId, sheetId, { confirmed: c.req.query('confirm') === 'true', busy, since }))
  })

  // ---- The co-drawn canvas (2026-11-19). The user draws through these routes; the AI only through board tools, whose draws the app lays out and commits here ----
  app.get('/sheets/:sheetId/canvas', c => tagged(c, board.canvas.scene(board.sheet(sheetParam(c)))))
  app.put('/sheets/:sheetId/canvas', async c => {
    const sheet = board.sheet(sheetParam(c))
    if (sheet.state !== 'live') throw new StudioError('这张白板已经收起，只读', 409, 'board.sheet_closed')
    const body = canvasSave.parse(await c.req.json())
    return c.json(board.canvas.save(sheet.id, body.elements, body.files))
  })
  app.post('/sheets/:sheetId/ops/:opId', async c => {
    const sheet = board.sheet(sheetParam(c)), body = canvasSave.parse(await c.req.json())
    return c.json(board.canvas.commit(sheet.id, z.string().min(1).max(64).parse(c.req.param('opId')), body.elements, body.files))
  })
  app.post('/sheets/:sheetId/erasures/restore', c => c.json(board.canvas.restore(board.sheet(sheetParam(c)).id)))
  app.post('/sheets/:sheetId/erasures/dismiss', c => { board.canvas.dismiss(board.sheet(sheetParam(c)).id); return c.body(null, 204) })
  app.put('/sheets/:sheetId/viewport', async c => {
    const sheet = board.sheet(sheetParam(c))
    board.canvas.setViewport(sheet.id, viewport.parse(await c.req.json()))
    return c.body(null, 204)
  })
  // ---- Q6: the app's latest PNG of the sheet, overwritten; the model sees it only through the glance processor ----
  app.put('/sheets/:sheetId/glance', async c => {
    const sheet = board.sheet(sheetParam(c)), body = glance.parse(await c.req.json())
    board.canvas.setGlance(sheet.id, body.sceneVersion, Buffer.from(body.dataURL.slice('data:image/png;base64,'.length), 'base64'))
    return c.body(null, 204)
  })
  // ---- A conversation card's element: its sheet within the topic, or 404 when it is gone (erased, its sheet deleted, a retired block id, another topic's) ----
  app.get('/topics/:topicId/elements/:elementId', c => {
    const topicId = id.parse(c.req.param('topicId'))
    topics.get(topicId)
    const sheetId = board.canvas.locate(topicId, z.string().min(1).max(128).parse(c.req.param('elementId')))
    if (!sheetId) throw new StudioError('白板上没有这个元素了', 404, 'board.element_missing')
    return c.json({ sheetId })
  })
  app.get('/sheets/:sheetId/files/:fileId', c => {
    const file = board.canvas.file(board.sheet(sheetParam(c)).id, z.string().min(1).max(128).parse(c.req.param('fileId')))
    c.header('Cache-Control', 'private, max-age=31536000, immutable')
    return c.json(file)
  })

  // ---- Sediment (R13): entries only through user HTTP here; the AI can only hand an offer back, and confirming uses this same create route ----
  app.get('/topics/:topicId/sediment', c => {
    const topicId = id.parse(c.req.param('topicId'))
    topics.get(topicId)
    return c.json(sediment.list(topicId))
  })
  app.post('/topics/:topicId/sediment', async c => {
    const topicId = id.parse(c.req.param('topicId'))
    topics.get(topicId)
    const input = sedimentCreate.parse(await c.req.json())
    // offerId confirms an offer the AI handed back; text is the user's final wording after the strikethrough choices (S9) and the store re-checks it. Otherwise this is a hand-written line
    const entry = 'offerId' in input
      ? sediment.offerConfirm(topicId, input.offerId, input.text, input.blocks)
      : sediment.create(topicId, { text: input.text, origin: 'typed', blocks: input.blocks })
    return c.json(entry, 201)
  })
  app.patch('/topics/:topicId/sediment/:entryId', async c => {
    const topicId = id.parse(c.req.param('topicId'))
    topics.get(topicId)
    return c.json(sediment.edit(topicId, z.string().min(1).max(128).parse(c.req.param('entryId')), sedimentEdit.parse(await c.req.json()).text))
  })
  app.delete('/topics/:topicId/sediment/:entryId', c => {
    const topicId = id.parse(c.req.param('topicId'))
    topics.get(topicId)
    sediment.remove(topicId, z.string().min(1).max(128).parse(c.req.param('entryId')))
    return c.body(null, 204)
  })
  app.delete('/topics/:topicId/sediment/offers/:offerId', c => {
    const topicId = id.parse(c.req.param('topicId'))
    topics.get(topicId)
    sediment.offerDismiss(topicId, z.string().min(1).max(128).parse(c.req.param('offerId')))
    return c.body(null, 204)
  })
  // ---- A sheet's sediment invite (S4/S9c: the UI sits it above the full-board input) ----
  app.get('/sheets/:sheetId/invite', c => {
    const sheetId = z.string().min(1).max(128).parse(c.req.param('sheetId'))
    board.sheet(sheetId)
    return c.json({ invite: sediment.inviteOf(sheetId) })
  })

  // ---- Readings (P1-2): read-only here, the AI writes them only through reading_write. The list says which materials have one; a reading is ETag-tagged like a sheet ----
  app.get('/topics/:topicId/readings', c => {
    const topicId = id.parse(c.req.param('topicId'))
    topics.get(topicId)
    return c.json({ items: readings.list(topicId) })
  })
  app.get('/topics/:topicId/readings/:itemId', c => {
    const topicId = id.parse(c.req.param('topicId')), itemId = z.string().min(1).max(128).parse(c.req.param('itemId'))
    topics.get(topicId)
    const reading = readings.view(topicId, itemId)
    if (!reading) throw new StudioError('这份材料在这个主题里还没有解读', 404, 'reading.not_found', { itemId })
    return tagged(c, reading)
  })
  app.delete('/topics/:topicId/readings/:itemId/step', c => {
    const topicId = id.parse(c.req.param('topicId')), itemId = z.string().min(1).max(128).parse(c.req.param('itemId'))
    topics.get(topicId)
    if (!steps.dismiss(topicId, itemId)) throw new StudioError('这份材料在这个主题里还没有解读', 404, 'reading.not_found', { itemId })
    return c.body(null, 204)
  })

  app.post('/topics/:topicId/readings/:itemId/open', c => {
    const topicId = id.parse(c.req.param('topicId')), itemId = z.string().min(1).max(128).parse(c.req.param('itemId'))
    topics.get(topicId)
    if (!usageEvents.readingOpened(topicId, itemId)) throw new StudioError('这份材料在这个主题里还没有解读', 404, 'reading.not_found', { itemId })
    return c.body(null, 204)
  })

  app.post('/topics/:topicId/readings/:itemId/ask', async c => {
    const topicId = id.parse(c.req.param('topicId')), itemId = z.string().min(1).max(128).parse(c.req.param('itemId'))
    const { blockId } = readingAsk.parse(await c.req.json().catch(() => ({})))
    topics.get(topicId)
    if (!usageEvents.readingAsked(topicId, itemId, blockId ?? null)) throw new StudioError('这份材料在这个主题里还没有解读', 404, 'reading.not_found', { itemId })
    return c.body(null, 204)
  })

  app.route('/', visualRoutes(options.studio))

  app.get('/concepts', c => {
    const filter = conceptFilter.parse(c.req.query())
    if (filter.topicId) topics.get(filter.topicId)
    return tagged(c, concepts.graph(filter))
  })
  app.get('/concepts/search', c => c.json({ matches: concepts.search(conceptSearch.parse(c.req.query()).q) }))
  app.get('/concepts/:conceptId', c => tagged(c, concepts.detail(conceptId.parse(c.req.param('conceptId')))))
  app.patch('/concepts/:conceptId', async c => c.json(concepts.rename(conceptId.parse(c.req.param('conceptId')), conceptRename.parse(await c.req.json()).name)))
  app.post('/concepts/:conceptId/merge', async c => c.json(concepts.merge(conceptId.parse(c.req.param('conceptId')), conceptMerge.parse(await c.req.json()).into)))
  app.delete('/concepts/:conceptId', c => {
    concepts.remove(conceptId.parse(c.req.param('conceptId')))
    return c.body(null, 204)
  })

  app.post('/usage', async c => {
    const body = usage.parse(await c.req.json())
    topics.get(body.topicId)
    usageEvents.record(body.kind, body.topicId)
    return c.body(null, 204)
  })

  // ---- S14 speech habits: one global table, read-only for the user and deletable line by line; the AI has no tool that writes it ----
  app.get('/speech-habits', c => c.json({ items: sediment.habits() }))
  app.delete('/speech-habits/:fragment', c => {
    sediment.habitRemove(z.string().min(1).max(280).parse(c.req.param('fragment')))
    return c.body(null, 204)
  })

  // ---- Library: upload or paste a link; a topicId references it into this topic in passing ----
  app.get('/library', c => c.json({ items: library.list() }))
  app.post('/library', async c => {
    let added: Awaited<ReturnType<typeof library.add>>, topicId: string | undefined
    if (c.req.header('Content-Type')?.includes('multipart/form-data')) {
      const form = await c.req.formData().catch(() => null)
      if (!form) throw new StudioError('上传内容不完整，请重新选择文件后重试', 400, 'library.upload_incomplete')
      const file = form.get('file')
      if (!(file instanceof File)) throw new StudioError('请选择一个文件', 400, 'library.no_file')
      const topic = form.get('topicId')
      topicId = typeof topic === 'string' && topic ? id.parse(topic) : undefined
      if (topicId) topics.get(topicId)
      added = await library.add({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()), mediaType: file.type || undefined, addedBy: 'you' })
    } else {
      const input = link.parse(await c.req.json())
      topicId = input.topicId
      if (topicId) topics.get(topicId)
      added = await library.addLink(input.url, options.http, 'you', c.req.raw.signal)
    }
    const referenced = topicId ? (topics.reference(topicId, added.item.id), true) : false
    return c.json({ item: added.item, created: added.created, referenced }, added.created ? 201 : 200)
  })
  app.get('/library/:itemId/content', async c => {
    const item = library.get(z.string().min(1).max(128).parse(c.req.param('itemId')))
    const etag = `"${item.sha256}"`
    c.header('ETag', etag)
    c.header('Cache-Control', 'no-cache')
    if (c.req.header('If-None-Match') === etag) return c.body(null, 304)
    // ---- Originals answer with their upload type; HTML/SVG must not run script on the service origin — the reader renders them sandboxed ----
    c.header('Content-Type', item.mediaType)
    c.header('X-Content-Type-Options', 'nosniff')
    c.header('Content-Security-Policy', 'sandbox')
    return c.body(new Uint8Array(await library.read(item)))
  })

  // ---- An original's on-disk location: looked up by item id only; the service gives the path and the native layer re-checks it is a regular file under library/, so a page cannot pass an arbitrary path (L5) ----
  app.get('/library/:itemId/location', async c => c.json(await library.location(library.get(z.string().min(1).max(128).parse(c.req.param('itemId'))))))

  // ---- Topic references: originals stay put, only references come and go ----
  app.get('/topics/:topicId/materials', c => c.json({ items: topics.materials(id.parse(c.req.param('topicId'))) }))
  app.post('/topics/:topicId/materials', async c => {
    const topicId = id.parse(c.req.param('topicId')), { itemId } = reference.parse(await c.req.json())
    return c.json({ referenced: topics.reference(topicId, itemId) }, 201)
  })
  app.delete('/topics/:topicId/materials/:itemId', c => {
    const removed = topics.unreference(id.parse(c.req.param('topicId')), z.string().min(1).max(128).parse(c.req.param('itemId')))
    if (!removed) throw new StudioError('这个主题没有引用这份材料', 404, 'topic.material_not_referenced')
    return c.body(null, 204)
  })
  return app
}
