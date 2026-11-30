/**
 * [INPUT]: 已通过界面确认的 http(s) URL 与 shell/desktop.ts 的系统浏览器出口
 * [OUTPUT]: openExternalUrl，桌面打开系统浏览器，网页使用隔离的窗口
 * [POS]: Markdown 与 widget 共享的外链出口；工作区文件由 Mastra 文件接口读取
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { desktop } from './shell/desktop.ts'

export async function openExternalUrl(url: string): Promise<void> {
  const href = url.trim()
  if (!/^https?:\/\//i.test(href)) throw new Error('only http(s)')
  const shell = desktop()
  if (shell) return shell.openExternal(href)
  const w = window.open(href, '_blank', 'noopener,noreferrer')
  if (!w) throw new Error('popup blocked')
}
