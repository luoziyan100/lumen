/**
 * [INPUT]: node:vm's Script (compile only, never run), studio/errors's StudioError, widget-check's remoteLoad, visual-types's VisualQuestion,
 *          visual-guard's SCRIPT/CLASSIC (how scripts are found) and guardVisualHtml (a page acorn cannot parse cannot be guarded, so it is refused with its line)
 * [OUTPUT]: checkVisualHtml (the static check of a visual page before it is stored; returns the literal pins to check against the paper and the questions the page asks),
 *           KIT_IMPORTS (the module specifiers a page may import)
 * [POS]: the visual half of widget-check.ts, run by visual_write before anything is written. Nothing executes: scripts are compiled, imports and calls are read as text.
 *        It refuses what would break a promise or leave the person a blank page: a remote or local load (the sandbox serves only the kit), network APIs, a page outside the kit shell,
 *        a light or material built by hand (scene3d owns them), params declared and never read or read and never declared, a data.load of a file not handed over (or of a sealed one),
 *        a loop that clears an element by removing the element itself (it never ends and freezes the app), a calc whose check is a function instead of the sample array, a prediction without a sealed answer of the same kind, a pin whose quote is not a literal, and a secret visible before the bet. The kit's in-page self-check covers the rest at runtime.
 *        Every refusal names the rule, the thing and the next step
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { Script } from 'node:vm'
import { StudioError } from './errors.ts'
import type { VisualAnswerKind, VisualQuestion } from './visual-types.ts'
import { CLASSIC, SCRIPT, VisualParseError, guardVisualHtml } from './visual-guard.ts'
import { remoteLoad } from './widget-check.ts'

export const KIT_IMPORTS = ['three', 'd3', 'katex', '@lumen/kit'] as const
const KIT_MODULE = /^@lumen\/kit\/[a-z0-9-]+\.js$/
const THREE_ADDON = /^three\/addons\/[\w/.-]+\.js$/

const STRING = String.raw`'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|\`[^\`$\\]*\``
const IMPORT = /\bimport\s+(?:[\w$*{}\s,]+?\s+from\s+)?(['"])([^'"]+)\1/g
const NETWORK = /\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b|\bEventSource\b|\bimport\s*\(|\bnavigator\.sendBeacon\b/
const HAND_BUILT = /\bnew\s+(?:THREE\.)?([A-Z]\w*(?:Light|Material))\s*\(/
const LOCAL_LOAD = /<(?!a\b)([a-z][a-z0-9-]*)\b[^>]*?\s(src|href)\s*=\s*["']?([^"'\s>]+)/gi
const SHELL = /\bclass\s*=\s*["'][^"']*\blm-shell\b/
const PIN_PAGE_QUOTE = new RegExp(String.raw`\bpage\s*:\s*(\d+)\s*,\s*quote\s*:\s*(${STRING})|\bquote\s*:\s*(${STRING})\s*,\s*page\s*:\s*(\d+)`, 'g')

function refuse(rule: string, message: string): never {
  throw new StudioError(`可视化页面${message}`, 400, 'visual.invalid', { rule })
}

function literal(text: string): string {
  const body = text.slice(1, -1)
  return body.replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|n|t|r|.)/g, (_match, escape: string) => {
    if (escape === 'n') return '\n'
    if (escape === 't') return '\t'
    if (escape === 'r') return '\r'
    if (/^u\{/.test(escape)) return String.fromCodePoint(parseInt(escape.slice(2, -1), 16))
    if (/^[ux]/.test(escape) && escape.length > 1) return String.fromCharCode(parseInt(escape.slice(1), 16))
    return escape
  })
}

function calls(code: string, name: string): string[] {
  const found: string[] = [], head = new RegExp(String.raw`(?<![\w$.])${name.replace('.', String.raw`\.`)}\s*\(`, 'g')
  for (const match of code.matchAll(head)) {
    let depth = 1, i = match.index! + match[0].length
    const start = i
    while (i < code.length && depth > 0) {
      const ch = code[i]!
      if (ch === '"' || ch === "'" || ch === '`') {
        for (i++; i < code.length && code[i] !== ch; i++) if (code[i] === '\\') i++
      } else if (ch === '/' && code[i + 1] === '/') { while (i < code.length && code[i] !== '\n') i++ }
      else if (ch === '/' && code[i + 1] === '*') { i = code.indexOf('*/', i + 2); if (i < 0) i = code.length; else i++ }
      else if (ch === '(') depth++
      else if (ch === ')') depth--
      i++
    }
    found.push(code.slice(start, i - 1))
  }
  return found
}

function field(text: string, key: string): string | null {
  const match = new RegExp(String.raw`\b${key}\s*:\s*(${STRING})`).exec(text)
  return match ? literal(match[1]!) : null
}

