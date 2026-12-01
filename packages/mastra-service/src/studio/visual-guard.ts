/**
 * [INPUT]: acorn's parser (locations on, latest ECMAScript); nothing from the stores
 * [OUTPUT]: SCRIPT and CLASSIC (how a page's scripts are found, shared with visual-check.ts), pageScripts (each inline executable script outside HTML comments, with its type, tagStart and body offset in the page),
 *           LOOP_LIMIT_MS, GUARD_VERSION (part of the route's ETag), guardVisualHtml (the page as the desktop runs it: every loop of the page's own scripts checks the clock),
 *           VisualParseError (a script acorn cannot parse, with its line and column in the page), parseScript (one page script's acorn tree), walk (a pre-order walk that carries a context down),
 *           position (an offset of the page as its line and column)
 * [POS]: the loop guard of the Visuals view. The store keeps the model's page untouched; visual-routes.ts serves the guarded copy, visual-check.ts refuses a page this file cannot parse.
 *        A page runs in its own renderer (the Electron shell gives each document its own host), so a loop that never ends hangs that page, not the app, yet the page never draws and the person sees only the 15-second failure; the guard names the line instead. Each loop body starts with __lumenLoop("where"):
 *        the first call in a synchronous stretch arms a clock and queues a microtask that disarms it; a later call that finds the clock armed for more than LOOP_LIMIT_MS
 *        posts lumen:diag (the reason with the original line, column and function, because WebKit reports a sandboxed page's own errors as "Script error.") and throws.
 *        Any await or yield runs the microtask, so an async loop that waits never trips it, and no timer is involved, so a throttled background window cannot trip it either.
 *        Out of reach: one long synchronous call (deep recursion with no loop, a huge sort; JavaScriptCore caps regex backtracking itself), loops inside the kit or vendor code, and a loop that only awaits settled promises.
 *        Only the page's inline classic and module scripts are guarded; positions are computed on the original page so a report points at what the model wrote.
 *        Each guarded script also starts with blank lines and spaces up to where it sat in the original page: the receiver writes the page with document.write, and Chromium
 *        then numbers a script's errors from that script's own first line (measured 2026-11-30, a page line 44 reported as 30), so the padding makes the line and column it reports the page's own.
 *        parseScript, walk and position are shared with visual-check.ts's color scan, so both read the same syntax tree and name the same page line
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { parse, type Node } from 'acorn'

export const SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi
export const CLASSIC = new Set(['', 'text/javascript', 'application/javascript', 'text/ecmascript', 'application/ecmascript'])
export const LOOP_LIMIT_MS = 1000
export const GUARD_VERSION = 2

const LOOPS = new Set(['ForStatement', 'WhileStatement', 'DoWhileStatement', 'ForOfStatement', 'ForInStatement'])
const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'])

const RUNTIME = `<script>(function(){if(globalThis.__lumenLoop)return;var armed=false,t0=0,told=false;
globalThis.__lumenLoop=function(where){var now=performance.now();
if(!armed){armed=true;t0=now;told=false;queueMicrotask(function(){armed=false});return}
if(now-t0<=${LOOP_LIMIT_MS})return;var message='循环超过 1 秒被打断：'+where;
if(!told){told=true;try{parent.postMessage({type:'lumen:diag',kind:'error',message:message,source:'loop'},'*')}catch(e){}}
throw new Error(message)}})();</script>`

export interface PageScript { index: number; module: boolean; tagStart: number; start: number; body: string }

export class VisualParseError extends Error {
  readonly script: number
  readonly line: number
  readonly column: number
  constructor(script: number, line: number, column: number, reason: string) {
    super(reason)
    this.script = script
    this.line = line
    this.column = column
  }
}

const COMMENT_OR_SCRIPT = /<!--[\s\S]*?-->|<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi

export function pageScripts(html: string): PageScript[] {
  const found: PageScript[] = []
  let index = 0
  for (const match of html.matchAll(COMMENT_OR_SCRIPT)) {
    if (match[1] === undefined) continue
    index++
    const type = /\btype\s*=\s*["']?([^"'\s>]*)/i.exec(match[1])?.[1]?.toLowerCase() ?? ''
    if (type !== 'module' && !CLASSIC.has(type)) continue
    const tagStart = match.index!, start = tagStart + match[0].indexOf('>') + 1
    found.push({ index, module: type === 'module', tagStart, start, body: match[2]! })
  }
  return found
}

export function position(html: string, offset: number): { line: number; column: number } {
  const before = html.slice(0, offset)
  const line = before.split('\n').length
  return { line, column: offset - (before.lastIndexOf('\n') + 1) + 1 }
}

function nameOf(node: any, parent: any): string | null {
  if (node.id?.name) return node.id.name
  if (parent?.type === 'VariableDeclarator' && parent.id?.type === 'Identifier') return parent.id.name
  if ((parent?.type === 'Property' || parent?.type === 'MethodDefinition' || parent?.type === 'PropertyDefinition') && parent.value === node)
    return parent.key?.name ?? (typeof parent.key?.value === 'string' ? parent.key.value : null)
  if (parent?.type === 'AssignmentExpression' && parent.right === node)
    return parent.left?.type === 'Identifier' ? parent.left.name : parent.left?.property?.name ?? null
  return null
}

export function walk<T>(node: any, context: T, enter: (node: any, parent: any, context: T) => T, parent: any = null): void {
  const inner = enter(node, parent, context)
  for (const key of Object.keys(node)) {
    const value = node[key]
    if (Array.isArray(value)) { for (const child of value) if (child && typeof child.type === 'string') walk(child, inner, enter, node) }
    else if (value && typeof value.type === 'string') walk(value, inner, enter, node)
  }
}

function loops(program: Node): { node: any; fn: string | null }[] {
  const out: { node: any; fn: string | null }[] = []
  walk<string | null>(program, null, (node, parent, fn) => {
    const here = FUNCTIONS.has(node.type) ? nameOf(node, parent) : fn
    if (LOOPS.has(node.type)) out.push({ node, fn: here })
    return here
  })
  return out
}

export function parseScript(html: string, script: PageScript): Node {
  try {
    return parse(script.body, { ecmaVersion: 'latest', sourceType: script.module ? 'module' : 'script', locations: true })
  } catch (error) {
    const at = typeof (error as { pos?: number }).pos === 'number' ? position(html, script.start + (error as { pos: number }).pos) : position(html, script.start)
    throw new VisualParseError(script.index, at.line, at.column, error instanceof Error ? error.message.replace(/\s*\(\d+:\d+\)$/, '') : String(error))
  }
}

function guardScript(html: string, script: PageScript): string {
  const program = parseScript(html, script)
  const inserts: { at: number; text: string }[] = []
  for (const { node, fn } of loops(program)) {
    const at = position(html, script.start + node.start)
    const call = `__lumenLoop(${JSON.stringify(`第 ${at.line} 行第 ${at.column} 列${fn ? `（函数 ${fn}）` : ''}`)});`
    const body = node.body
    if (body.type === 'BlockStatement') inserts.push({ at: body.start + 1, text: call })
    else inserts.push({ at: body.start, text: `{${call}` }, { at: body.end, text: '}' })
  }
  inserts.sort((a, b) => b.at - a.at)
  let code = script.body
  for (const { at, text } of inserts) code = code.slice(0, at) + text + code.slice(at)
  const at = position(html, script.start)
  return '\n'.repeat(at.line - 1) + ' '.repeat(at.column - 1) + code
}

export function guardVisualHtml(html: string): string {
  const scripts = pageScripts(html)
  if (!scripts.length) return html
  const guarded = scripts.map(script => guardScript(html, script))
  let out = html
  for (let i = scripts.length - 1; i >= 0; i--) {
    const { start, body } = scripts[i]!
    out = out.slice(0, start) + guarded[i] + out.slice(start + body.length)
  }
  const first = scripts[0]!.tagStart
  return out.slice(0, first) + RUNTIME + out.slice(first)
}
