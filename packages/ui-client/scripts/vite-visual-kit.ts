/**
 * [INPUT]: src/components/visual/frame.ts (VENDOR, VENDOR_DIRS, paths) and receiver.html; public/visual-kit/; three, d3 and katex from node_modules
 * [OUTPUT]: visualKitPlugin — the dev server answers /visual-receiver.html and /visual-kit/* with Access-Control-Allow-Origin: * (the page is an
 *           opaque origin, so its module imports are CORS requests); the build copies the vendored files and the d3 ESM shell into dist/visual-kit/vendor/
 * [POS]: the browser half of the visual origin. The wildcard ACAO is the dev server's only: the built files and the shell origin never carry it; the shell half is electron/visual.ts, which serves the receiver, the kit and the listed vendor files from dist/ with Access-Control-Allow-Origin: null
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import type { Plugin } from 'vite'
import { cpSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import * as path from 'node:path'
import vm from 'node:vm'
import { D3_SHELL, KIT_PATH, RECEIVER_PATH, VENDOR, VENDOR_DIRS } from '../src/components/visual/frame'

const here = path.dirname(new URL(import.meta.url).pathname)
const publicKit = path.join(here, '../public/visual-kit')
const receiverFile = path.join(here, '../src/components/visual/receiver.html')
const TYPES: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.json': 'application/json',
}

function moduleFile(spec: string): string {
  for (let dir = here; ; dir = path.dirname(dir)) {
    const file = path.join(dir, 'node_modules', spec)
    if (existsSync(file)) return file
    if (dir === path.dirname(dir)) throw new Error(`visual kit: ${spec} is not installed`)
  }
}

const moduleDir = (spec: string) => moduleFile(spec.replace(/\/$/, ''))

export function d3Shell(): string {
  const sandbox: Record<string, unknown> = { globalThis: {} }
  sandbox.self = sandbox.globalThis
  vm.runInNewContext(readFileSync(moduleFile('d3/dist/d3.min.js'), 'utf8'), sandbox)
  const d3 = ((sandbox.globalThis as Record<string, unknown>).d3 ?? sandbox.d3) as Record<string, unknown>
  const names = Object.keys(d3).filter(n => /^[A-Za-z_$][\w$]*$/.test(n) && n !== 'default')
  return `import './d3/d3.min.js';\nconst d3 = globalThis.d3;\nexport default d3;\nexport const { ${names.join(', ')} } = d3;\n`
}

export function receiverHtml(origin: string): string {
  return readFileSync(receiverFile, 'utf8').replaceAll('%ORIGIN%', origin)
}

function resolveKit(rel: string): string | null {
  if (VENDOR[rel]) return moduleFile(VENDOR[rel])
  for (const [prefix, spec] of Object.entries(VENDOR_DIRS)) {
    if (rel.startsWith(prefix)) {
      const dir = moduleDir(spec), file = path.join(dir, rel.slice(prefix.length))
      return file.startsWith(dir + path.sep) ? file : null
    }
  }
  const file = path.join(publicKit, rel)
  return file.startsWith(publicKit + path.sep) ? file : null
}

export function visualKitPlugin(): Plugin {
  let outDir = ''
  return {
    name: 'lumen-visual-kit',
    configResolved(config) { outDir = path.resolve(config.root, config.build.outDir) },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const url = (request.url ?? '').split('?')[0]
        if (url === RECEIVER_PATH) {
          response.setHeader('Content-Type', 'text/html; charset=utf-8')
          response.setHeader('Cache-Control', 'no-store')
          response.end(receiverHtml(`http://${request.headers.host}`))
          return
        }
        if (!url.startsWith(KIT_PATH)) return next()
        const rel = decodeURIComponent(url.slice(KIT_PATH.length))
        const body = rel === D3_SHELL ? d3Shell() : (() => {
          const file = resolveKit(rel)
          try { return file && statSync(file).isFile() ? readFileSync(file) : null } catch { return null }
        })()
        if (body === null) { response.statusCode = 404; response.end(); return }
        response.setHeader('Content-Type', TYPES[path.extname(rel)] ?? 'application/octet-stream')
        response.setHeader('Access-Control-Allow-Origin', '*')
        response.setHeader('Cache-Control', 'no-store')
        response.end(body)
      })
    },
    closeBundle() {
      const vendor = path.join(outDir, KIT_PATH.slice(1))
      for (const [rel, spec] of Object.entries(VENDOR)) {
        mkdirSync(path.dirname(path.join(vendor, rel)), { recursive: true })
        cpSync(moduleFile(spec), path.join(vendor, rel))
      }
      for (const [rel, spec] of Object.entries(VENDOR_DIRS)) cpSync(moduleDir(spec), path.join(vendor, rel), { recursive: true })
      writeFileSync(path.join(vendor, D3_SHELL), d3Shell())
    },
  }
}
