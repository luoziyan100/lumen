/**
 * [INPUT]: Hono, zod, the studio's topic and visual stores, visuals.ts's limits
 * [OUTPUT]: visualRoutes: GET /topics/:topicId/visuals (which materials have a visual), GET …/visuals/:itemId (the shown version with the user's bets on it: `html` loop-guarded by visual-guard.ts for the frame to run, `source` the page as the model wrote it for the desktop to cut a runtime error's code frame from, ETag-tagged with ROUTE_VERSION and the guard's version so an older cached answer is fetched again, never the sealed answers),
 *           POST …/bets (one guess → the verdict and the reveal, recorded once per version and question), POST …/rollback (flip to the other kept version), POST …/look (the app's look at the shown version: PNG and self-check report),
 *           POST …/open (the breaker, before the app runs the shown version: { run, hung, first }; force runs a hung version anyway) and POST …/opened (the page answered, the opening mark goes)
 * [POS]: the user's side of the visual view, mounted by routes.ts under the same auth and error handler. There is no write route: versions come only from visual_write.
 *        The reveal leaves the service only as the answer to a bet, so neither the page nor the HTTP list can read an answer first
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { createHash } from 'node:crypto'
import { Hono, type Context } from 'hono'
import { z } from 'zod'
import { StudioError } from './errors.ts'
import { GUARD_VERSION, guardVisualHtml } from './visual-guard.ts'
import type { Studio } from './studio.ts'
import { VISUAL_LIMITS } from './visuals.ts'

const id = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/)
const item = z.string().min(1).max(128)
/** Raised whenever the GET's answer changes shape (2026-11-30: `source` added): part of the ETag, so a desktop holding an older answer asks again */
const ROUTE_VERSION = 1
const guess = z.union([z.string().min(1).max(200), z.number().finite(), z.object({ x: z.array(z.number().finite()).max(VISUAL_LIMITS.curvePoints), y: z.array(z.number().finite()).max(VISUAL_LIMITS.curvePoints) }).strict()])
const bet = z.object({ version: z.number().int().min(1), questionId: z.string().min(1).max(40), question: z.string().max(400), kind: z.enum(['choice', 'value', 'curve']), guess }).strict()
const look = z.object({
  version: z.number().int().min(1),
  png: z.string().startsWith('data:image/png;base64,').max(Math.ceil(VISUAL_LIMITS.png * 4 / 3) + 32).nullable(),
  width: z.number().int().min(1).max(8192), height: z.number().int().min(1).max(8192),
  report: z.record(z.string(), z.unknown()),
}).strict()
const opening = z.object({ version: z.number().int().min(1), force: z.boolean().optional() }).strict()
const opened = z.object({ version: z.number().int().min(1) }).strict()

function params(c: Context) {
  return { topicId: id.parse(c.req.param('topicId')), itemId: item.parse(c.req.param('itemId')) }
}

export function visualRoutes(studio: Studio) {
  const { topics, visuals } = studio
  const app = new Hono()

  app.get('/topics/:topicId/visuals', c => {
    const topicId = id.parse(c.req.param('topicId'))
    topics.get(topicId)
    return c.json({ items: visuals.list(topicId) })
  })
  app.get('/topics/:topicId/visuals/:itemId', c => {
    const { topicId, itemId } = params(c)
    topics.get(topicId)
    const visual = visuals.view(topicId, itemId)
    if (!visual) throw new StudioError('这份材料在这个主题里还没有可视化', 404, 'visual.not_found', { itemId })
    const etag = `"${createHash('sha1').update(`${ROUTE_VERSION}|${GUARD_VERSION}|${visual.id}|${visual.version}|${visual.updatedAt}|${Object.keys(visual.bets).sort().join(',')}`).digest('hex')}"`
    c.header('ETag', etag)
    c.header('Cache-Control', 'no-cache')
    if (c.req.header('If-None-Match') === etag) return c.body(null, 304)
    return c.json({ ...visual, html: guardVisualHtml(visual.html), source: visual.html })
  })
  app.post('/topics/:topicId/visuals/:itemId/bets', async c => {
    const { topicId, itemId } = params(c)
    topics.get(topicId)
    return c.json(visuals.bet(topicId, itemId, bet.parse(await c.req.json())))
  })
  app.post('/topics/:topicId/visuals/:itemId/rollback', c => {
    const { topicId, itemId } = params(c)
    topics.get(topicId)
    return c.json(visuals.rollback(topicId, itemId))
  })
  app.post('/topics/:topicId/visuals/:itemId/look', async c => {
    const { topicId, itemId } = params(c)
    topics.get(topicId)
    const body = look.parse(await c.req.json())
    const report = JSON.stringify(body.report)
    if (report.length > VISUAL_LIMITS.report) throw new StudioError('自检报告太大', 413, 'visual.invalid', { itemId })
    const png = body.png ? Buffer.from(body.png.slice('data:image/png;base64,'.length), 'base64') : null
    visuals.recordLook(topicId, itemId, { version: body.version, png: png ? new Uint8Array(png) : null, width: body.width, height: body.height, report: body.report })
    return c.body(null, 204)
  })
  app.post('/topics/:topicId/visuals/:itemId/open', async c => {
    const { topicId, itemId } = params(c)
    topics.get(topicId)
    const body = opening.parse(await c.req.json())
    return c.json(visuals.open(topicId, itemId, { version: body.version, force: body.force === true }))
  })
  app.post('/topics/:topicId/visuals/:itemId/opened', async c => {
    const { topicId, itemId } = params(c)
    topics.get(topicId)
    visuals.opened(topicId, itemId, opened.parse(await c.req.json()).version)
    return c.body(null, 204)
  })
  return app
}
