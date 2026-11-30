/**
 * [INPUT]: the package's vite (port 5180, strict) and the electron binary path the electron package exports; extra arguments such as --mastra-data-root
 * [OUTPUT]: npm run desktop:dev: vite first, then Electron on LUMEN_DEV_URL=http://localhost:5180; either one ending stops the other
 * [POS]: development wiring only, no new package. main.ts trusts the dev origin only in an unpackaged run, so a packaged app never loads 5180
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('..', import.meta.url))
const electron = createRequire(import.meta.url)('electron') as string
const URL_5180 = 'http://localhost:5180'

const vite = spawn(process.execPath, [fileURLToPath(import.meta.resolve('vite/bin/vite.js')), '--port', '5180', '--strictPort'], { cwd: here, stdio: 'inherit' })
let shell: ChildProcess | undefined
const stop = (code: number) => { shell?.kill(); vite.kill(); process.exit(code) }
vite.once('exit', code => stop(code ?? 1))
process.once('SIGINT', () => stop(130))

for (let attempt = 0; ; attempt++) {
  try { if ((await fetch(URL_5180)).ok) break } catch {}
  if (attempt > 240) stop(1)
  await new Promise(resolve => setTimeout(resolve, 250))
}
shell = spawn(electron, ['.', ...process.argv.slice(2)], { cwd: here, stdio: 'inherit', env: { ...process.env, LUMEN_DEV_URL: URL_5180 } })
shell.once('exit', code => stop(code ?? 0))
