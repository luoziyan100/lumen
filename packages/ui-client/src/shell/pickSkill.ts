/**
 * [INPUT]: 用户原生文件选择、浏览器目录选择提供的 File
 * [OUTPUT]: SkillFile、pickSkillPackage/browserSkillFiles：保持完整相对结构的上传文件
 * [POS]: 桌面读取权限来自选择框，浏览器来自 File；服务再次核对大小、路径和包完整性
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { desktop } from './desktop.ts'

export interface SkillFile { path: string; file?: File; executable?: boolean; directory?: boolean }
export async function pickSkillPackage(directory: boolean): Promise<SkillFile[] | null> {
  const files = await desktop()?.pickSkillPackage(directory)
  return files?.map(item => {
    if (item.directory) return { path: item.path, directory: true }
    return { path: item.path, executable: item.executable, file: new File([new Uint8Array(item.bytes ?? [])], item.path.split('/').pop()!) }
  }) ?? null
}

export function browserSkillFiles(files: File[], directory: boolean): SkillFile[] {
  if (directory) return files.map(file => ({ path: file.webkitRelativePath, file }))
  const file = files[0]
  if (!file) return []
  const name = file.name.replace(/\.md$/i, '')
  return [{ path: `${name.toLowerCase() === 'skill' ? 'local-skill' : name}/SKILL.md`, file }]
}
