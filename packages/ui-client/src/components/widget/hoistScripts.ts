/**
 * [INPUT]: sanitize 后的 widget HTML;shell/desktop.ts 的 putWidgetScript(桌面壳登记脚本)
 * [OUTPUT]: hoistInlineScripts —— 内联 script 改 lumenwidget:// src;putWidgetScript
 * [POS]: widget/ 终态预处理。桌面壳给每个 HTML 下发 CSP(script-src 'self' lumenwidget:+内联哈希),
 *        拦动态 textContent/blob/eval。宿主把内联登记成专用 scheme 再以 src 注入,
 *        父页不加 unsafe-inline/eval;浏览器开发没有壳,登记失败时保留原 HTML。
 * [PROTOCOL]: 变更时更新此头部,然后检查 CLAUDE.md
 */
import { desktop } from '../../shell/desktop.ts'

export const WIDGET_SCRIPT_SCHEME = 'lumenwidget'

export function widgetScriptUrl(id: string): string {
  return `${WIDGET_SCRIPT_SCHEME}://localhost/${id}.js`
}

/** 把内联 <script> 换成 src=lumenwidget://…;已有 src 的不动 */
export async function hoistInlineScripts(
  html: string,
  put: (code: string) => Promise<string>,
): Promise<string> {
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi
  let out = ''
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(html))) {
    out += html.slice(last, m.index)
    const attrs = m[1] ?? ''
    const body = m[2] ?? ''
    if (/\bsrc\s*=/i.test(attrs) || !body.trim()) {
      out += m[0]
    } else {
      const id = await put(body)
      out += `<script src="${widgetScriptUrl(id)}"></script>`
    }
    last = m.index + m[0].length
  }
  out += html.slice(last)
  return out
}

export async function putWidgetScript(code: string): Promise<string> {
  const shell = desktop()
  if (!shell) throw new Error('no desktop shell')
  return shell.putWidgetScript(code)
}
