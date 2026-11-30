/**
 * [INPUT]: src/components/visual/frame.ts (VISUAL_SCHEME, VISUAL_HOST, receiver and kit paths, VENDOR, VENDOR_DIRS, D3_SHELL); protocols.ts (readInside, mimeType)
 * [OUTPUT]: isVisualReceiver(url), kitServed(rel), visualResponse(dist, receiverTemplate, url), snapshotRect(rect)
 * [POS]: the visual view's shell half, the Electron counterpart of Tauri's visual.rs, without Electron imports so tests reach it in plain Node.
 *        lumenvisual://v<16 hex> (a host the page draws for each iframe, so each document is its own site and renderer; localhost and any other host are refused) answers the receiver document (its %ORIGIN% is that same host) and the kit under dist/visual-kit/: the kit's own .js/.mjs/.css as single file names (public/visual-kit/),
 *        the exact VENDOR files, the d3 ESM shell, and single font file names (.woff2/.woff/.ttf) under a VENDOR_DIRS prefix (KaTeX fonts). Everything else is 404. Every answer carries Access-Control-Allow-Origin: null,
 *        because only the opaque-origin page may read the kit as modules. main.ts lets frames navigate to the receiver and nowhere else on this scheme;
 *        ipc.ts captures the rectangle snapshotRect accepts, the page's own iframe, and never chooses what to capture
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { D3_SHELL, KIT_PATH, RECEIVER_PATH, VENDOR, VENDOR_DIRS, VISUAL_HOST, VISUAL_SCHEME } from '../src/components/visual/frame.ts'
import { mimeType, readInside, type FileResponse } from './protocols.ts'

const MAX_SIDE = 4096
const KIT_FILE = /^[\w-][\w.-]*\.(?:js|mjs|css)$/
const FONT_FILE = /^[\w-][\w.-]*\.(?:woff2|woff|ttf)$/
const HEADERS = { 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': 'null' }

function visualUrl(url: string): URL | null {
  try {
    const parsed = new URL(url)
    return parsed.protocol === `${VISUAL_SCHEME}:` && VISUAL_HOST.test(parsed.host) && !parsed.username && !parsed.password ? parsed : null
  } catch { return null }
}

export function isVisualReceiver(url: string): boolean {
  const parsed = visualUrl(url)
  return !!parsed && parsed.pathname === RECEIVER_PATH && !parsed.search
}

export function kitServed(rel: string): boolean {
  if (rel in VENDOR || rel === D3_SHELL) return true
  if (KIT_FILE.test(rel)) return true
  return Object.keys(VENDOR_DIRS).some(prefix => rel.startsWith(prefix) && FONT_FILE.test(rel.slice(prefix.length)))
}

export async function visualResponse(dist: string, receiverTemplate: string, url: string): Promise<FileResponse> {
  const missing: FileResponse = { status: 404, headers: { ...HEADERS } }
  const parsed = visualUrl(url)
  if (!parsed) return missing
  if (isVisualReceiver(url)) {
    return { status: 200, body: Buffer.from(receiverTemplate.replaceAll('%ORIGIN%', `${VISUAL_SCHEME}://${parsed.host}`)), headers: { 'Content-Type': 'text/html; charset=utf-8', ...HEADERS } }
  }
  let pathname: string
  try { pathname = decodeURIComponent(parsed.pathname) } catch { return missing }
  if (!pathname.startsWith(KIT_PATH)) return missing
  const rel = pathname.slice(KIT_PATH.length)
  if (!kitServed(rel)) return missing
  const body = await readInside(`${dist}${KIT_PATH}`, rel)
  return body ? { status: 200, body, headers: { 'Content-Type': mimeType(rel), ...HEADERS } } : missing
}

export function snapshotRect(rect: unknown): { x: number; y: number; width: number; height: number } {
  const { x, y, width, height } = (rect ?? {}) as Record<string, unknown>
  const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
  if (!finite(x) || !finite(y) || !finite(width) || !finite(height)) throw new Error('invalid rectangle')
  if (x < 0 || y < 0 || width < 1 || height < 1 || width > MAX_SIDE || height > MAX_SIDE) throw new Error('invalid rectangle')
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) }
}
