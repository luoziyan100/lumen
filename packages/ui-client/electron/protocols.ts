/**
 * [INPUT]: node:crypto sha256 and node:fs/promises; the built web bundle directory (dist/); scripts the trusted page registers through widget IPC
 * [OUTPUT]: APP_SCHEME/APP_ORIGIN/WIDGET_SCHEME, CSP, PRIVILEGED_SCHEMES, externalUrl (http(s) only, no control characters), isAppUrl (Node's URL gives custom schemes the origin "null", so protocol and host are compared), cspFor(html), appFile(dist, url), WidgetScripts, widgetResponse
 * [POS]: the shell's two custom schemes without Electron imports, so tests reach them in plain Node. main.ts binds them to the window's session.
 *        lumen://app serves dist (inside the read-only app.asar, so paths are resolved, not realpath'd: asar has no realpath) with the Tauri-era CSP as a response header; every HTML also gets the sha256 of its inline scripts, as Tauri did,
 *        so the widget receiver's own script runs while page-made inline scripts stay blocked. lumenwidget:// serves only registered bytes.
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import * as path from 'node:path'

export const APP_SCHEME = 'lumen'
export const APP_ORIGIN = `${APP_SCHEME}://app`
export const WIDGET_SCHEME = 'lumenwidget'

export const CSP = "default-src 'self'; connect-src 'self' http://127.0.0.1:*; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net; style-src-attr 'unsafe-inline'; style-src-elem 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net; font-src 'self' data: https://fonts.gstatic.com https://cdn.jsdelivr.net; script-src 'self' lumenwidget:; frame-src 'self' lumenvisual:"

export const PRIVILEGED_SCHEMES = [
  { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true } },
  { scheme: WIDGET_SCHEME, privileges: { secure: true, corsEnabled: true } },
]

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg',
  '.wasm': 'application/wasm', '.bcmap': 'application/octet-stream', '.pfb': 'application/octet-stream', '.txt': 'text/plain; charset=utf-8',
}

export function cspFor(html: string): string {
  const hashes = [...html.matchAll(/<script\b(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi)]
    .map(match => `'sha256-${createHash('sha256').update(match[1]!, 'utf8').digest('base64')}'`)
  return hashes.length ? CSP.replace("script-src 'self' lumenwidget:", `script-src 'self' lumenwidget: ${[...new Set(hashes)].join(' ')}`) : CSP
}

export function isAppUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === `${APP_SCHEME}:` && parsed.host === 'app' && !parsed.username && !parsed.password && !parsed.port
  } catch { return false }
}

export function externalUrl(url: unknown): string {
  if (typeof url !== 'string') throw new Error('invalid url')
  const href = url.trim()
  if (/[\n\r\0]/.test(href)) throw new Error('invalid url')
  if (!/^https?:\/\//i.test(href)) throw new Error('only http(s)')
  return new URL(href).href
}

export async function appFile(dist: string, url: string): Promise<{ status: number; body?: Uint8Array; headers: Record<string, string> }> {
  if (!isAppUrl(url)) return { status: 404, headers: {} }
  const parsed = new URL(url)
  const relative = decodeURIComponent(parsed.pathname).replace(/^\/+/, '') || 'index.html'
  if (relative.split('/').some(part => part === '..' || part === '.') || relative.includes('\0')) return { status: 404, headers: {} }
  const root = path.resolve(dist), file = path.resolve(root, relative)
  if (!file.startsWith(root + path.sep)) return { status: 404, headers: {} }
  try { if (!(await stat(file)).isFile()) return { status: 404, headers: {} } } catch { return { status: 404, headers: {} } }
  const type = MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream'
  const body = await readFile(file)
  const headers: Record<string, string> = { 'Content-Type': type }
  if (type.startsWith('text/html')) headers['Content-Security-Policy'] = cspFor(body.toString('utf8'))
  return { status: 200, body, headers }
}

export class WidgetScripts {
  readonly #map = new Map<string, string>()
  #seq = 1

  put(code: unknown): string {
    if (typeof code !== 'string') throw new Error('script must be text')
    if (Buffer.byteLength(code, 'utf8') > 256 * 1024) throw new Error('script too large')
    const id = String(this.#seq++)
    if (this.#map.size >= 64) this.#map.delete(this.#map.keys().next().value!)
    this.#map.set(id, code)
    return id
  }

  get(id: string): string | undefined { return this.#map.get(id) }
}

export function widgetResponse(store: WidgetScripts, url: string): { status: number; body?: string; headers: Record<string, string> } {
  const name = new URL(url).pathname.replace(/^\/+/, '')
  const code = store.get(name.endsWith('.js') ? name.slice(0, -3) : name)
  if (code === undefined) return { status: 404, headers: {} }
  return { status: 200, body: code, headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' } }
}
