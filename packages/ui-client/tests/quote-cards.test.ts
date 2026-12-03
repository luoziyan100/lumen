/**
 * [INPUT]: the conversation projection (processTimeline) over native Mastra message parts, the real QuoteCardRow and quoteState (React DOM + jsdom) over a hand-built sediment state
 * [OUTPUT]: the quote card of `/takeaway` (2026-12-03): one sediment_quote call projects one card in three forms (completed with offerId and the words; failed with Mastra's stored errorText; running from the live
 *           tool), the tool never lands in the process trail; the card reads its state from the service: pending shows the OfferRow (struck fragments, restore, Keep with the final words, Dismiss),
 *           an entry carrying the card's offerId shows 「已留下」 (another keep of the same message does not), an offer gone after a newer load shows 「不要了」, and neither takes a click; a gone offer before a newer load stays waiting
 * [POS]: unit evidence for task 2026-12-03-lumen-takeaway-command's D; the browser half (both places in sync over the real service) is scripts/sprite/ui-assert-takeaway.mts
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { register } from 'node:module'
import { createElement, act } from 'react'
import { JSDOM } from 'jsdom'
import type { MastraDBMessage } from '@mastra/client-js'

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true })
for (const name of ['window', 'document', 'HTMLElement', 'Element', 'Node', 'MutationObserver', 'getComputedStyle', 'navigator', 'requestAnimationFrame', 'cancelAnimationFrame']) {
  Object.defineProperty(globalThis, name, { configurable: true, value: typeof dom.window[name as keyof typeof dom.window] === 'function' && /AnimationFrame/.test(name) ? (dom.window[name as keyof typeof dom.window] as Function).bind(dom.window) : dom.window[name as keyof typeof dom.window] })
}
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
Object.defineProperty(window, 'matchMedia', { value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) })
register('./helpers/tsx-loader.mjs', import.meta.url)
const S = (await import('./helpers/zh.ts')).zh.studio
const { processTimeline } = await import('../src/mastra/views/conversation/process/project.ts')
const { QuoteCardRow, quoteState } = await import('../src/mastra/studio/Takeaways.tsx')
const { createRoot } = await import('react-dom/client')
type QuoteCard = import('../src/mastra/views/conversation/process/project.ts').QuoteCard
type SedimentState = import('../src/mastra/studio/useSediment.ts').SedimentState

const message = (id: string, parts: MastraDBMessage['content']['parts'], role: MastraDBMessage['role'] = 'assistant'): MastraDBMessage => ({ id, role, createdAt: new Date(), content: { format: 2, parts } })
const call = (id: string, args: Record<string, unknown>, result?: Record<string, unknown>) =>
  ({ type: 'tool-invocation', toolInvocation: { toolCallId: id, toolName: 'sediment_quote', args, ...(result ? { state: 'result', result } : { state: 'call' }) } }) as MastraDBMessage['content']['parts'][number]

const ORIGINAL = '我觉得那个注意力就是对齐吧'
const offer = { id: 'o1', topicId: 't', threadId: 't:a', messageId: 'u2', text: '注意力就是对齐', original: ORIGINAL, createdAt: '',
  fragments: [{ start: 0, end: 5, text: '我觉得那个' }, { start: 12, end: 13, text: '吧' }], elementIds: [] }
const entry = { id: 'e1', topicId: 't', text: '那个注意力就是对齐', origin: 'quoted', state: 'unverified', links: [], createdAt: '', updatedAt: '', offerId: 'o1',
  quote: { threadId: 't:a', messageId: 'u2', original: ORIGINAL, fragments: [] } }

test('sediment_quote projects one quote card: completed (offerId, words, source message), failed (Mastra\'s stored output-error and its errorText), running (live tool); never a process step', () => {
  const history = [
    message('u1', [{ type: 'text', text: '/takeaway' }], 'user'),
    message('a1', [{ type: 'tool-invocation', toolInvocation: { toolCallId: 'q0', toolName: 'sediment_quote', args: { text: '/takeaway' }, state: 'output-error', errorText: '递回的不是原话：text 必须能由这段对话里某句用户原话只删字得到' } } as never, { type: 'text', text: '还没到。' }]),
    message('u2', [{ type: 'text', text: ORIGINAL }], 'user'),
    message('a2', [call('q1', { text: '注意力就是对齐' }, { offerId: 'o1', offered: '注意力就是对齐', from: 'u2', note: '' }), { type: 'text', text: '递回去了' }]),
  ]
  const cards = processTimeline(history, null).filter((row): row is QuoteCard => row.kind === 'quote')
  assert.deepEqual(cards.map(card => [card.id, card.status, card.offerId ?? null, card.text]), [
    ['q0', 'failed', null, '/takeaway'],
    ['q1', 'completed', 'o1', '注意力就是对齐'],
  ])
  assert.match(cards[0]!.error!, /递回的不是原话/)
  assert.ok(!processTimeline(history, null).some(row => row.kind === 'process'), 'the quote is a card, not a process step')
  const live = [message('u3', [{ type: 'text', text: '再递一次' }], 'user')]
  const display = { isRunning: true, activeTools: { q2: { name: 'sediment_quote', args: { text: '注意力' }, status: 'running' } } } as never
  const running = processTimeline(live, display).filter((row): row is QuoteCard => row.kind === 'quote')
  assert.deepEqual(running.map(card => [card.id, card.status, card.running, card.text]), [['q2', 'running', true, '注意力']])
})

test('quoteState reads the service: pending while listed, kept once an entry carries its offerId, gone only after a newer load', () => {
  const card = { offerId: 'o1' }
  assert.equal(quoteState(card, { items: [], offers: [offer], loadedAt: 5 }, 10).kind, 'pending')
  assert.equal(quoteState(card, { items: [entry as never], offers: [], loadedAt: 5 }, 10).kind, 'kept')
  assert.equal(quoteState({ offerId: 'o2' }, { items: [entry as never], offers: [], loadedAt: 11 }, 10).kind, 'gone', 'a keep of the same message from another offer is not this card\'s')
  assert.equal(quoteState(card, { items: [], offers: [], loadedAt: 5 }, 10).kind, 'waiting', 'a load before the call completed proves nothing')
  assert.equal(quoteState(card, { items: [], offers: [], loadedAt: 11 }, 10).kind, 'gone')
  assert.equal(quoteState({}, { items: [{ ...entry, offerId: null } as never], offers: [offer], loadedAt: 11 }, 0).kind, 'gone', 'a card without offerId claims neither an offer nor an old entry')
})

test('QuoteCardRow: pending is the OfferRow (restore a fragment, Keep sends the final words; Dismiss), kept and gone take no click, failed shows its reason', async () => {
  const kept: [string, string][] = [], dismissed: string[] = []
  const sediment = (over: Partial<SedimentState>): SedimentState => ({ items: [], offers: [], unsupported: false, loadedAt: 1, error: '', revConflict: false, refresh() {},
    async create() { return true }, async confirm(offerId, text) { kept.push([offerId, text]); return true }, async dismiss(offerId) { dismissed.push(offerId) },
    async edit() { return true }, async remove() { return true }, ...over })
  const card: QuoteCard = { kind: 'quote', id: 'q1', offerId: 'o1', text: '注意力就是对齐', running: false, status: 'completed' }
  const element = document.createElement('div'); document.body.append(element)
  const root = createRoot(element)
  const render = (state: SedimentState, shown: QuoteCard = card) => act(async () => root.render(createElement(QuoteCardRow, { card: shown, sediment: state })))
  try {
    await render(sediment({ offers: [offer] }))
    assert.equal(element.querySelector('[data-testid=quote-card]')!.getAttribute('data-state'), 'pending')
    const struck = [...element.querySelectorAll<HTMLButtonElement>('.sediment-strike')]
    assert.deepEqual(struck.map(node => node.textContent), ['我觉得那个', '吧'])
    await act(async () => struck[0]!.click())
    const [keep, dismiss] = [...element.querySelectorAll<HTMLButtonElement>('.sediment-offer-actions button')]
    assert.deepEqual([keep!.textContent, dismiss!.textContent], [S.sediment.offerKeep, S.sediment.offerDismiss])
    await act(async () => keep!.click())
    assert.deepEqual(kept, [['o1', '我觉得那个注意力就是对齐']], 'Keep sends the words with the restored fragment')
    await act(async () => dismiss!.click())
    assert.deepEqual(dismissed, ['o1'])

    await render(sediment({ items: [entry as never] }))
    assert.equal(element.querySelector('[data-testid=quote-card]')!.getAttribute('data-state'), 'kept')
    assert.equal(element.querySelector('.sediment-quote')!.textContent, '那个注意力就是对齐', 'the kept card shows the entry as kept')
    assert.equal(element.querySelector('.sediment-offer-state')!.textContent, S.sediment.offerKept)
    assert.equal(element.querySelectorAll('button').length, 0, 'a kept card takes no click')

    await render(sediment({ loadedAt: 2 }))
    assert.equal(element.querySelector('[data-testid=quote-card]')!.getAttribute('data-state'), 'gone')
    assert.equal(element.querySelector('.sediment-offer-state')!.textContent, S.sediment.offerGone)
    assert.equal(element.querySelectorAll('button').length, 0, 'a dismissed card takes no click')

    await render(sediment({}), { ...card, id: 'q0', offerId: undefined, status: 'failed', error: '递回的不是原话' })
    const failed = element.querySelector('.board-card-failed')!
    assert.ok(failed.textContent!.includes(S.sediment.quoteFailed) && failed.textContent!.includes('递回的不是原话'), failed.textContent!)
  } finally { await act(async () => root.unmount()); element.remove() }
})
