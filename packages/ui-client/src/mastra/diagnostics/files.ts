/**
 * [INPUT]: 已脱敏诊断导出 DTO、用户选中文件与 shell/desktop.ts 的原生保存（桌面才有）
 * [OUTPUT]: saveDiagnostic/readDiagnosticFile：有界本地保存与读取
 * [POS]: 用户显式文件操作边界；取消不落盘，浏览器下载与桌面原生保存共用 8 MiB 限制
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { t } from '../../i18n/index.ts'
import type { DiagnosticExport } from '../data/client.ts'
import { desktop } from '../../shell/desktop.ts'

const MAX_BYTES = 8 * 1024 * 1024
function limited(content: string) {
  if (new TextEncoder().encode(content).byteLength > MAX_BYTES) throw new Error(t().diagnostics.packTooLarge)
  return content
}

export async function readDiagnosticFile(file: File) {
  if (file.size > MAX_BYTES) throw new Error(t().diagnostics.packTooLarge)
  return limited(await file.text())
}

export async function saveDiagnostic(pack: DiagnosticExport): Promise<string | null> {
  const content = limited(pack.content), name = pack.fileName.split(/[/\\]/).pop() || 'lumen-diagnostic.json'
  const shell = desktop()
  if (shell) return shell.saveDiagnosticFile(name, content)
  const url = URL.createObjectURL(new Blob([content], { type: 'application/json' })), anchor = document.createElement('a')
  anchor.href = url; anchor.download = name; document.body.append(anchor); anchor.click(); anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return name
}
