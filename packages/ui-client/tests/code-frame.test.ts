/**
 * [INPUT]: components/codeFrame.ts (codeFrame, pageErrorText, alignInlineScripts) and MODEL_TEXT.pageError it reads
 * [OUTPUT]: evidence that the code frame shows the lines around a place with the line marked and a caret under the column (first and last line, one line, a tab before the caret, a line
 *           longer than the frame shows), that a place outside the text gives the message and the place alone, and that a padded inline script, numbered from its own start the way
 *           V8 and Chromium number a written or inserted script, reports the line and column of the page as the model wrote it (the mastra-service loop guard's test, for the widget side);
 *           scripts with a src and empty scripts stay as they were
 * [POS]: the mechanism tests of the page error feedback without a browser; the widget and visual views are proven in scripts/sprite/ and scripts/desktop/
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { alignInlineScripts, codeFrame, pageErrorText } from '../src/components/codeFrame.ts'

const SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi

test('codeFrame: the lines around the place, the line marked, numbers aligned from ten on', () => {
  assert.equal(codeFrame('a\nb', 1), '> 1 | a\n  2 | b')
  assert.equal(codeFrame('a\nb\nc\nd\ne\nf', 2), '  1 | a\n> 2 | b\n  3 | c\n  4 | d')
  assert.equal(codeFrame('a\nb\nc\nd\ne\nf', 4), '  2 | b\n  3 | c\n> 4 | d\n  5 | e\n  6 | f')
  assert.equal(codeFrame('a\nb\nc\nd\ne\nf', 6), '  4 | d\n  5 | e\n> 6 | f')
  const twelve = Array.from({ length: 12 }, (_, i) => String(i + 1)).join('\n')
  assert.equal(codeFrame(twelve, 12), '  10 | 10\n  11 | 11\n> 12 | 12')
})

test('codeFrame: one line, a place outside the text, a tab before the caret, a line longer than the frame', () => {
  assert.equal(codeFrame('only', 1, 3), '> 1 | only\n    |   ^')
  assert.equal(codeFrame('a\nb', 0), '')
  assert.equal(codeFrame('a\nb', 3), '')
  assert.equal(codeFrame('\tfoo()', 1, 5), '> 1 | \tfoo()\n    | \t   ^')
  const long = 'x'.repeat(200)
  const frame = codeFrame(long, 1)
  assert.equal(frame.split('\n').length, 1)
  assert.equal(frame, `> 1 | ${'x'.repeat(160)}`)
  assert.equal(codeFrame(long, 1, 170).split('\n').length, 1, 'a column past the shown width draws no caret')
  assert.equal(codeFrame(long, 1, 160).split('\n')[1], `    | ${' '.repeat(159)}^`)
})

test('pageErrorText: message, place and the frame; message and place alone when the place is outside the text', () => {
  assert.equal(pageErrorText({ message: 'TypeError: x is undefined', line: 2, column: 3 }, 'a\nbcd\ne'),
    'TypeError: x is undefined\n位置：第 2 行第 3 列\n  1 | a\n> 2 | bcd\n    |   ^\n  3 | e')
  assert.equal(pageErrorText({ message: '  late  ', line: 99, column: 1 }, 'a'), 'late\n位置：第 99 行第 1 列')
})

test('alignInlineScripts: a script numbered from its own start reports the page line and column', () => {
  const html = '<!doctype html>\n<html><body>\n<div id="x">坏</div>\n  <script>\n    throw new Error("early")\n  </script>\n<p>gap</p>\n\n<script>\nconst b = 2\n  if (b) throw new Error("late")\n</script>\n</body></html>'
  const aligned = alignInlineScripts(html)
  const bodies = [...aligned.matchAll(SCRIPT)].map(match => match[2]!)
  assert.equal(bodies.length, 2)
  for (const [index, needle] of [[0, 'new Error("early")'], [1, 'new Error("late")']] as const) {
    const before = html.slice(0, html.indexOf(needle))
    const want = `:${before.split('\n').length}:${before.length - before.lastIndexOf('\n')}`
    assert.throws(() => vm.runInNewContext(bodies[index]!, {}, { filename: 'page' }), (error: unknown) => {
      assert.ok(error && typeof (error as Error).stack === 'string')
      const at = /page(:\d+:\d+)/.exec(error.stack!)![1]
      assert.equal(at, want, `${needle}: ${error.stack}`)
      return true
    })
  }
})

test('alignInlineScripts: scripts with a src, empty scripts, non-JS data scripts and pages without inline scripts stay as they were', () => {
  const html = '<p>a</p>\n<script src="https://cdn.example/x.js"></script>\n<script></script>\n<script type="application/json" id="data">{"a":1}</script>\n<script type="module">\nfoo()\n</script>'
  const aligned = alignInlineScripts(html)
  assert.ok(aligned.includes('<script src="https://cdn.example/x.js"></script>'))
  assert.ok(aligned.includes('<script></script>'))
  assert.ok(aligned.includes('<script type="application/json" id="data">{"a":1}</script>'))
  assert.equal([...aligned.matchAll(SCRIPT)].length, 4)
  assert.equal(alignInlineScripts('<p>a</p>\n<script src="https://cdn.example/x.js"></script>'), '<p>a</p>\n<script src="https://cdn.example/x.js"></script>')
  assert.equal(alignInlineScripts('<p>a</p>'), '<p>a</p>')
})
