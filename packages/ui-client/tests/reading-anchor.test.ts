/**
 * [INPUT]: studio/reading-anchor's pure landing rules and place storage, a Map standing in for localStorage (and a throwing one for blocked storage)
 * [OUTPUT]: unit evidence for H6, one rule per test: a newer undismissed half-step wins; a newer last place wins over an older half-step; a place whose reading is gone lands nowhere;
 *           a block that no longer exists lands at the reading's top, as does a half-step dismissed meanwhile; storage that throws or holds junk loses only the landing;
 *           a run's auto-focus that is following a write cancels landing; nothing stored and no half-step keeps today's behaviour
 * [POS]: the pure half of the landing proof; ui-assert-reading.mts reloads a real page and checks where it lands
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Reading, ReadingSummary } from '../src/mastra/data/client.ts'

const store = new Map<string, string>()
const working = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value) }, removeItem: (key: string) => { store.delete(key) } }
Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: working })
const { landing, landingBlock, loadPlace, placeKey, savePlace } = await import('../src/mastra/studio/reading-anchor.ts')

const summary = (itemId: string, stepAt: string | null = null): ReadingSummary => ({ itemId, title: itemId, sections: 3, updatedAt: '2026-11-26T00:00:00.000Z', stepAt })
const reading = (itemId: string, blocks: string[], step: string | null = null) => ({ itemId, step: step ? { blockId: step, unknown: 'u', answerAt: { page: 1 }, createdAt: '' } : null,
  sections: [{ id: 's1', ord: 1, title: 'a', paragraphs: blocks.map(id => ({ id, text: id, source: { kind: 'inference' } })), updatedAt: '' }] }) as unknown as Reading

test('a half-step newer than the last place wins', () => {
  const place = { itemId: 'a', blockId: 'p3', at: '2026-11-26T10:00:00.000Z' }
  assert.deepEqual(landing(place, [summary('a'), summary('b', '2026-11-26T11:00:00.000Z')], false), { itemId: 'b', to: 'step' })
  assert.deepEqual(landing(null, [summary('a', '2026-11-26T09:00:00.000Z'), summary('b', '2026-11-26T11:00:00.000Z')], false), { itemId: 'b', to: 'step' }, 'the newest of several half-steps')
  assert.equal(landingBlock({ itemId: 'b', to: 'step' }, reading('b', ['p1', 'p2'], 'p2')), 'p2')
})

test('a last place newer than the half-step wins', () => {
  const place = { itemId: 'a', blockId: 'p3', at: '2026-11-26T12:00:00.000Z' }
  assert.deepEqual(landing(place, [summary('a'), summary('b', '2026-11-26T11:00:00.000Z')], false), { itemId: 'a', to: 'block', blockId: 'p3' })
  assert.equal(landingBlock({ itemId: 'a', to: 'block', blockId: 'p3' }, reading('a', ['p1', 'p2', 'p3'])), 'p3')
})

test('a block that no longer exists lands at the reading\'s top; a reading that no longer exists lands nowhere', () => {
  assert.equal(landingBlock({ itemId: 'a', to: 'block', blockId: 'gone' }, reading('a', ['p1'])), null)
  assert.equal(landingBlock({ itemId: 'a', to: 'step' }, reading('a', ['p1'], 'gone')), null, 'the pinned block was rewritten away')
  assert.equal(landingBlock({ itemId: 'a', to: 'step' }, reading('a', ['p1'])), null, 'the half-step was dismissed meanwhile')
  assert.equal(landing({ itemId: 'deleted', blockId: 'p1', at: '2026-11-26T12:00:00.000Z' }, [summary('a')], false), null)
})

test('storage that throws or holds junk loses only the landing', () => {
  savePlace('t', { itemId: 'a', blockId: 'p2', at: '2026-11-26T12:00:00.000Z' })
  assert.deepEqual(loadPlace('t'), { itemId: 'a', blockId: 'p2', at: '2026-11-26T12:00:00.000Z' })
  assert.equal(loadPlace('other'), null, 'per topic')
  store.set(placeKey('junk'), '{not json')
  assert.equal(loadPlace('junk'), null)
  store.set(placeKey('shape'), JSON.stringify({ itemId: 1 }))
  assert.equal(loadPlace('shape'), null)
  const blocked = { getItem: () => { throw new Error('SecurityError') }, setItem: () => { throw new Error('QuotaExceededError') } }
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: blocked })
  try {
    assert.doesNotThrow(() => savePlace('t', { itemId: 'a', blockId: 'p2', at: '' }))
    assert.equal(loadPlace('t'), null)
    assert.equal(landing(loadPlace('t'), [summary('a')], false), null, 'no place and no half-step: today\'s behaviour')
  } finally { Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: working }) }
})

test('a run\'s auto-focus that is following a write wins over landing', () => {
  const place = { itemId: 'a', blockId: 'p3', at: '2026-11-26T12:00:00.000Z' }
  assert.equal(landing(place, [summary('a'), summary('b', '2026-11-26T13:00:00.000Z')], true), null)
})
