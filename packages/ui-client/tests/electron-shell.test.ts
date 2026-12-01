/**
 * [INPUT]: electron/connection.ts, files.ts, skills.ts, protocols.ts, locale.ts, visual.ts (the shell modules free of Electron imports); real temp files, symlinks and a loopback listener
 * [OUTPUT]: the Electron shell's security limits in plain Node: root choice and wake policy, private discovery, loopback-only endpoints; workspace and library
 *           path checks (escape, .., symlink, special file, item id), save limits (8 MiB JSON, 25 MiB bytes), safe names; skill packages (layout, exec bit, links, 32 MiB);
 *           the CSP equal to the Tauri one with inline-script hashes only, lumen:// path traversal, widget script store bounds; lumenwidget:// hosts (the receiver only on w<16 hex> with its cspFor header, scripts only on localhost, hoisted URLs surviving new URL); lumenvisual:// allowlist (receiver, kit .js/.css single names, exact vendor files and the d3 shell, single font names under a vendor dir) with ACAO null, snapshot rectangle bounds; external links http(s) only; native text table
 * [POS]: the unit half of the shell's security evidence; the packaged-app half (frames, preload reach, navigation, CSP in the running page) is scripts/desktop/assert-shell.mts
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync, realpathSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SERVICE_LABEL, ServiceConnection, endpointAlive, readDiscovery, selectRoot, validateDiscovery } from '../electron/connection.ts'
import { CRASH_COOLDOWN_MS, crashAction } from '../electron/crash.ts'
import { diagnosticContent, libraryFile, readableFile, safeName, validItemId, workspaceBytes, workspaceLocation } from '../electron/files.ts'
import { SKILL_LIMITS, readSkillFile, readSkillFolder } from '../electron/skills.ts'
import { CSP, WidgetScripts, appFile, cspFor, externalUrl, isAppUrl, isWidgetReceiver, widgetResponse } from '../electron/protocols.ts'
import { hoistInlineScripts } from '../src/components/widget/hoistScripts.ts'
import { widgetScriptUrl } from '../src/components/widget/origin.ts'
import { nativeText, nativeTextIn, parseLocale, setLocale } from '../electron/locale.ts'
import { isVisualReceiver, kitServed, snapshotRect, visualResponse } from '../electron/visual.ts'

const TAURI_CSP = "default-src 'self'; connect-src 'self' http://127.0.0.1:*; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net; style-src-attr 'unsafe-inline'; style-src-elem 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net; font-src 'self' data: https://fonts.gstatic.com https://cdn.jsdelivr.net; script-src 'self' lumenwidget:; frame-src 'self' lumenvisual: lumenwidget:"
const temp = (name: string) => realpathSync(mkdtempSync(join(tmpdir(), `lumen-el-${name}-`)))

test('root choice: default ~/.lumen-studio wakes only com.lumen.studio; explicit roots never wake; no fallback on bad input', () => {
  const standard = selectRoot([], undefined, '/Users/test')
  assert.deepEqual(standard, { root: '/Users/test/.lumen-studio', wakeInstalled: true })
  assert.equal(SERVICE_LABEL, 'com.lumen.studio')
  assert.deepEqual(selectRoot(['--mastra-data-root=/tmp/selected'], '/tmp/fallback', undefined), { root: '/tmp/selected', wakeInstalled: false })
  assert.deepEqual(selectRoot(['--mastra-data-root', '/tmp/flag'], '/tmp/fallback', '/Users/test'), { root: '/tmp/flag', wakeInstalled: false })
  assert.deepEqual(selectRoot([], '/tmp/preview', undefined), { root: '/tmp/preview', wakeInstalled: false })
  assert.match(JSON.stringify(selectRoot(['--mastra-data-root'], undefined, '/Users/test').root), /缺少/)
  assert.match(JSON.stringify(selectRoot(['--mastra-data-root', '--other'], undefined, '/Users/test').root), /缺少/)
  assert.match(JSON.stringify(selectRoot([], 'relative', '/Users/test').root), /绝对路径/)
  assert.match(JSON.stringify(selectRoot([], undefined, undefined).root), /无法确定/)
  assert.ok(!JSON.stringify(standard).includes('.lumen-mastra'))
})

test('discovery accepts only versioned, authenticated loopback endpoints', () => {
  const token = 'a'.repeat(64)
  assert.deepEqual(validateDiscovery({ version: 1, engine: 'mastra', baseUrl: 'http://127.0.0.1:12345', token }), { baseUrl: 'http://127.0.0.1:12345', token })
  for (const baseUrl of ['https://127.0.0.1:12345', 'http://localhost:12345', 'http://evil.example:12345', 'http://user@127.0.0.1:12345', 'http://127.0.0.1:12345/path', 'http://127.0.0.1:0', 'http://127.0.0.1:1?x=1']) {
    assert.throws(() => validateDiscovery({ version: 1, engine: 'mastra', baseUrl, token }), undefined, baseUrl)
  }
  assert.throws(() => validateDiscovery({ version: 1, engine: 'mastra', baseUrl: 'http://127.0.0.1:1', token: 'secret' }))
  assert.throws(() => validateDiscovery({ version: 1, engine: 'legacy', baseUrl: 'http://127.0.0.1:1', token }))
  assert.throws(() => validateDiscovery({ version: 2, engine: 'mastra', baseUrl: 'http://127.0.0.1:1', token }))
})

test('private discovery is read only, refuses loose permissions and links, and a stopped service stays an error', async () => {
  const root = temp('discovery')
  chmodSync(root, 0o700)
  const mode = new ServiceConnection({ root, wakeInstalled: false }, async () => { throw new Error('must not wake an explicit root') })
  assert.match((await mode.current()).error!, /未发现/)
  const listener = createServer().listen(0, '127.0.0.1')
  await new Promise(resolve => listener.once('listening', resolve))
  const port = (listener.address() as { port: number }).port
  const file = join(root, 'mastra-service.json'), content = JSON.stringify({ version: 1, engine: 'mastra', baseUrl: `http://127.0.0.1:${port}`, token: 'b'.repeat(64) })
  writeFileSync(file, content, { mode: 0o600 })
  assert.equal((await mode.current()).error, undefined)
  assert.equal(await endpointAlive(`http://127.0.0.1:${port}`), true)
  await new Promise(resolve => listener.close(resolve))
  assert.match((await mode.current()).error!, /暂未就绪/)
  assert.match((await mode.ready()).error!, /暂未就绪/, 'an explicit root is discovered only, never woken')
  chmodSync(file, 0o644)
  assert.throws(() => readDiscovery(root), /权限/)
  chmodSync(file, 0o600)
  chmodSync(root, 0o777)
  assert.throws(() => readDiscovery(root), /权限/)
  chmodSync(root, 0o700)
  rmSync(file); writeFileSync(join(root, 'linked.json'), content, { mode: 0o600 }); symlinkSync(join(root, 'linked.json'), file)
  assert.throws(() => readDiscovery(root), /链接/)
  rmSync(file); writeFileSync(file, 'x'.repeat(9000), { mode: 0o600 })
  assert.throws(() => readDiscovery(root), /过大/)
  rmSync(root, { recursive: true, force: true })
})

test('the default root wakes the registered service once per refresh and refreshes are throttled', async () => {
  let wakes = 0
  const missing = new ServiceConnection({ root: '/nonexistent/lumen-el-root', wakeInstalled: true }, async () => { wakes++; throw new Error('Mastra 后台服务尚未注册。请完成服务安装后点击重试。') })
  assert.match((await missing.ready()).error!, /尚未注册/)
  assert.equal(wakes, 1)
  assert.equal(missing.beginRefresh(2000, 10_000), true)
  assert.equal(missing.beginRefresh(0, 10_001), false, 'a running refresh is not doubled')
  missing.endRefresh()
  assert.equal(missing.beginRefresh(2000, 11_000), false, 'within the gap')
  assert.equal(missing.beginRefresh(2000, 12_001), true)
})

test('workspace files: only regular openable files inside the authorised root; the page cannot name a host path', async () => {
  const root = temp('open')
  writeFileSync(join(root, 'report.md'), 'report')
  assert.equal(readableFile({ root, path: join(root, 'report.md') }), join(root, 'report.md'))
  writeFileSync(join(root, 'run.command'), 'echo no')
  assert.throws(() => readableFile({ root, path: join(root, 'run.command') }), /保存到本机/)
  assert.throws(() => readableFile({ root: join(root, 'nested'), path: join(root, 'report.md') }))
  assert.throws(() => readableFile({ root, path: '/etc/passwd' }))
  assert.throws(() => readableFile({ root, path: `${root}/../outside.md` }))
  assert.throws(() => readableFile({ root: 'relative', path: 'report.md' }), /无效/)
  symlinkSync('/etc/hosts', join(root, 'hosts.txt'))
  assert.throws(() => readableFile({ root, path: join(root, 'hosts.txt') }), /工作区/)
  await assert.rejects(workspaceLocation({ baseUrl: 'http://127.0.0.1:1', token: 't' }, { topicId: 't', taskId: 'k', path: 7, scope: 'workspace' }), /无效/)
  await assert.rejects(workspaceLocation({ baseUrl: 'http://127.0.0.1:1', token: 't' }, '/etc/passwd'), /无效/)
  rmSync(root, { recursive: true, force: true })
})

test('library originals: library/<id>/<file> only, no .., no symlink, regular file, valid id', () => {
  const base = temp('library'), root = join(base, 'library'), item = join(root, 'item-1')
  mkdirSync(item, { recursive: true })
  const pdf = join(item, 'paper.pdf'); writeFileSync(pdf, '%PDF-')
  const at = (path: string) => ({ root, path })
  assert.equal(libraryFile('item-1', at(pdf)), pdf)
  assert.throws(() => libraryFile('item-2', at(pdf)))
  assert.throws(() => libraryFile('item-1', { root: item, path: pdf }))
  assert.throws(() => libraryFile('item-1', at(`${item}/../item-1/paper.pdf`)), /无效/)
  const outside = join(base, 'secret.pdf'); writeFileSync(outside, '%PDF-')
  assert.throws(() => libraryFile('item-1', at(outside)))
  writeFileSync(join(root, 'loose.pdf'), '%PDF-')
  assert.throws(() => libraryFile('library', at(join(root, 'loose.pdf'))))
  mkdirSync(join(item, 'folder.pdf'))
  assert.throws(() => libraryFile('item-1', at(join(item, 'folder.pdf'))))
  symlinkSync(outside, join(item, 'link.pdf')); symlinkSync(pdf, join(item, 'same.pdf'))
  assert.throws(() => libraryFile('item-1', at(join(item, 'link.pdf'))), /普通文件/)
  assert.throws(() => libraryFile('item-1', at(join(item, 'same.pdf'))), /普通文件/)
  assert.ok(validItemId('6c0e1f2a-0b4d-4f6e-9a51-3f0d2b7c9e10'))
  for (const bad of ['', '../catalog.sqlite', 'a/b', 'a%2Fb', 'a b', 'x'.repeat(65), 42]) assert.equal(validItemId(bad), false, String(bad))
  rmSync(base, { recursive: true, force: true })
})

test('saves: bounded content checked before any dialog, names reduced to a file name', () => {
  assert.deepEqual(workspaceBytes(new Uint8Array([0, 1, 2, 128, 255])), Buffer.from([0, 1, 2, 128, 255]))
  assert.throws(() => workspaceBytes('AAEC'), /编码/)
  assert.throws(() => workspaceBytes(new Uint8Array(25 * 1024 * 1024 + 1)), /25 MiB/)
  assert.equal(workspaceBytes(new Uint8Array(25 * 1024 * 1024)).length, 25 * 1024 * 1024)
  assert.equal(diagnosticContent('../x/pack.json', '{"a":1}').name, 'pack.json')
  assert.equal(diagnosticContent('pack.txt', '{}').name, 'lumen-diagnostic.json')
  assert.throws(() => diagnosticContent('a.json', 'not json'), /无效/)
  assert.throws(() => diagnosticContent('a.json', `"${'x'.repeat(8 * 1024 * 1024)}"`), /8 MiB/)
  assert.equal(safeName('../../notes.pdf', 'file'), 'notes.pdf')
  assert.equal(safeName('C:\\temp\\笔记.md', 'file'), '笔记.md')
  assert.equal(safeName('..', 'file'), 'file')
  assert.equal(safeName('/Users/me/', 'file'), 'file')
  assert.ok(Buffer.byteLength(safeName('资料'.repeat(100), 'file')) <= 180)
})

test('skill packages keep layout and exec bits, refuse links and oversize', () => {
  const base = temp('skills'), root = join(base, 'research')
  mkdirSync(join(root, 'scripts'), { recursive: true }); mkdirSync(join(root, 'empty-output'))
  writeFileSync(join(root, 'SKILL.md'), '# Complete skill')
  writeFileSync(join(root, 'scripts/run.py'), 'print(1)'); chmodSync(join(root, 'scripts/run.py'), 0o700)
  writeFileSync(join(root, 'source.bin'), Buffer.from([0, 128, 255]))
  const files = readSkillFolder(root)
  assert.equal(files.length, 5)
  assert.ok(files.some(file => file.path === 'research/empty-output' && file.directory))
  assert.ok(files.some(file => file.path === 'research/scripts/run.py' && file.executable))
  assert.deepEqual([...files.find(file => file.path === 'research/source.bin')!.bytes!], [0, 128, 255])
  assert.deepEqual(readSkillFile(join(root, 'SKILL.md')).map(file => file.path), ['research/SKILL.md'])
  symlinkSync('/etc/passwd', join(root, 'escaped.md'))
  assert.throws(() => readSkillFolder(root), /链接/)
  rmSync(join(root, 'escaped.md'))
  symlinkSync(root, join(base, 'linked'))
  assert.throws(() => readSkillFolder(join(base, 'linked')), /普通技能目录/)
  writeFileSync(join(root, 'huge.bin'), Buffer.alloc(SKILL_LIMITS.bytes + 1))
  assert.throws(() => readSkillFolder(root), /32 MiB/)
  rmSync(join(root, 'huge.bin'))
  const missing = join(base, 'nope'); mkdirSync(missing)
  assert.throws(() => readSkillFolder(missing), /SKILL\.md/)
  rmSync(base, { recursive: true, force: true })
})

test('skill packages stop at 4096 entries and 32 levels', () => {
  const base = temp('skill-limits'), wide = join(base, 'wide')
  mkdirSync(wide); writeFileSync(join(wide, 'SKILL.md'), '#')
  for (let i = 0; i < SKILL_LIMITS.entries; i++) writeFileSync(join(wide, `f${i}`), '')
  assert.throws(() => readSkillFolder(wide), /上限/)
  const deep = join(base, 'deep'); let path = deep
  mkdirSync(deep); writeFileSync(join(deep, 'SKILL.md'), '#')
  for (let i = 0; i <= SKILL_LIMITS.depth; i++) { path = join(path, 'd'); mkdirSync(path) }
  assert.throws(() => readSkillFolder(deep), /上限/)
  rmSync(base, { recursive: true, force: true })
})

test('CSP equals the Tauri one; HTML adds only its own inline script hashes', () => {
  assert.equal(CSP, TAURI_CSP)
  assert.equal(cspFor('<script type="module" src="/a.js"></script>'), TAURI_CSP)
  const withInline = cspFor('<script>parent.postMessage(1,"*")</script><script src="x.js"></script>')
  assert.match(withInline, /script-src 'self' lumenwidget: 'sha256-[A-Za-z0-9+/=]+'; frame-src 'self' lumenvisual: lumenwidget:$/)
  assert.ok(!/unsafe-inline'[^;]*lumenwidget|script-src[^;]*unsafe-(inline|eval)/.test(withInline))
})

test('lumen://app serves only files under dist, with the CSP on HTML', async () => {
  const dist = temp('dist')
  writeFileSync(join(dist, 'index.html'), '<html><script>1</script></html>'); writeFileSync(join(dist, 'a.js'), 'x'); writeFileSync(join(dist, 'widget-receiver.html'), 'receiver')
  writeFileSync(join(dist, '..', 'secret.txt'), 'no')
  const index = await appFile(dist, 'lumen://app/')
  assert.equal(index.status, 200)
  assert.match(index.headers['Content-Security-Policy']!, /sha256-/)
  assert.equal((await appFile(dist, 'lumen://app/a.js')).headers['Content-Type'], 'text/javascript; charset=utf-8')
  assert.equal((await appFile(dist, 'lumen://app/a.js')).headers['Content-Security-Policy'], undefined)
  for (const url of ['lumen://app/../secret.txt', 'lumen://app/%2e%2e/secret.txt', 'lumen://app/..%2Fsecret.txt', 'lumen://other/index.html', 'lumen://app/missing.js', 'lumen://app/x%00.js', 'lumen://app/%E0%A4%A', 'lumen://app/widget-receiver.html']) {
    assert.equal((await appFile(dist, url)).status, 404, url)
  }
  assert.ok(isAppUrl('lumen://app/index.html'))
  for (const url of ['lumen://evil/', 'lumen://app:81/', 'http://app/', 'lumenwidget://app/', 'not a url']) assert.equal(isAppUrl(url), false, url)
  rmSync(dist, { recursive: true, force: true }); rmSync(join(dist, '..', 'secret.txt'), { force: true })
})

test('lumenvisual://v<16 hex> serves the receiver, the kit and the listed vendor files only, all with ACAO null', async () => {
  const dist = temp('visual'), kit = join(dist, 'visual-kit')
  for (const dir of ['vendor/three', 'vendor/katex/fonts', 'vendor/katex/fonts/sub', 'vendor/d3', 'vendor/extra']) mkdirSync(join(kit, dir), { recursive: true })
  for (const file of ['receiver.js', 'kit.css', 'CLAUDE.md', 'vendor/three/three.module.js', 'vendor/three/other.js', 'vendor/d3.mjs', 'vendor/d3/d3.min.js', 'vendor/katex/fonts/KaTeX_Main-Regular.woff2', 'vendor/katex/fonts/sub/x.woff2', 'vendor/extra/x.js']) writeFileSync(join(kit, file), 'x')
  writeFileSync(join(dist, 'index.html'), 'app')
  const template = '<script src="%ORIGIN%/visual-kit/receiver.js"></script>'
  const receiver = await visualResponse(dist, template, 'lumenvisual://v0123456789abcdef/visual-receiver.html')
  assert.equal(receiver.status, 200)
  assert.equal(Buffer.from(receiver.body!).toString(), '<script src="lumenvisual://v0123456789abcdef/visual-kit/receiver.js"></script>')
  assert.equal(receiver.headers['Access-Control-Allow-Origin'], 'null')
  for (const rel of ['receiver.js', 'kit.css', 'vendor/three/three.module.js', 'vendor/d3.mjs', 'vendor/d3/d3.min.js', 'vendor/katex/fonts/KaTeX_Main-Regular.woff2']) {
    const answer = await visualResponse(dist, template, `lumenvisual://v0123456789abcdef/visual-kit/${rel}`)
    assert.equal(answer.status, 200, rel)
    assert.equal(answer.headers['Access-Control-Allow-Origin'], 'null', rel)
  }
  assert.equal((await visualResponse(dist, template, 'lumenvisual://v0123456789abcdef/visual-kit/vendor/katex/fonts/KaTeX_Main-Regular.woff2')).headers['Content-Type'], 'font/woff2')
  for (const url of ['lumenvisual://v0123456789abcdef/visual-kit/CLAUDE.md', 'lumenvisual://v0123456789abcdef/visual-kit/vendor/three/other.js', 'lumenvisual://v0123456789abcdef/visual-kit/vendor/extra/x.js',
    'lumenvisual://v0123456789abcdef/visual-kit/vendor/katex/fonts/sub/x.woff2', 'lumenvisual://v0123456789abcdef/visual-kit/../index.html', 'lumenvisual://v0123456789abcdef/visual-kit/%2e%2e/index.html',
    'lumenvisual://v0123456789abcdef/visual-kit/vendor/katex/fonts/..%2F..%2F..%2Findex.html', 'lumenvisual://v0123456789abcdef/index.html', 'lumenvisual://evil/visual-receiver.html', 'lumenvisual://localhost/visual-receiver.html', 'lumenvisual://v0123456789ABCDEF0/visual-receiver.html',
    'lumenvisual://v0123456789abcdef/visual-kit/missing.js', 'lumenvisual://v0123456789abcdef/visual-kit/%E0%A4%A.js', 'lumen://app/visual-receiver.html']) {
    const answer = await visualResponse(dist, template, url)
    assert.equal(answer.status, 404, url)
    assert.equal(answer.body, undefined, url)
  }
  assert.ok(kitServed('stage.js') && kitServed('kit.css') && kitServed('vendor/katex/fonts/KaTeX_AMS-Regular.ttf'))
  for (const rel of ['CLAUDE.md', 'sub/stage.js', '..js', '.hidden.js', 'vendor/katex/fonts/', 'vendor/katex/fonts/..', 'vendor/katex/fonts/x.js', 'vendor/katex/fonts/sub/x.woff2', 'vendor/three/other.js', 'vendor/x.js']) {
    assert.equal(kitServed(rel), false, rel)
  }
  assert.ok(isVisualReceiver('lumenvisual://v0123456789abcdef/visual-receiver.html'))
  const other = await visualResponse(dist, template, 'lumenvisual://vfedcba9876543210/visual-receiver.html')
  assert.equal(Buffer.from(other.body!).toString(), '<script src="lumenvisual://vfedcba9876543210/visual-kit/receiver.js"></script>', 'each host gets a receiver pointing at itself')
  for (const url of ['lumenvisual://v0123456789abcdef/visual-receiver.html?x=1', 'lumenvisual://v0123456789abcdef/visual-kit/receiver.js', 'lumenvisual://other/visual-receiver.html', 'lumenvisual://localhost/visual-receiver.html', 'lumenvisual://v0123/visual-receiver.html', 'lumen://app/visual-receiver.html', 'http://localhost/visual-receiver.html', 'nope']) {
    assert.equal(isVisualReceiver(url), false, url)
  }
  rmSync(dist, { recursive: true, force: true })
})

test('visual snapshot: finite rectangles inside 4096 per side only, rounded for capturePage', () => {
  assert.deepEqual(snapshotRect({ x: 10.4, y: 0, width: 600.6, height: 400 }), { x: 10, y: 0, width: 601, height: 400 })
  for (const bad of [null, {}, { x: -1, y: 0, width: 10, height: 10 }, { x: 0, y: 0, width: 0.5, height: 10 }, { x: 0, y: 0, width: 4097, height: 10 },
    { x: 0, y: 0, width: NaN, height: 10 }, { x: '0', y: 0, width: 10, height: 10 }, { x: 0, y: 0, width: Infinity, height: 10 }]) {
    assert.throws(() => snapshotRect(bad), /invalid rectangle/, JSON.stringify(bad))
  }
})

const RECEIVER = '<html><script>parent.postMessage(1,"*")</script></html>'

test('widget scripts: only registered bytes, 256 KiB each, 64 kept', () => {
  const store = new WidgetScripts()
  const id = store.put('console.log(1)')
  assert.deepEqual(widgetResponse(store, RECEIVER, `lumenwidget://localhost/${id}.js`), { status: 200, body: 'console.log(1)', headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' } })
  assert.equal(widgetResponse(store, RECEIVER, 'lumenwidget://localhost/999.js').status, 404)
  assert.throws(() => store.put('x'.repeat(256 * 1024 + 1)), /too large/)
  assert.throws(() => store.put(42), /text/)
  for (let i = 0; i < 64; i++) store.put(`s${i}`)
  assert.equal(widgetResponse(store, RECEIVER, `lumenwidget://localhost/${id}.js`).status, 404, 'the oldest is evicted at 64')
})

test('lumenwidget://w<16 hex> serves the receiver only, with the CSP lumen://app gave it; scripts only on localhost', () => {
  const store = new WidgetScripts()
  const id = store.put('console.log(1)')
  const receiver = widgetResponse(store, RECEIVER, 'lumenwidget://w0123456789abcdef/widget-receiver.html')
  assert.equal(receiver.status, 200)
  assert.equal(receiver.body, RECEIVER)
  assert.equal(receiver.headers['Content-Type'], 'text/html; charset=utf-8')
  assert.equal(receiver.headers['Content-Security-Policy'], cspFor(RECEIVER))
  assert.match(receiver.headers['Content-Security-Policy']!, /script-src 'self' lumenwidget: 'sha256-[A-Za-z0-9+/=]+';/)
  for (const url of [`lumenwidget://w0123456789abcdef/${id}.js`, 'lumenwidget://localhost/widget-receiver.html', 'lumenwidget://w0123456789abcdef/widget-receiver.html?x=1', 'lumenwidget://w0123456789abcdef/index.html',
    'lumenwidget://w0123/widget-receiver.html', 'lumenwidget://W0123456789ABCDEF/widget-receiver.html', 'lumenwidget://v0123456789abcdef/widget-receiver.html', 'lumenwidget://other/widget-receiver.html',
    `lumenwidget://other/${id}.js`, `lumenwidget://localhost:81/${id}.js`, `lumenwidget://user@localhost/${id}.js`, 'lumen://app/widget-receiver.html', 'nope']) {
    assert.equal(widgetResponse(store, RECEIVER, url).status, 404, url)
  }
  assert.ok(isWidgetReceiver('lumenwidget://wfedcba9876543210/widget-receiver.html'))
  for (const url of ['lumenwidget://w0123456789abcdef/widget-receiver.html?x=1', 'lumenwidget://localhost/widget-receiver.html', 'lumenwidget://w0123456789abcdef/1.js', 'lumen://app/widget-receiver.html', 'http://localhost:5180/widget-receiver.html', 'nope']) {
    assert.equal(isWidgetReceiver(url), false, url)
  }
})

test('a hoisted script URL survives new URL and still reaches its registered bytes', async () => {
  const store = new WidgetScripts()
  const html = await hoistInlineScripts('<p>x</p><script>document.body.dataset.ok="1"</script>', async code => store.put(code))
  const src = /src="([^"]+)"/.exec(html)![1]!
  assert.equal(src, widgetScriptUrl('1'))
  assert.equal(new URL(src).href, src, 'scheme, host and path keep their case and shape')
  const answer = widgetResponse(store, RECEIVER, new URL(src).href)
  assert.equal(answer.status, 200)
  assert.equal(answer.body, 'document.body.dataset.ok="1"')
})

test('external links: http(s) only, no control characters', () => {
  assert.equal(externalUrl(' https://example.com/a '), 'https://example.com/a')
  for (const bad of ['file:///etc/passwd', 'javascript:alert(1)', 'lumen://app/', 'https://a.com/\nx', 'ftp://x', 42]) assert.throws(() => externalUrl(bad), undefined, String(bad))
})

test('native text table: both languages, English for unknown ids', () => {
  for (const key of ['pickSkillFolder', 'pickSkillFile', 'saveFile', 'crashMessage', 'crashDetail', 'retry', 'quit'] as const) {
    assert.ok(nativeTextIn('en', key) && nativeTextIn('zh', key) && nativeTextIn('en', key) !== nativeTextIn('zh', key))
  }
  assert.equal(parseLocale('zh'), 'zh')
  for (const id of ['en', '', 'fr', 'zh-CN', 'ZH', 3]) assert.equal(parseLocale(id), 'en')
  setLocale('zh'); assert.equal(nativeText('saveFile'), '保存到本机')
  setLocale('xx'); assert.equal(nativeText('saveFile'), 'Save a copy')
  assert.match(nativeTextIn('zh', 'crashDetail'), /\{reason\}.*\{code\}/, 'the crash detail names the reason and the exit code')
})

test('a dead main renderer: the first death in a while loads the page again, one that follows within the cooldown asks the person', () => {
  assert.equal(crashAction([]), 'reload')
  assert.equal(crashAction([1_000]), 'reload')
  assert.equal(crashAction([1_000, 1_000 + CRASH_COOLDOWN_MS]), 'reload', 'exactly the cooldown apart is a while')
  assert.equal(crashAction([1_000, 1_000 + CRASH_COOLDOWN_MS - 1]), 'ask')
  assert.equal(crashAction([1_000, 2_000, 3_000]), 'ask')
  assert.equal(crashAction([1_000, 2_000, 2_000 + CRASH_COOLDOWN_MS]), 'reload', 'a quiet stretch after a loop starts over')
})
