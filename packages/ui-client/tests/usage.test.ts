/**
 * [INPUT]: studio/usage's createOpenTracker and RETURN_AFTER_MS, a hand-moved clock and visibility
 * [OUTPUT]: unit evidence for H7's open rules: the first open records once; a short blur→focus records nothing; a blur or hidden spell of RETURN_AFTER_MS or more records a new open on focus, once;
 *           hidden→visible records a new open; one open gives at most one first_action, and none before an open
 * [POS]: the pure half of the usage proof; ui-assert-reading.mts checks the real rows of one open and one first_action in a browser
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createOpenTracker, RETURN_AFTER_MS } from '../src/mastra/studio/usage.ts'

function rig() {
  const state = { now: 1_000, visible: true, kinds: [] as string[] }
  const tracker = createOpenTracker(() => state.now, () => state.visible, kind => { state.kinds.push(kind) })
  return { state, tracker }
}

test('the first open is recorded once', () => {
  const { state, tracker } = rig()
  tracker.start()
  tracker.start()
  tracker.focus()
  assert.deepEqual(state.kinds, ['open'])
  assert.equal(tracker.openedAt(), 1_000)
})

test('a short blur and focus is not a new open', () => {
  const { state, tracker } = rig()
  tracker.start()
  tracker.blur()
  state.now += RETURN_AFTER_MS - 1
  tracker.focus()
  assert.deepEqual(state.kinds, ['open'])
})

test('focus after a long blur is a new open, recorded once', () => {
  const { state, tracker } = rig()
  tracker.start()
  tracker.blur()
  state.now += RETURN_AFTER_MS
  tracker.focus()
  tracker.focus()
  assert.deepEqual(state.kinds, ['open', 'open'])
  assert.equal(tracker.openedAt(), 1_000 + RETURN_AFTER_MS)
  tracker.blur()
  state.now += 1_000
  tracker.hidden()
  state.now += RETURN_AFTER_MS
  tracker.visible()
  tracker.focus()
  assert.deepEqual(state.kinds, ['open', 'open', 'open'], 'a long absence that ends with both visible and focus counts once')
})

test('hidden then visible is a new open', () => {
  const { state, tracker } = rig()
  tracker.start()
  state.visible = false
  tracker.hidden()
  tracker.start()
  assert.deepEqual(state.kinds, ['open'], 'nothing is recorded while hidden')
  state.visible = true
  state.now += 10
  tracker.visible()
  assert.deepEqual(state.kinds, ['open', 'open'])
})

test('one open gives at most one first_action', () => {
  const { state, tracker } = rig()
  tracker.act()
  assert.deepEqual(state.kinds, [], 'no first_action before an open')
  tracker.start()
  tracker.act()
  tracker.act()
  assert.deepEqual(state.kinds, ['open', 'first_action'])
  tracker.blur()
  state.now += RETURN_AFTER_MS
  tracker.focus()
  tracker.act()
  assert.deepEqual(state.kinds, ['open', 'first_action', 'open', 'first_action'], 'a new open allows its own first_action')
})
