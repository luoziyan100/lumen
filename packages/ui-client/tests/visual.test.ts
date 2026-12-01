/**
 * [INPUT]: the visual's two model texts (MODEL_TEXT.visualMake / visualFix in i18n/locales/model.ts), its refresh helpers (components/visual/useVisuals.ts), the service's userWords (mastra-service studio/reading-question.ts),
 *          both UI catalogs
 * [OUTPUT]: evidence that the program's two visual messages (「做可视化」 and 「请 AI 修正」) carry no words of the person on the service side; that the refresh signal lists completed visual_write calls only
 *           and the follow target is the current turn's latest completed write; that both catalogs name the three visual tools and the five visual error codes
 * [POS]: the visual view's mechanism tests without a browser; the view itself is proven in scripts/sprite/ui-assert-visuals.mts (Chromium and WebKit)
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement, act } from 'react'
import { JSDOM } from 'jsdom'
import type { MastraDBMessage } from '@mastra/client-js'
import { LumenApi } from '../src/mastra/data/client.ts'
import { MODEL_TEXT } from '../src/i18n/locales/model.ts'
import { pageErrorText } from '../src/components/codeFrame.ts'
import { userWords } from '../../mastra-service/src/studio/reading-question.ts'
import { latestVisualWrite, useVisuals, visualSignal, type VisualsState } from '../src/components/visual/useVisuals.ts'
import { useReading, type ReadingState } from '../src/mastra/studio/useReading.ts'
import { en } from '../src/i18n/locales/en.ts'
import { zh } from '../src/i18n/locales/zh.ts'

const user = (id: string, text: string) => ({ id, role: 'user', createdAt: new Date(), content: { format: 2, parts: [{ type: 'text', text }] } }) as unknown as MastraDBMessage
const tool = (id: string, toolName: string, args: unknown, result?: unknown) => ({ id, role: 'assistant', createdAt: new Date(), content: { format: 2, parts: [{ type: 'tool-invocation',
  toolInvocation: { state: result === undefined ? 'call' : 'result', toolCallId: `call-${id}`, toolName, args, ...(result === undefined ? {} : { result }) } }] } }) as unknown as MastraDBMessage

test('the visual messages are the program\'s words, never the person\'s', () => {
  assert.equal(userWords(MODEL_TEXT.visualMake('圆上的点（第二版）', 'item-1')), '')
  assert.equal(userWords(MODEL_TEXT.visualFix('圆上的点', 2, 'TypeError: x is undefined\n  at page', 'item-1')), '')
  assert.equal(userWords(MODEL_TEXT.visualFix('圆上的点', 2, pageErrorText({ message: 'Error: broken-on-purpose', line: 31, column: 9 }, '<p>a</p>\n<p>b</p>'), 'item-1')), '')
  assert.match(MODEL_TEXT.visualFix('t', 1, 'e'.repeat(2000), 'i'), /^可视化页面运行出错：《t》第 1 版\n\ne{1600}\n\n/)
})

test('refresh signal and follow target', () => {
  const messages = [
    user('u1', 'first'),
    tool('a', 'visual_write', { itemId: 'old' }, { version: 1 }),
    user('u2', 'second'),
    tool('b', 'visual_write', { itemId: 'p1' }, { version: 1 }),
    tool('c', 'visual_write', { itemId: 'p2' }, { error: 'refused' }),
    tool('d', 'visual_write', { itemId: 'p3' }),
    tool('e', 'reading_write', { itemId: 'p4' }, { ok: true }),
  ]
  assert.equal(visualSignal(messages), 'call-a,call-b')
  assert.deepEqual(latestVisualWrite(messages), { callId: 'call-b', itemId: 'p1' })
  assert.equal(latestVisualWrite([...messages, user('u3', 'third')]), null, 'a newer user message ends the turn')
})

test('both catalogs name the visual tools and errors', () => {
  for (const catalog of [zh, en]) {
    for (const name of ['visual_guide', 'visual_write', 'visual_look']) assert.ok(catalog.process.toolNames[name], name)
    const reasons = catalog.errors as Record<string, unknown>
    for (const code of ['visual.not_found', 'visual.invalid', 'visual.no_previous', 'visual.version_stale', 'visual.bet_invalid']) assert.ok(reasons[code], code)
  }
})

test('useVisuals and useReading clear stale ETag when switching away to an empty paper and back', async () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' })
  const saved: Record<string, PropertyDescriptor | undefined> = {}
  for (const name of ['window', 'document', 'HTMLElement', 'Element', 'Node', 'navigator']) {
    saved[name] = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { configurable: true, value: dom.window[name as keyof typeof dom.window] })
  }
  const origAct = (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT
  const origFetch = globalThis.fetch
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  try {
    const { createRoot } = await import('react-dom/client')
    const json = (body: unknown, headers: Record<string, string> = {}) =>
      new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json', ...headers } })
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input), headers = new Headers(init?.headers), inm = headers.get('If-None-Match')
      if (url.endsWith('/visuals')) return json({ items: [{ itemId: 'paper-a', version: 1, title: 'Vis A', updatedAt: '2026-12-01T00:00:00Z' }] })
      if (url.endsWith('/visuals/paper-a')) {
        if (inm === '"vis-a"') return new Response(null, { status: 304 })
        return json({ id: 'v1', topicId: 't1', itemId: 'paper-a', version: 1, previous: null, title: 'Vis A', html: '<p/>', source: '<p/>', files: {}, questions: [], bets: {}, author: 'ai', threadId: null, runId: null, createdAt: '', updatedAt: '2026-12-01T00:00:00Z' }, { ETag: '"vis-a"' })
      }
      if (url.endsWith('/readings')) return json({ items: [{ itemId: 'paper-a', title: 'Read A', updatedAt: '2026-12-01T00:00:00Z', sectionCount: 1 }] })
      if (url.endsWith('/readings/paper-a')) {
        if (inm === '"read-a"') return new Response(null, { status: 304 })
        return json({ id: 'r1', topicId: 't1', itemId: 'paper-a', itemTitle: 'Read A', title: 'Read A', paragraphs: [], updatedAt: '2026-12-01T00:00:00Z' }, { ETag: '"read-a"' })
      }
      return new Response(null, { status: 404 })
    }) as typeof fetch

    const api = new LumenApi({ baseUrl: 'http://127.0.0.1:9', token: 'test-token' })
    let vis!: VisualsState, rd!: ReadingState
    function Harness({ itemId }: { itemId: string }) {
      vis = useVisuals(api, 't1', itemId, '', false)
      rd = useReading(api, 't1', itemId, '', false)
      return null
    }
    const host = dom.window.document.createElement('div')
    dom.window.document.body.appendChild(host)
    const root = createRoot(host)
    const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise(r => setTimeout(r, 10)) }) }

    await act(async () => { root.render(createElement(Harness, { itemId: 'paper-a' })) })
    await settle()
    assert.equal(vis.visual?.itemId, 'paper-a')
    assert.equal(rd.reading?.itemId, 'paper-a')

    // Switch to a paper that has neither a visual nor a reading yet
    await act(async () => { root.render(createElement(Harness, { itemId: 'paper-b' })) })
    await settle()
    assert.equal(vis.visual, null)
    assert.equal(rd.reading, null)

    // Switch back to paper-a: must refetch instead of getting stuck on null from a stale 304
    await act(async () => { root.render(createElement(Harness, { itemId: 'paper-a' })) })
    await settle()
    assert.equal(vis.visual?.itemId, 'paper-a', 'visual must return after switching away to an empty paper and back')
    assert.equal(rd.reading?.itemId, 'paper-a', 'reading must return after switching away to an empty paper and back')
    await act(async () => { root.unmount() })
  } finally {
    globalThis.fetch = origFetch
    ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = origAct
    for (const [name, desc] of Object.entries(saved)) {
      if (desc) Object.defineProperty(globalThis, name, desc)
      else delete (globalThis as Record<string, unknown>)[name]
    }
    dom.window.close()
  }
})
