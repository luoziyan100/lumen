/**
 * [INPUT]: visual-fixture-page's RING_PAGE (the working 3D + prediction page every fixture starts from)
 * [OUTPUT]: LOOP_PAGES: { ok, load, click, raf } (the page as is; a while (true) on load; a for (;;) behind the #spin button; a for (;;) inside a requestAnimationFrame callback named spinFrame),
 *           STUCK_PAGES: { load, click } (an exponential recursion fib(60) with no loop statement, on load or behind #spin: one long synchronous call the loop guard cannot reach, for the app's
 *           real freeze; a backtracking regex was tried first, but JavaScriptCore caps regex backtracking at about 300ms and returns false, so in the app it never freezes),
 *           and for each its needle (the text where the loop or the recursion starts, so the expected line and column are read from the page itself)
 * [POS]: the frozen fixtures beside ui-assert-visual-guard.mts and the app run; every page passes visual_write's static check, so they reach the desktop the way a model's page would
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { RING_PAGE } from './visual-fixture-page.ts'

const BEFORE_RENDERED = '\nstage.rendered()\n'
const SPIN_BUTTON = "const go = Object.assign(document.createElement('button'), { id: 'spin', textContent: '转' })\ndocument.getElementById('read').after(go)\n"

function insert(anchor: string, code: string): string {
  if (!RING_PAGE.includes(anchor)) throw new Error(`fixture anchor missing: ${anchor}`)
  return RING_PAGE.replace(anchor, `\n${code}${anchor}`)
}

export interface FixturePage { html: string; needle: string }

export const LOOP_PAGES: Record<'ok' | 'load' | 'click' | 'raf', FixturePage> = {
  ok: { html: RING_PAGE, needle: '' },
  load: { html: insert(BEFORE_RENDERED, 'let spun = 0\nwhile (true) spun++\n'), needle: 'while (true) spun++' },
  click: { html: insert(BEFORE_RENDERED, `${SPIN_BUTTON}go.addEventListener('click', () => { let n = 0; for (;;) n++ })\n`), needle: 'for (;;) n++' },
  raf: { html: insert(BEFORE_RENDERED, 'requestAnimationFrame(function spinFrame() { let n = 0; for (;;) { n++ } })\n'), needle: 'for (;;) { n++ }' },
}

const FIB = 'function fib(k) { return k < 2 ? k : fib(k - 1) + fib(k - 2) }\n'

export const STUCK_PAGES: Record<'load' | 'click', FixturePage> = {
  load: { html: insert(BEFORE_RENDERED, `${FIB}const stuck = fib(60)\n`), needle: 'fib(60)' },
  click: { html: insert(BEFORE_RENDERED, `${FIB}${SPIN_BUTTON}go.addEventListener('click', () => fib(60))\n`), needle: 'fib(60)' },
}

export function where(page: FixturePage): { line: number; column: number } {
  const at = page.html.indexOf(page.needle)
  const before = page.html.slice(0, at)
  return { line: before.split('\n').length, column: at - before.lastIndexOf('\n') }
}
