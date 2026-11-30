/**
 * [INPUT]: a folder or Markdown file the person chose in the native dialog; node:fs with lstat before every read
 * [OUTPUT]: PackageFile, SKILL_LIMITS, readSkillFolder, readSkillFile
 * [POS]: the Electron port of skills.rs. The page gets no disk access of its own: only the chosen package is read, links and special files are refused,
 *        and the relative layout (scripts, resources, empty folders, executable bits) is kept so the service can install it whole
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { closeSync, fstatSync, lstatSync, openSync, readdirSync, readSync, realpathSync, constants } from 'node:fs'
import * as path from 'node:path'

export const SKILL_LIMITS = { bytes: 32 * 1024 * 1024, entries: 4096, depth: 32 }

export interface PackageFile { path: string; bytes?: Uint8Array; executable: boolean; directory: boolean }

function readFile(file: string, relative: string, remaining: number): PackageFile {
  const before = lstatSync(file)
  if (!before.isFile() || before.isSymbolicLink()) throw new Error('技能包不得包含链接或特殊文件')
  if (before.size > remaining) throw new Error('技能包超过 32 MiB')
  let fd: number
  try { fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW) } catch { throw new Error('无法打开技能文件') }
  try {
    const opened = fstatSync(fd)
    if (opened.ino !== before.ino || opened.dev !== before.dev) throw new Error('技能文件在读取期间发生变化')
    const buffer = Buffer.alloc(Math.min(remaining + 1, Number(opened.size) + 1))
    let length = 0, read = 0
    while ((read = readSync(fd, buffer, length, buffer.length - length, null)) > 0) {
      length += read
      if (length > remaining) throw new Error('技能包超过 32 MiB')
      if (length === buffer.length) break
    }
    return { path: relative, bytes: new Uint8Array(buffer.subarray(0, length)), executable: (opened.mode & 0o100) !== 0, directory: false }
  } finally { closeSync(fd) }
}

function walk(root: string, current: string, name: string, depth: number, out: PackageFile[], budget: { bytes: number; entries: number }) {
  budget.entries++
  if (budget.entries > SKILL_LIMITS.entries || depth > SKILL_LIMITS.depth) throw new Error('技能包目录规模超过上限')
  const stats = lstatSync(current)
  if (stats.isSymbolicLink() || !(realpathSync(current) + path.sep).startsWith(root + path.sep)) throw new Error('技能包不得包含链接或越界路径')
  const relative = path.relative(root, current).split(path.sep).join('/')
  if (stats.isDirectory()) {
    if (current !== root) out.push({ path: `${name}/${relative}`, executable: false, directory: true })
    for (const entry of readdirSync(current)) walk(root, path.join(current, entry), name, depth + 1, out, budget)
    return
  }
  const file = readFile(current, `${name}/${relative}`, SKILL_LIMITS.bytes - budget.bytes)
  budget.bytes += file.bytes!.byteLength
  out.push(file)
}

export function readSkillFolder(selected: string): PackageFile[] {
  if (lstatSync(selected).isSymbolicLink()) throw new Error('请选择普通技能目录')
  const root = realpathSync(selected), name = path.basename(root)
  if (!name) throw new Error('技能目录名无效')
  let skill
  try { skill = lstatSync(path.join(root, 'SKILL.md')) } catch { throw new Error('技能目录根部缺少 SKILL.md') }
  if (!skill.isFile()) throw new Error('技能目录根部缺少 SKILL.md')
  const files: PackageFile[] = []
  walk(root, root, name, 0, files, { bytes: 0, entries: 0 })
  return files
}

export function readSkillFile(selected: string): PackageFile[] {
  const stem = path.basename(selected, path.extname(selected))
  const name = stem.toLowerCase() === 'skill' ? path.basename(path.dirname(selected)) || 'local-skill' : stem
  if (!name) throw new Error('技能文件名无效')
  return [readFile(selected, `${name}/SKILL.md`, SKILL_LIMITS.bytes)]
}
