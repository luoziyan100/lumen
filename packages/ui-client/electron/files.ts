/**
 * [INPUT]: the trusted service endpoint from connection.ts; node:http (no system proxy, no redirects); node:fs for the second look at every path
 * [OUTPUT]: FileLocation, readableFile, libraryFile, validItemId, serviceLocation, workspaceLocation, libraryLocation, safeName, diagnosticContent, workspaceBytes
 * [POS]: the Electron port of files.rs plus the save limits of mastra.rs, free of Electron imports so tests run in Node.
 *        Paths come only from the trusted local service and are checked again here; the page never names a host path or a save target.
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { request } from 'node:http'
import { lstatSync, realpathSync, statSync } from 'node:fs'
import * as path from 'node:path'

export interface FileLocation { root: string; path: string }
export interface Endpoint { baseUrl: string; token: string }

const OPENABLE = ['pdf', 'md', 'markdown', 'txt', 'json', 'csv', 'html', 'htm', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'docx']
export const DIAGNOSTIC_LIMIT = 8 * 1024 * 1024
export const WORKSPACE_LIMIT = 25 * 1024 * 1024

function inside(root: string, file: string) { return file.startsWith(root.endsWith(path.sep) ? root : root + path.sep) }

export function readableFile(location: FileLocation): string {
  if (!path.isAbsolute(location.root) || !path.isAbsolute(location.path)) throw new Error('文件位置无效')
  let root: string, file: string
  try { root = realpathSync(location.root) } catch { throw new Error('工作区不可访问') }
  try { file = realpathSync(location.path) } catch { throw new Error('文件不存在') }
  if (!inside(root, file) || !statSync(file).isFile()) throw new Error('文件不在可访问的工作区内')
  if (!OPENABLE.includes(path.extname(file).slice(1).toLowerCase())) throw new Error('此类型请保存到本机后打开')
  return file
}

export function libraryFile(itemId: string, location: FileLocation): string {
  if (!path.isAbsolute(location.root) || !path.isAbsolute(location.path) || path.basename(location.root) !== 'library') throw new Error('原件位置无效')
  if (location.path.split(/[\\/]/).some(part => part === '..' || part === '.')) throw new Error('原件位置无效')
  let stats
  try { stats = lstatSync(location.path) } catch { throw new Error('原件不存在') }
  if (stats.isSymbolicLink() || !stats.isFile()) throw new Error('原件不是普通文件')
  let root: string, file: string
  try { root = realpathSync(location.root) } catch { throw new Error('资料库不可访问') }
  try { file = realpathSync(location.path) } catch { throw new Error('原件不存在') }
  const folder = path.dirname(file)
  if (path.dirname(folder) !== root || path.basename(folder) !== itemId) throw new Error('原件不在资料库里')
  return readableFile({ root, path: file })
}

export function validItemId(itemId: unknown): itemId is string {
  return typeof itemId === 'string' && itemId.length > 0 && itemId.length <= 64 && /^[A-Za-z0-9-]+$/.test(itemId)
}

export function serviceLocation(endpoint: Endpoint, url: URL): Promise<FileLocation> {
  return new Promise((resolve, reject) => {
    if (url.origin !== endpoint.baseUrl) { reject(new Error('服务地址无效')); return }
    const call = request(url, { method: 'GET', headers: { Authorization: `Bearer ${endpoint.token}` }, timeout: 5000 }, response => {
      if ((response.statusCode ?? 0) < 200 || (response.statusCode ?? 0) >= 300) { response.resume(); reject(new Error('文件不可访问，请刷新后重试')); return }
      const chunks: Buffer[] = []
      let size = 0
      response.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > 16384) { response.destroy(); reject(new Error('文件位置响应过大')); return }
        chunks.push(chunk)
      })
      response.on('end', () => {
        try {
          const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
          if (typeof value?.root !== 'string' || typeof value?.path !== 'string') throw new Error()
          resolve({ root: value.root, path: value.path })
        } catch { reject(new Error('文件位置响应无效')) }
      })
      response.on('error', () => reject(new Error('无法读取文件位置')))
    })
    call.on('timeout', () => call.destroy(new Error('timeout')))
    call.on('error', () => reject(new Error('文件服务连接失败')))
    call.end()
  })
}

export function workspaceLocation(endpoint: Endpoint, identity: unknown): Promise<FileLocation> {
  const { topicId, taskId, path: file, scope } = (identity ?? {}) as Record<string, unknown>
  const fields = { topicId, taskId, path: file, scope }
  if (!Object.values(fields).every(value => typeof value === 'string' && value.length > 0 && value.length <= 4096)) return Promise.reject(new Error('文件位置无效'))
  const url = new URL('/lumen/files/location', endpoint.baseUrl)
  for (const [key, value] of Object.entries(fields)) url.searchParams.set(key, value as string)
  return serviceLocation(endpoint, url)
}

export function libraryLocation(endpoint: Endpoint, itemId: string): Promise<FileLocation> {
  return serviceLocation(endpoint, new URL(`/lumen/library/${itemId}/location`, endpoint.baseUrl))
}

export function safeName(name: unknown, fallback: string): string {
  const base = String(typeof name === 'string' ? name : '').split(/[/\\]/).pop() ?? ''
  let clean = [...base].filter(char => char !== ':' && !/\p{Cc}/u.test(char)).join('')
  while (Buffer.byteLength(clean, 'utf8') > 180) clean = [...clean].slice(0, -1).join('')
  return !clean.trim() || clean === '.' || clean === '..' ? fallback : clean
}

export function diagnosticContent(name: unknown, content: unknown): { name: string; bytes: Buffer } {
  if (typeof content !== 'string') throw new Error('诊断 JSON 无效')
  const bytes = Buffer.from(content, 'utf8')
  if (bytes.length > DIAGNOSTIC_LIMIT) throw new Error('诊断包超过 8 MiB')
  try { JSON.parse(content) } catch { throw new Error('诊断 JSON 无效') }
  const safe = safeName(name, 'lumen-diagnostic.json')
  return { name: safe.endsWith('.json') ? safe : 'lumen-diagnostic.json', bytes }
}

export function workspaceBytes(content: unknown): Buffer {
  if (!(content instanceof Uint8Array)) throw new Error('文件编码无效')
  if (content.byteLength > WORKSPACE_LIMIT) throw new Error('文件超过 25 MiB')
  return Buffer.from(content.buffer, content.byteOffset, content.byteLength)
}
