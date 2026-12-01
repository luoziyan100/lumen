/**
 * [INPUT]: visual-guard's guardVisualHtml, pageScripts, VisualParseError and LOOP_LIMIT_MS; visual-check's checkVisualHtml; node:vm to run a guarded page script with the guard's own runtime
 * [OUTPUT]: evidence for the loop guard (2026-11-30): each of for, while, do…while, for…of and for…in is broken off about one second into a synchronous stretch, the lumen:diag reason and the thrown
 *           error name the line and column of the original page and the enclosing function; a million-step loop runs through; nested loops, break, continue, return and labels give the same result
 *           guarded and unguarded; loops in async functions, generators and arrows are guarded; an async loop that awaits for three seconds and one whose timer comes every two seconds (a throttled
 *           background window) are never broken off; the original page is left as written; a script acorn cannot parse throws with its page line and the static check refuses it as rule parse;
 *           an error thrown by a guarded script, numbered from that script's own start (as Chromium numbers a document.write'd script), names the original page line and column, for classic and module scripts
 * [POS]: the loop guard's unit proof; the browser and app proof (a frozen page, the host still answering) is ui-assert-visuals.mts and the frozen fixtures beside it
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { StudioError } from '../../src/studio/errors.ts'
import { checkVisualHtml } from '../../src/studio/visual-check.ts'
import { LOOP_LIMIT_MS, VisualParseError, guardVisualHtml, pageScripts } from '../../src/studio/visual-guard.ts'

const page = (code: string) => `<div class="lm-shell"></div>\n<script>\n${code}\n</script>`
const lineOf = (html: string, needle: string) => html.slice(0, html.indexOf(needle)).split('\n').length

function load(html: string) {
  const guarded = guardVisualHtml(html)
  const runtime = /<script>(\(function\(\)\{if\(globalThis\.__lumenLoop\)[\s\S]*?)<\/script>/.exec(guarded)![1]!
  const posted: { message: string }[] = []
  const context = vm.createContext({ performance, queueMicrotask, setTimeout, Promise, Atomics, SharedArrayBuffer, Int32Array, Symbol, Date, Error,
    parent: { postMessage: (message: { message: string }) => posted.push(message) } })
  vm.runInContext(runtime, context)
  const script = pageScripts(guarded).at(-1)!.body
  return { guarded, posted, run: <T>() => vm.runInContext(script, context) as T }
}

function trips(code: string, needle: string, fn?: string) {
  const html = page(code)
  const { posted, run } = load(html)
  const started = performance.now()
  assert.throws(() => run(), (error: Error) => {
    const took = performance.now() - started
    const where = `第 ${lineOf(html, needle)} 行第 `
    assert.ok(took >= LOOP_LIMIT_MS && took < LOOP_LIMIT_MS + 600, `${needle}: broke off after ${Math.round(took)}ms`)
    assert.match(error.message, /^循环超过 1 秒被打断：/)
    assert.ok(error.message.includes(where), `${needle}: ${error.message}`)
    if (fn) assert.ok(error.message.includes(`（函数 ${fn}）`), error.message)
    return true
  })
  assert.equal(posted.length, 1)
  assert.match(posted[0]!.message, /^循环超过 1 秒被打断：/)
  assert.ok(posted[0]!.message.includes(`第 ${lineOf(html, needle)} 行第 `))
}

const SLEEP = 'const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)'

test('loop guard: every loop kind is broken off near one second with the original line and column', () => {
  trips('let n = 0\nfor (;;) { n++ }', 'for (;;)')
  trips('let n = 0\nwhile (true) n++', 'while (true)')
  trips('let n = 0\ndo { n++ } while (n > -1)', 'do {')
  trips('const forever = { [Symbol.iterator]: () => ({ next: () => ({ done: false, value: 1 }) }) }\nfunction spin() {\n  for (const x of forever) {}\n}\nspin()', 'for (const x of forever)', 'spin')
  trips(`${SLEEP}\nconst keys = {}\nfor (let i = 0; i < 40; i++) keys['k' + i] = i\nconst walk = () => {\n  for (const k in keys) sleep(100)\n}\nwalk()`, 'for (const k in keys)', 'walk')
  const html = page('while (true) {}')
  const column = (() => { const at = html.indexOf('while'); return at - html.lastIndexOf('\n', at) })()
  assert.throws(() => load(html).run(), new RegExp(`第 ${lineOf(html, 'while')} 行第 ${column} 列`))
})

test('loop guard: a long but finite loop runs through, and guarded results equal unguarded ones', () => {
  const big = load(page('let s = 0\nfor (let i = 0; i < 1e6; i++) s += i\ns'))
  const started = performance.now()
  assert.equal(big.run<number>(), 499999500000)
  assert.ok(performance.now() - started < 900)
  const code = [
    'function f(rows) {',
    '  const out = []',
    '  outer: for (const row of rows) {',
    '    for (let i = 0; i < row.length; i++) {',
    '      if (row[i] < 0) continue outer',
    '      if (row[i] === 0) continue',
    '      if (row[i] > 90) break outer',
    '      if (row[i] === 42) return out.concat(["found"])',
    '      out.push(row[i])',
    '    }',
    '    let k = 0',
    '    do k++; while (k < 3)',
    '    out.push(k)',
    '    for (const key in { a: 1, b: 2 }) out.push(key)',
    '    while (out.length % 5) { out.push(".") ; if (out.length > 50) break }',
    '  }',
    '  return out',
    '}',
    'JSON.stringify([f([[1, 2, 0, 3], [4, -1, 5], [6, 7]]), f([[1, 42, 3]]), f([[1], [95, 2], [3]])])',
  ].join('\n')
  const plain = vm.runInNewContext(code)
  const guarded = load(page(code))
  assert.equal(guarded.run<string>(), plain)
  assert.equal(guarded.guarded.match(/__lumenLoop\("/g)!.length, 5)
})

test('loop guard: loops in async functions, generators and arrows are guarded, and waiting loops are never broken off', { timeout: 20000 }, async () => {
  const code = [
    'const wait = ms => new Promise(r => setTimeout(r, ms))',
    'async function poll() { let n = 0; const t = Date.now(); while (Date.now() - t < 3000) { await wait(20); n++ } return n }',
    'async function throttled() { let n = 0; for (;;) { await wait(2000); if (++n === 2) return n } }',
    'function* count() { let i = 0; while (true) yield i++ }',
    'const take = () => { const out = []; for (const v of count()) { if (v > 3) break; out.push(v) } return out }',
    '({ poll, throttled, take })',
  ].join('\n')
  const { guarded, run } = load(page(code))
  assert.equal(guarded.match(/__lumenLoop\("/g)!.length, 4)
  assert.ok(guarded.includes('（函数 poll）') && guarded.includes('（函数 throttled）') && guarded.includes('（函数 count）') && guarded.includes('（函数 take）'))
  const api = run<{ poll: () => Promise<number>; throttled: () => Promise<number>; take: () => number[] }>()
  assert.equal(JSON.stringify(api.take()), '[0,1,2,3]')
  const [polled, slow] = await Promise.all([api.poll(), api.throttled()])
  assert.ok(polled > 20, `poll ran ${polled} rounds`)
  assert.equal(slow, 2)
})

test('loop guard: the original page is untouched, and a script acorn cannot parse is refused with its line', () => {
  const html = page('for (;;) {}')
  const copy = String(html)
  guardVisualHtml(html)
  assert.equal(html, copy)
  const module = '<div class="lm-shell"></div>\n<script type="module">\nimport { stage } from \'@lumen/kit\'\nawait stage.ready({ title: "x" })\nreturn 1\nstage.rendered()\n</script>'
  assert.throws(() => guardVisualHtml(module), (error: unknown) => error instanceof VisualParseError && error.line === 5 && error.script === 1)
  assert.throws(() => checkVisualHtml(module, { visible: {}, sealedPaths: [], answers: {} }),
    (error: unknown) => error instanceof StudioError && error.params?.rule === 'parse' && /第 5 行/.test(error.message))
})

test('loop guard: a script numbered from its own start reports the original page line and column', () => {
  const html = `<!doctype html>\n<html><head><title>t</title></head>\n<body>\n<div class="lm-shell"></div>\n  <script>var a = 1\nfunction f() {\n  for (let i = 0; i < 1; i++) a++\n    throw new Error('classic')\n}</script>\n<p>gap</p>\n\n<script type="module">\nconst b = 2\n  if (b) throw new Error('module')\n</script>`
  const guarded = guardVisualHtml(html)
  for (const [index, needle, call] of [[0, "new Error('classic')", 'f()'], [1, "new Error('module')", '']] as const) {
    const before = html.slice(0, html.indexOf(needle))
    const want = `:${before.split('\n').length}:${before.length - before.lastIndexOf('\n')}`
    const body = pageScripts(guarded)[index + 1]!.body
    const context = vm.createContext({ __lumenLoop: () => {} })
    assert.throws(() => vm.runInContext(body + (call ? `\n;${call}` : ''), context, { filename: 'page' }), (error: Error) => {
      const at = /page(:\d+:\d+)/.exec(error.stack!)![1]
      assert.equal(at, want, `${needle}: ${error.stack}`)
      return true
    })
  }
})

test('loop guard: a commented-out <script> never swallows the runtime or breaks parsing', () => {
  const html = '<!doctype html>\n<!-- <script>not valid js(</script> -->\n<!-- <script> -->\n<div class="lm-shell"></div>\n<script>\nconst tag = "<!-- kept -->"\nlet n = 0\nwhile (n < 3) n++\n({ tag, n })\n</script>'
  assert.equal(pageScripts(html).length, 1)
  const { guarded, run } = load(html)
  const afterComments = guarded.indexOf('<!-- <script> -->') + '<!-- <script> -->'.length
  assert.ok(guarded.indexOf('globalThis.__lumenLoop') > afterComments, 'runtime must sit after HTML comments, not inside them')
  assert.equal(JSON.stringify(run<{ tag: string; n: number }>()), JSON.stringify({ tag: '<!-- kept -->', n: 3 }))
})
