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
import type { MastraDBMessage } from '@mastra/client-js'
import { MODEL_TEXT } from '../src/i18n/locales/model.ts'
import { pageErrorText } from '../src/components/codeFrame.ts'
import { userWords } from '../../mastra-service/src/studio/reading-question.ts'
import { latestVisualWrite, visualSignal } from '../src/components/visual/useVisuals.ts'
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
