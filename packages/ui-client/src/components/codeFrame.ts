/**
 * [INPUT]: MODEL_TEXT.pageError (i18n/locales/model.ts) for the words the model reads
 * [OUTPUT]: PageError (an error the page's own code threw: message, line, column in the page as written), codeFrame(text, line, column) (the lines around it, numbered, the line marked and a caret under the column),
 *           pageErrorText(error, source) (message, place and code frame in one block for a fix request and a failure look), alignInlineScripts(html) (each inline executable script body — classic or module, leaving non-JS data scripts untouched — led by the blank lines and spaces that put
 *           its first character where it sat, so an engine that numbers a script's errors from the script's own start reports the page's line and column)
 * [POS]: the one shape in which a sandboxed page's runtime error goes back to the model that wrote the page. Reading widgets (widget/WidgetFrame) and the Visuals view (visual/VisualView) both use it,
 *        so a fix request always names the place in the model's own coordinates and shows the code there: a model finds a line by its text far more reliably than by counting to a number.
 *        alignInlineScripts is the widget half of what mastra-service's visual-guard.ts does for visual pages (Chromium numbers a written or inserted script from its own first line; measured 2026-11-30)
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { MODEL_TEXT } from '../i18n/locales/model.ts'

export interface PageError { message: string; line: number; column: number }

const AROUND = 2, WIDTH = 160

export function codeFrame(text: string, line: number, column = 0): string {
  const lines = text.split('\n')
  if (line < 1 || line > lines.length) return ''
  const first = Math.max(1, line - AROUND), last = Math.min(lines.length, line + AROUND)
  const width = String(last).length
  const out: string[] = []
  for (let n = first; n <= last; n++) {
    out.push(`${n === line ? '>' : ' '} ${String(n).padStart(width)} | ${lines[n - 1]!.slice(0, WIDTH)}`)
    if (n === line && column > 0 && column <= WIDTH) out.push(`  ${' '.repeat(width)} | ${lines[n - 1]!.slice(0, column - 1).replace(/[^\t]/g, ' ')}^`)
  }
  return out.join('\n')
}

export function pageErrorText(error: PageError, source: string): string {
  return MODEL_TEXT.pageError(error.message, error.line, error.column, codeFrame(source, error.line, error.column))
}

const SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi
const EXECUTABLE = new Set(['', 'text/javascript', 'application/javascript', 'text/ecmascript', 'application/ecmascript', 'module'])

export function alignInlineScripts(html: string): string {
  let out = '', last = 0
  for (const match of html.matchAll(SCRIPT)) {
    const attrs = match[1] ?? '', body = match[2] ?? ''
    const type = /\btype\s*=\s*["']?([^"'\s>]*)/i.exec(attrs)?.[1]?.toLowerCase() ?? ''
    if (/\bsrc\s*=/i.test(attrs) || !body.trim() || !EXECUTABLE.has(type)) continue
    const start = match.index! + match[0].indexOf('>') + 1
    const before = html.slice(0, start)
    const line = before.split('\n').length, column = start - before.lastIndexOf('\n')
    out += html.slice(last, start) + '\n'.repeat(line - 1) + ' '.repeat(column - 1)
    last = start
  }
  return out + html.slice(last)
}
