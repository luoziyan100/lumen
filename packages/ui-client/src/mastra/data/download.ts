/**
 * [INPUT]: 已经由认证文件 API 读取的 Blob、shell/desktop.ts 的原生保存
 * [OUTPUT]: saveWorkspaceFile：用户选择目标后的有界本机保存
 * [POS]: 桌面使用系统对话框；浏览器保留标准下载，不向原生层传任意路径或网络地址
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { t } from '../../i18n/index.ts'
import { desktop } from '../../shell/desktop.ts'

export async function saveWorkspaceFile(name: string, blob: Blob): Promise<string | null> {
  if (blob.size > 25 * 1024 * 1024) throw new Error(t().data.exportTooLarge)
  const shell = desktop()
  if (shell) {
    let bytes: Uint8Array
    try { bytes = new Uint8Array(await blob.arrayBuffer()) } catch { throw new Error(t().data.exportPrepare) }
    return shell.saveWorkspaceFile(name, bytes)
  }
  const url = URL.createObjectURL(blob), link = document.createElement('a')
  link.href = url; link.download = name; link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return name
}
