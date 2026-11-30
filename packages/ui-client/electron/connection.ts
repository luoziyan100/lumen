/**
 * [INPUT]: process arguments, LUMEN_MASTRA_HOME and HOME; the private mastra-service.json discovery under the data root; node:net for the liveness probe; /bin/launchctl for the registered com.lumen.studio
 * [OUTPUT]: Connection, SERVICE_LABEL, selectRoot, readDiscovery, validateDiscovery, endpointAlive, ServiceConnection (current/ready/beginRefresh/endpoint)
 * [POS]: the shell's only service discovery boundary, the Electron port of mastra.rs. Default root ~/.lumen-studio wakes only com.lumen.studio
 *        (kickstart without -k: no install, no kill); an explicit root (--mastra-data-root over LUMEN_MASTRA_HOME) is discovered only.
 *        Any failure stays a visible error: never ~/.lumen-mastra, never an old label. main.ts decides which page receives the result.
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { execFile } from 'node:child_process'
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, type Stats } from 'node:fs'
import { connect } from 'node:net'
import * as path from 'node:path'

export const SERVICE_LABEL = 'com.lumen.studio'

export interface Connection { baseUrl: string; token: string; error?: string }
export interface RootChoice { root: string | { error: string }; wakeInstalled: boolean }

export function selectRoot(args: readonly string[], fallback: string | undefined, home: string | undefined): RootChoice {
  let selected = fallback || undefined
  for (let index = 0; index < args.length; index++) {
    const argument = args[index]!
    if (argument === '--mastra-data-root') {
      const value = args[index + 1]
      if (value === undefined || value.startsWith('--')) return { root: { error: '缺少 --mastra-data-root 的目录参数' }, wakeInstalled: false }
      selected = value; index++
    } else if (argument.startsWith('--mastra-data-root=')) selected = argument.slice('--mastra-data-root='.length)
  }
  const wakeInstalled = selected === undefined
  const root = selected ?? (home ? path.join(home, '.lumen-studio') : undefined)
  if (root === undefined) return { root: { error: '无法确定用户研究数据目录' }, wakeInstalled }
  if (!path.isAbsolute(root)) return { root: { error: 'Mastra 数据根必须是绝对路径' }, wakeInstalled }
  return { root, wakeInstalled }
}

function privateEnough(stats: Stats, directory: boolean): void {
  const forbidden = directory ? 0o022 : 0o077
  if (stats.uid !== process.getuid!() || (stats.mode & forbidden) !== 0) throw new Error('Mastra 目录或发现文件权限不安全（目录不可他人写入，文件需 0600）')
}

export function validateDiscovery(value: unknown): Connection {
  const discovery = value as { version?: unknown; engine?: unknown; baseUrl?: unknown; token?: unknown }
  if (discovery?.version !== 1 || discovery.engine !== 'mastra') throw new Error('服务发现版本或引擎不匹配')
  let url: URL
  try { url = new URL(String(discovery.baseUrl)) } catch { throw new Error('服务地址无效') }
  const port = Number(url.port)
  const valid = url.protocol === 'http:' && url.hostname === '127.0.0.1' && port > 0 && !url.username && !url.password
    && url.pathname === '/' && !url.search && !url.hash
  if (!valid) throw new Error('服务地址必须是 http://127.0.0.1:<port>')
  if (typeof discovery.token !== 'string' || !/^[0-9a-fA-F]{64}$/.test(discovery.token)) throw new Error('服务令牌格式无效')
  return { baseUrl: url.origin, token: discovery.token }
}

export function readDiscovery(root: string): Connection {
  let directory: Stats
  try { directory = lstatSync(root) } catch { throw new Error('找不到研究数据目录') }
  if (!directory.isDirectory() || directory.isSymbolicLink()) throw new Error('数据根必须是普通目录')
  privateEnough(directory, true)
  const file = path.join(root, 'mastra-service.json')
  let before: Stats
  try { before = lstatSync(file) } catch { throw new Error('未发现 mastra-service.json，请先启动新服务') }
  if (!before.isFile() || before.isSymbolicLink()) throw new Error('服务发现文件不得为链接或特殊文件')
  privateEnough(before, false)
  let fd: number
  try { fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW) } catch { throw new Error('无法打开服务发现文件') }
  try {
    const opened = fstatSync(fd)
    privateEnough(opened, false)
    if (opened.dev !== before.dev || opened.ino !== before.ino) throw new Error('服务发现文件在读取期间改变')
    const bytes = Buffer.alloc(8193), length = readSync(fd, bytes, 0, bytes.length, null)
    if (length > 8192) throw new Error('服务发现文件过大')
    let parsed: unknown
    try { parsed = JSON.parse(bytes.subarray(0, length).toString('utf8')) } catch { throw new Error('服务发现文件格式无效') }
    return validateDiscovery(parsed)
  } finally { closeSync(fd) }
}

export function endpointAlive(baseUrl: string, timeoutMs = 300): Promise<boolean> {
  const port = Number(new URL(baseUrl).port)
  return new Promise(resolve => {
    const socket = connect({ host: '127.0.0.1', port })
    const done = (alive: boolean) => { socket.destroy(); resolve(alive) }
    socket.setTimeout(timeoutMs, () => done(false))
    socket.once('connect', () => done(true))
    socket.once('error', () => done(false))
  })
}

function launchctl(action: 'print' | 'kickstart'): Promise<boolean> {
  const target = `gui/${process.getuid!()}/${SERVICE_LABEL}`
  return new Promise(resolve => execFile('/bin/launchctl', [action, target], { timeout: 10_000 }, error => resolve(!error)))
}

async function wakeInstalledService(): Promise<void> {
  if (process.platform !== 'darwin') throw new Error('请先启动此数据目录的 Mastra 服务，再点击重试。')
  if (!(await launchctl('print'))) throw new Error('Mastra 后台服务尚未注册。请完成服务安装后点击重试。')
  if (!(await launchctl('kickstart'))) throw new Error('无法唤醒 Mastra 后台服务，请检查服务状态后重试。')
}

export class ServiceConnection {
  readonly root: RootChoice['root']
  readonly wakeInstalled: boolean
  readonly #wake: () => Promise<void>
  #last: number | undefined
  #running = false

  constructor(choice: RootChoice, wake: () => Promise<void> = wakeInstalledService) {
    this.root = choice.root
    this.wakeInstalled = choice.wakeInstalled
    this.#wake = wake
  }

  get isolatedRoot(): string | undefined { return !this.wakeInstalled && typeof this.root === 'string' ? this.root : undefined }

  async current(): Promise<Connection> {
    try {
      if (typeof this.root !== 'string') throw new Error(this.root.error)
      const connection = readDiscovery(this.root)
      if (!(await endpointAlive(connection.baseUrl))) return { ...connection, error: '研究服务暂未就绪。可点击重试重新发现服务。' }
      return connection
    } catch (error) {
      return { baseUrl: '', token: '', error: `无法连接研究服务：${(error as Error).message}` }
    }
  }

  async ready(): Promise<Connection> {
    let connection = await this.current()
    if (!connection.error || !this.wakeInstalled || typeof this.root !== 'string') return connection
    try { await this.#wake() } catch (error) { return { ...connection, error: (error as Error).message } }
    for (let attempt = 0; attempt < 20; attempt++) {
      connection = await this.current()
      if (!connection.error) return connection
      await new Promise(resolve => setTimeout(resolve, 150))
    }
    return { ...connection, error: '研究服务已请求启动，但尚未就绪。请稍后重试；若持续失败，请检查 Mastra 服务日志。' }
  }

  async endpoint(): Promise<{ baseUrl: string; token: string }> {
    const connection = await this.current()
    if (connection.error) throw new Error(connection.error)
    return connection
  }

  beginRefresh(minGapMs: number, now = Date.now()): boolean {
    if (this.#running || (this.#last !== undefined && now - this.#last < minGapMs)) return false
    this.#last = now; this.#running = true
    return true
  }

  endRefresh(): void { this.#running = false }
}