function compile(body: string, k: number, module: boolean) {
  const code = module ? `(async () => {\n${body.replace(IMPORT, match => match.replace(/[^\n]/g, ' '))}\n})` : body
  if (module && /^\s*export\b/m.test(body)) refuse('syntax', `的第 ${k} 个脚本有 export；页面不导出任何东西，删掉 export`)
  try { new Script(code, { filename: `visual-script-${k}.js` }) } catch (error) {
    refuse('syntax', `的第 ${k} 个脚本有语法错误：${error instanceof Error ? error.message : String(error)}。改好再写`)
  }
}

export interface VisualCheckInput {
  visible: Record<string, string>
  sealedPaths: string[]
  answers: Record<string, { kind: VisualAnswerKind; secrets: string[] }>
}

export function checkVisualHtml(html: string, input: VisualCheckInput): { pins: { page: number; quote: string }[]; questions: VisualQuestion[] } {
  const remote = remoteLoad(html)
  if (remote) refuse('remote', `引用了外网地址「${remote.slice(0, 80)}」；沙箱断网，库由 import map 给（three、d3、katex、@lumen/kit），数据用 data.load 读 files 里交来的文件`)
  for (const [, tag, attr, value] of html.matchAll(LOCAL_LOAD))
    if (!/^(data:|blob:|#)/i.test(value!)) refuse('local', `的 <${tag}> 用 ${attr} 加载了「${value!.slice(0, 80)}」；沙箱只供 kit，样式写在 <style> 里，库用 import，数据用 data.load`)
  if (!SHELL.test(html)) refuse('shell', '没有用 kit 的壳子：最外层要是 <div class="lm-shell">，里面放 .lm-side（读法）和 .lm-main（标题与 .lm-stage）；照 visual_guide 的范例起头')
  const code: string[] = []
  let k = 0, modules = 0
  for (const [, attrs, body] of html.matchAll(SCRIPT)) {
    k++
    const type = /\btype\s*=\s*["']?([^"'\s>]*)/i.exec(attrs!)?.[1]?.toLowerCase() ?? ''
    if (type === 'importmap') refuse('importmap', `的第 ${k} 个脚本是 import map；宿主已经给了 three、d3、katex 和 @lumen/kit，删掉它`)
    if (type !== 'module' && !CLASSIC.has(type)) continue
    if (type === 'module') modules++
    compile(body!, k, type === 'module')
    code.push(body!)
  }
  try { guardVisualHtml(html) } catch (error) {
    if (!(error instanceof VisualParseError)) throw error
    refuse('parse', `的第 ${error.script} 个脚本在页面第 ${error.line} 行第 ${error.column} 列解析不了：${error.message}。桌面要给每个循环加护栏，解析不了的脚本不能交；改好这一行再写`)
  }
  const all = code.join('\n')
  if (!modules || !/from\s+['"]@lumen\/kit['"]/.test(all) || !/\bstage\.ready\s*\(/.test(all) || !/\bstage\.rendered\s*\(/.test(all))
    refuse('shell', '要在 <script type="module"> 里 import { stage } from \'@lumen/kit\'，先 await stage.ready({ title })，画完调 stage.rendered()；宿主等它才截图、跑自检')
  for (const [, , spec] of all.matchAll(IMPORT))
    if (!(KIT_IMPORTS as readonly string[]).includes(spec!) && !KIT_MODULE.test(spec!) && !THREE_ADDON.test(spec!))
      refuse('import', `import 了「${spec}」；只能 import ${KIT_IMPORTS.join('、')}、@lumen/kit/<组件>.js 和 three/addons/…`)
  const network = NETWORK.exec(all)?.[0]
  if (network) refuse('network', `的脚本用了 ${network.replace(/\s*\($/, '(')}；沙箱禁止任何网络请求，数据用 data.load 读 files 里交来的文件`)
  const built = HAND_BUILT.exec(all)?.[1]
  if (built) refuse('three', `自己建了 new ${built}；灯和材质由 scene3d 按主题给，形体用 slab / tube / sphere，颜色用 material(色, { opacity, glow })`)

  for (const call of calls(all, 'data.load')) {
    const path = /^\s*(['"])([^'"]+)\1\s*$/.exec(call)?.[2]
    if (!path) refuse('data', `的 data.load(${call.slice(0, 40)}) 不是字面量路径；写成 data.load('out/x.json')，路径照 files 里的写`)
    if (input.sealedPaths.includes(path)) refuse('data', `用 data.load 读了封存文件「${path}」；封存文件只给宿主判题，页面读 files 里的公开文件`)
    if (!(path in input.visible)) refuse('data', `用 data.load 读「${path}」，可 files 里没有它；把 run_code 写出的这个文件放进 files，或改成已有的路径：${Object.keys(input.visible).join('、') || '（files 是空的）'}`)
  }

  const declared = calls(all, 'params').flatMap(args => [...args.matchAll(/\bname\s*:\s*['"]([A-Za-z_$][\w$]*)['"]/g)].map(match => match[1]!))
  const read = new Set([...all.matchAll(/\.values\.([A-Za-z_$][\w$]*)|\.values\[\s*['"]([\w$]+)['"]\s*\]/g)].map(match => (match[1] ?? match[2])!))
  const used = new Set([...read, ...[...all.matchAll(/\.set\(\s*['"]([\w$]+)['"]/g)].map(match => match[1]!),
    ...calls(all, 'predict').flatMap(args => [...(/\bparams\s*:\s*\{([^}]*)\}/.exec(args)?.[1] ?? '').matchAll(/([A-Za-z_$][\w$]*)\s*:/g)].map(match => match[1]!))])
  for (const name of declared) if (!used.has(name)) refuse('params', `声明了参数「${name}」，页面却从不读它（p.values.${name}）；删掉这个声明，或让画面跟着它变`)
  for (const name of read) if (!declared.includes(name)) refuse('params', `读了 p.values.${name}，可 params([...]) 里没有声明「${name}」；补上声明（name、type、label、范围与默认值）`)

  const selfRemove = /\bwhile\s*\(\s*([\w$.]+)\.(?:firstChild|lastChild|firstElementChild|lastElementChild|childNodes\.length|children\.length)\s*\)\s*\{?\s*\1\.remove\(\)/.exec(all)
  if (selfRemove) refuse('loop', `的「${selfRemove[0].slice(0, 60)}」删的是 ${selfRemove[1]} 自己，它的子节点还在，循环永不结束，会冻住整个应用；清空元素写 ${selfRemove[1]}.replaceChildren()`)
  for (const args of calls(all, 'calc')) {
    const name = /^\s*(['"])([^'"]+)\1/.exec(args)?.[2] ?? args.slice(0, 30)
    if (/\bcheck\s*:\s*(?:async\b|function\b|\([^)]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>)/.test(args))
      refuse('calc', `的公式 calc('${name}') 把 check 写成了函数；check 是 run_code 算出的样本数组 [{ args: [自变量…], expect: 值 }, …]，kit 开页时逐个核对`)
  }

  const questions: VisualQuestion[] = []
  for (const [n, args] of calls(all, 'predict').entries()) {
    const id = field(args, 'id'), kind = /\bkind\s*:\s*['"](choice|value|curve)['"]/.exec(args)?.[1] as VisualAnswerKind | undefined
    if (!id || !kind) refuse('predict', `的第 ${n + 1} 个 predict 没有字面量的 id 或 kind（choice / value / curve）；写成 predict({ id: 'half', kind: 'value', … })`)
    if (!/\bmoment\s*:/.test(args)) refuse('predict', `的预测「${id}」没有 moment；揭晓时画面要走到题目问的那一刻：{ step }、{ params } 或 { camera }，值可写 { from: 'answer' }`)
    if (questions.some(question => question.id === id)) refuse('predict', `有两个预测都叫「${id}」；每题的 id 唯一`)
    const answer = input.answers[id]
    if (!answer) refuse('predict', `预测「${id}」在 answers 里没有封存答案；在 answers 里补 ${id}: { kind: '${kind}', answer, reveal }`)
    if (answer.kind !== kind) refuse('predict', `预测「${id}」在页面里是 ${kind}，封存答案却是 ${answer.kind}；两边写成同一种`)
    questions.push({ id, kind })
  }
  for (const id of Object.keys(input.answers)) if (!questions.some(question => question.id === id)) refuse('predict', `answers 里有「${id}」，页面却没有这道 predict；删掉这个答案，或在页面里加上这道题`)

  const pins = [...all.matchAll(PIN_PAGE_QUOTE)].map(match => ({ page: Number(match[1] ?? match[4]), quote: literal((match[2] ?? match[3])!) }))
  const pinCalls = calls(all, 'pinned').length + [...all.matchAll(/\bpin\s*:\s*\{/g)].length
  if (pins.length < pinCalls) refuse('pin', `有 ${pinCalls} 处出处钉，只有 ${pins.length} 处写成了字面量 { page: 数字, quote: '原文' }；引文要照抄成字面量，服务才核对得了`)

  for (const [id, answer] of Object.entries(input.answers)) for (const secret of answer.secrets) {
    const where = html.includes(secret) ? '页面 html' : Object.entries(input.visible).find(([, content]) => content.includes(secret))?.[0]
    if (where) refuse('secret', `的答案「${id}」揭晓前就看得到：秘密「${secret.slice(0, 40)}」出现在 ${where} 里；把它挪进封存文件（sealedFiles），页面只在 onReveal 里画它`)
  }
  return { pins, questions }
}
