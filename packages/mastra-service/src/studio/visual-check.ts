/**
 * [INPUT]: node:vm's Script (compile only, never run), studio/errors's StudioError, widget-check's remoteLoad, visual-types's VisualQuestion,
 *          visual-guard's SCRIPT/CLASSIC/pageScripts (how scripts are found), guardVisualHtml (a page acorn cannot parse cannot be guarded, so it is refused with its line),
 *          and parseScript/walk/position (the color rule reads the same acorn tree and names the same page line)
 * [OUTPUT]: checkVisualHtml (the static check of a visual page before it is stored; returns the literal pins to check against the paper and the questions the page asks),
 *           KIT_IMPORTS (the module specifiers a page may import)
 * [POS]: the visual half of widget-check.ts, run by visual_write before anything is written. Nothing executes: scripts are compiled, imports and calls are read as text.
 *        It refuses what would break a promise or leave the person a blank page: a remote or local load (the sandbox serves only the kit), network APIs, a page outside the kit shell,
 *        a light or material built by hand (scene3d owns them), params declared and never read or read and never declared, a data.load of a file not handed over (or of a sealed one),
 *        a loop that clears an element by removing the element itself (it never ends and freezes the app), a calc whose check is a function instead of the sample array, a prediction without a sealed answer of the same kind, a pin whose quote is not a literal, a secret visible before the bet, and a fixed color: hex, color functions or CSS named colors in <style>, a style attribute, an SVG color
 *        attribute or a script's style sink (element.style, setProperty, cssText, setAttribute and d3's attr/style, Object.assign onto a style, a canvas fillStyle, markup in a string);
 *        in a kit argument only a hex or a function counts, since a word there is a theme name. The refusal names the line and the nearest theme variable by hue and lightness, so the
 *        page follows light and dark. The kit's in-page self-check covers the rest at runtime.
 *        Every refusal names the rule, the thing and the next step
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { Script } from 'node:vm'
import { StudioError } from './errors.ts'
import type { VisualAnswerKind, VisualQuestion } from './visual-types.ts'
import { CLASSIC, SCRIPT, VisualParseError, guardVisualHtml, pageScripts, parseScript, position, walk } from './visual-guard.ts'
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

const NAMED_COLORS = new Set(('aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral '
  + 'cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon '
  + 'darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro '
  + 'ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan '
  + 'lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen '
  + 'magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream '
  + 'mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum '
  + 'powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen '
  + 'steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen').split(' '))
const NAMED_TO_VARIABLE: Record<string, string> = { black: 'ink', white: 'paper', gray: 'ink-3', grey: 'ink-3', silver: 'line', red: 'red', crimson: 'red', green: 'green', lime: 'green',
  blue: 'blue', navy: 'blue', orange: 'accent', purple: 'violet', violet: 'violet', yellow: 'yellow', gold: 'yellow' }
const COLOR_ATTRS = new Set(['fill', 'stroke', 'stop-color', 'flood-color', 'lighting-color', 'color', 'bgcolor'])
const CANVAS_COLORS = new Set(['fillStyle', 'strokeStyle', 'shadowColor'])
const KIT_COLOR_KEYS = new Set(['color', 'fill', 'stroke', 'background'])
const HEX = /#[0-9a-f]{3,8}(?![\w-])/i
const COLOR_FUNCTION = /(?<![\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^)]*\)?/i

type ColorSink = 'css' | 'canvas' | 'kit'
interface ColorHit { found: string; at: number; sink: ColorSink }

function hardColor(value: string, named: boolean): string | null {
  const bare = value.replace(/url\([^)]*\)/gi, ' ').replace(/(['"])(?:(?!\1)[^\\]|\\.)*\1/g, ' ').replace(/--[\w-]+/g, ' ')
  const fixed = HEX.exec(bare)?.[0] ?? COLOR_FUNCTION.exec(bare)?.[0]
  if (fixed || !named) return fixed ?? null
  return bare.match(/(?<![\w-])[a-z]+(?![\w-])/gi)?.find(word => NAMED_COLORS.has(word.toLowerCase())) ?? null
}

function variableFor(found: string): string | null {
  const named = NAMED_TO_VARIABLE[found.toLowerCase()]
  if (named || NAMED_COLORS.has(found.toLowerCase())) return named ?? null
  let r = 0, g = 0, b = 0
  if (found.startsWith('#')) {
    const hex = found.length < 6 ? [...found.slice(1, 4)].map(c => c + c).join('') : found.slice(1, 7)
    ;[r, g, b] = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]
  } else {
    const nums = [...found.matchAll(/(-?[\d.]+)(%|deg)?/g)].slice(0, 3).map(match => ({ value: Number(match[1]), percent: match[2] === '%' }))
    if (nums.length < 3) return null
    if (/^hsl/i.test(found)) {
      const h = nums[0]!.value, sat = nums[1]!.value / 100, light = nums[2]!.value / 100
      const f = (n: number) => { const k = (n + h / 30) % 12; return 255 * (light - sat * Math.min(light, 1 - light) * Math.max(-1, Math.min(k - 3, 9 - k, 1))) }
      ;[r, g, b] = [f(0), f(8), f(4)]
    } else if (/^rgb/i.test(found)) [r, g, b] = nums.map(n => n.percent ? n.value * 2.55 : n.value) as [number, number, number]
    else return null
  }
  const max = Math.max(r, g, b) / 255, min = Math.min(r, g, b) / 255, light = (max + min) / 2
  const sat = max === min ? 0 : (max - min) / (1 - Math.abs(2 * light - 1))
  if (sat < 0.2) return light > 0.9 ? 'paper' : light > 0.75 ? 'line' : light > 0.5 ? 'ink-3' : light > 0.3 ? 'ink-2' : 'ink'
  const d = max - min, hue = (max === r / 255 ? ((g - b) / 255 / d + 6) % 6 : max === g / 255 ? (b - r) / 255 / d + 2 : (r - g) / 255 / d + 4) * 60
  const family = hue < 15 || hue >= 345 ? 'red' : hue < 40 ? 'accent' : hue < 70 ? 'yellow' : hue < 170 ? 'green' : hue < 250 ? 'blue' : 'violet'
  return light > 0.82 ? `${family}-soft` : family
}

function blank(text: string, pattern: RegExp): string {
  return text.replace(pattern, match => match.replace(/[^\n]/g, ' '))
}

function cssColors(text: string, at: number, hits: ColorHit[]) {
  const css = blank(text, /\/\*[\s\S]*?\*\//g)
  const blocks = css.includes('{') ? [...css.matchAll(/\{([^{}]*)\}/g)].map(match => ({ body: match[1]!, start: match.index! + 1 })) : [{ body: css, start: 0 }]
  for (const { body, start } of blocks) for (const match of body.matchAll(/([\w-]+)\s*:\s*([^;]+)/g)) {
    const found = hardColor(match[2]!, true)
    if (found) hits.push({ found, at: at + start + match.index!, sink: 'css' })
  }
}

function markupColors(text: string, at: number, hits: ColorHit[]) {
  for (const match of text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)) cssColors(match[1]!, at + match.index! + match[0].indexOf('>') + 1, hits)
  const markup = blank(blank(text, /<!--[\s\S]*?-->/g), /<(style|script)\b[^>]*>[\s\S]*?<\/\1\s*>/gi)
  for (const tag of markup.matchAll(/<[a-z][^>]*>/gi)) for (const attr of tag[0].matchAll(/\s([\w:-]+)\s*=\s*(["'])([\s\S]*?)\2/g)) {
    const name = attr[1]!.toLowerCase(), offset = at + tag.index! + attr.index!
    if (name === 'style') cssColors(attr[3]!, offset + attr[0].indexOf(attr[2]!) + 1, hits)
    else if (COLOR_ATTRS.has(name)) { const found = hardColor(attr[3]!, true); if (found) hits.push({ found, at: offset, sink: 'css' }) }
  }
}

function scriptColors(html: string, hits: ColorHit[]) {
  for (const script of pageScripts(html)) {
    const source = script.body, base = script.start
    const text = (node: any): { value: string; at: number } | null => {
      if (node?.type === 'Literal' && typeof node.value === 'string') return { value: source.slice(node.start + 1, node.end - 1), at: base + node.start + 1 }
      if (node?.type !== 'TemplateLiteral') return null
      let value = source.slice(node.start + 1, node.end - 1)
      for (const expression of node.expressions) {
        const from = expression.start - node.start - 3, to = expression.end - node.start
        value = value.slice(0, from) + ' '.repeat(to - from) + value.slice(to)
      }
      return { value, at: base + node.start + 1 }
    }
    const name = (node: any): string | null => node?.type === 'MemberExpression' ? (node.computed ? text(node.property)?.value ?? null : node.property?.name ?? null) : null
    const check = (node: any, sink: ColorSink, named = true) => {
      const string = text(node), found = string && hardColor(string.value, named)
      if (found) hits.push({ found, at: string.at, sink })
    }
    walk<null>(parseScript(html, script), null, node => {
      if (node.type === 'AssignmentExpression' && node.left.type === 'MemberExpression') {
        const prop = name(node.left)
        if (prop === 'cssText') { const string = text(node.right); if (string) cssColors(string.value, string.at, hits) }
        else if (name(node.left.object) === 'style') check(node.right, 'css')
        else if (prop && CANVAS_COLORS.has(prop)) check(node.right, 'canvas')
      } else if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression') {
        const method = name(node.callee), first = text(node.arguments[0])?.value
        if (method === 'setProperty' && name(node.callee.object) === 'style') check(node.arguments[1], 'css')
        else if ((method === 'setAttribute' || method === 'attr') && first === 'style') { const string = text(node.arguments[1]); if (string) cssColors(string.value, string.at, hits) }
        else if ((method === 'setAttribute' || method === 'attr') && first !== undefined && COLOR_ATTRS.has(first.toLowerCase())) check(node.arguments[1], 'css')
        else if (method === 'style' && first !== undefined && node.arguments.length > 1) check(node.arguments[1], 'css')
        else if (method === 'assign' && node.callee.object.name === 'Object' && name(node.arguments[0]) === 'style' && node.arguments[1]?.type === 'ObjectExpression')
          for (const property of node.arguments[1].properties) check(property.value, 'css')
      } else if (node.type === 'Property' && KIT_COLOR_KEYS.has(node.key?.name ?? node.key?.value)) check(node.value, 'kit', false)
      else if (node.type === 'Literal' || node.type === 'TemplateLiteral') {
        const string = text(node)
        if (string?.value.includes('<')) markupColors(string.value, string.at, hits)
      }
      return null
    })
  }
}

function checkColors(html: string) {
  const hits: ColorHit[] = []
  markupColors(html, 0, hits)
  scriptColors(html, hits)
  const hit = hits.sort((a, b) => a.at - b.at)[0]
  if (!hit) return
  const { line } = position(html, hit.at), variable = variableFor(hit.found)
  const use = hit.sink === 'canvas' ? (variable ? `stage.color('${variable}')` : "stage.color('名')")
    : hit.sink === 'kit' ? (variable ? `'${variable}'` : "主题名（如 'blue'）") : (variable ? `var(--lm-${variable})` : 'var(--lm-*)')
  refuse('color', `第 ${line} 行把颜色写死成「${hit.found}」；颜色只用主题变量，这里改成 ${use}。可用：paper panel sunk ink ink-2 ink-3 line accent blue green red violet yellow，各色另有 -soft；`
    + 'canvas 与 three.js 用 stage.color(名) 取当前主题的颜色，在 stage.on(\'theme\', 重画) 里重画；只有 transparent、currentColor、inherit 不算写死')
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
  checkColors(html)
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
