/**
 * [INPUT]: the visual store and its limits and fill rule, visual-check's static check, visual-guide's handbook, material access (R15 open, the PDF page cache, plain text) and reading's quote rule,
 *          the board's trusted writer (topic, conversation, run), a resolver from the call to the topic workspace's base path (where run_code runs), a resolver from a request to its conversation,
 *          and whether the call's model looks at images (the session model's vision setting)
 * [OUTPUT]: createVisualTools → { tools, processor }: visual_guide (read: the handbook), visual_write (edit: one paper's visual, replacing the shown version and keeping the one before),
 *           visual_look (read: waits for the app's look at the shown version and returns the kit's self-check report; with vision the screenshot rides the next request, with vision off
 *           nothing is queued and the note says the report is all there is; a version the breaker marked hung says so, hung: true, and the note names the freeze);
 *           the processor puts that screenshot into the conversation's next provider request once, as one user file part; chainProcessors (two request processors as one, the glance first)
 * [POS]: the AI's only way to make a visual (main agent only). The service checks what would break a promise: the material is this topic's (R15), every data file was written by the run_code run
 *        it names (the file changed between the run's script and its log), every literal pin and every pinned answer quotes its page, every answer's `from` resolves, and the page passes
 *        the static check. The screenshot never enters persisted messages: like the board glance it lives in one overwritten row. What to draw, what to ask and how to move is the model's call
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { createHash } from 'node:crypto'
import { readFile, realpath, stat } from 'node:fs/promises'
import { join, relative } from 'node:path'
import type { InputProcessor, ProcessLLMRequestArgs } from '@mastra/core/processors'
import { createTool, type ToolExecutionContext } from '@mastra/core/tools'
import { z } from 'zod'
import type { BoardWriter } from './board-tools.ts'
import { StudioError } from './errors.ts'
import { normalizeQuote, quoteFound, READING_LIMITS } from './reading.ts'
import type { Studio } from './studio.ts'
import type { createMaterialAccess } from './tools.ts'
import { checkVisualHtml } from './visual-check.ts'
import { VISUAL_GUIDE } from './visual-guide.ts'
import type { VisualFile, VisualProvenance, VisualReveal } from './visual-types.ts'
import { fill, VISUAL_LIMITS, type SealedAnswer } from './visuals.ts'

type Access = ReturnType<typeof createMaterialAccess>
type Context = ToolExecutionContext | undefined
type Prompt = ProcessLLMRequestArgs['prompt']
type UserContent = Extract<Prompt[number], { role: 'user' }>['content']
export type WorkdirResolver = (context: Context) => string
export type RequestOwner = (context: { requestContext?: ToolExecutionContext['requestContext'] } | undefined) => string | null
export type VisionCheck = (context: Context) => boolean

const PDF = 'application/pdf'
const LOOK_MS = 20_000, POLL_MS = 300
const RUN = /^runs\/[0-9a-f-]{36}$/
const PATH = /^(?!\/)(?!.*(?:^|\/)\.\.?(?:\/|$))[\w.\-/]{1,200}$/

const fileRef = z.object({ path: z.string().max(200), run: z.string().max(64) }).strict()
const fromRef = z.object({ from: z.string().min(1).max(240) }).strict()
const answerInput = z.object({
  kind: z.enum(['choice', 'value', 'curve']),
  answer: z.unknown(),
  tolerance: z.number().min(0).optional(),
  reveal: z.object({ text: z.string().max(600).optional(), data: z.unknown().optional() }).strict().optional(),
  secrets: z.array(z.string().trim().min(1).max(120)).max(12).optional(),
  source: z.object({ page: z.number().int().min(1).optional(), quote: z.string().max(800) }).strict().optional(),
}).strict()

const writeInput = z.object({
  itemId: z.string().min(1).max(128),
  title: z.string().trim().min(1).max(VISUAL_LIMITS.title),
  html: z.string().min(1).max(VISUAL_LIMITS.html),
  files: z.array(fileRef).max(VISUAL_LIMITS.fileCount).optional(),
  sealedFiles: z.array(fileRef).max(VISUAL_LIMITS.fileCount).optional(),
  answers: z.record(z.string().regex(/^[A-Za-z][\w-]{0,39}$/), answerInput).optional(),
}).strict()

function refuse(rule: string, message: string): never {
  throw new StudioError(message, 400, 'visual.invalid', { rule })
}

async function provenance(root: string, ref: z.infer<typeof fileRef>, where: string): Promise<VisualFile> {
  if (!PATH.test(ref.path)) refuse('file', `${where}的 path「${ref.path}」不合格式；写工作区里的相对路径，如 out/decay.json，不带 .. 和开头的 /`)
  if (!RUN.test(ref.run)) refuse('file', `${where}的 run「${ref.run}」不合格式；写 run_code 返回的 runPath，如 runs/1b2c…`)
  const base = await realpath(root)
  const inside = async (rel: string) => {
    const full = await realpath(join(base, rel)).catch(() => null)
    return full && !relative(base, full).startsWith('..') ? full : null
  }
  const file = await inside(ref.path), runDir = await inside(ref.run)
  if (!file) refuse('file', `${where}：工作区里没有「${ref.path}」；先用 run_code 算出它（产物用相对路径写进当前任务），再把 runPath 和这个路径交来`)
  if (!runDir) refuse('file', `${where}：没有 run_code 的运行目录「${ref.run}」；run 写 run_code 返回的 runPath`)
  const language = await stat(join(runDir, 'code.py')).then(() => 'python' as const, () => stat(join(runDir, 'code.mjs')).then(() => 'node' as const, () => null))
  const log = await stat(join(runDir, 'stdout.log')).catch(() => null)
  if (!language || !log) refuse('file', `${where}：「${ref.run}」不是一次跑完的 run_code（缺脚本或日志）；重跑一次再交`)
  const script = join(runDir, language === 'python' ? 'code.py' : 'code.mjs')
  const [scriptStat, fileStat] = await Promise.all([stat(script), stat(file)])
  if (fileStat.size > VISUAL_LIMITS.file) refuse('file', `${where}：「${ref.path}」有 ${fileStat.size} 字节，单个文件最多 ${VISUAL_LIMITS.file}；只导出页面要画的那些数`)
  if (fileStat.mtimeMs < scriptStat.mtimeMs - 1 || fileStat.mtimeMs > log.mtimeMs + 1)
    refuse('file', `${where}：「${ref.path}」不是 ${ref.run} 这次运行写的（它的修改时间不在这次运行里）；交写出它的那次 runPath，或重跑一次`)
  const bytes = await readFile(file), content = bytes.toString('utf8')
  if (content.includes('�')) refuse('file', `${where}：「${ref.path}」不是 UTF-8 文本；导出成 JSON 或 CSV`)
  const code = await readFile(script)
  const prov: VisualProvenance = { run: ref.run, script: relative(base, script), language, scriptSha256: createHash('sha256').update(code).digest('hex'),
    ranAt: scriptStat.mtime.toISOString(), finishedAt: log.mtime.toISOString(), sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length }
  return { content, prov }
}

function resolveFrom(ref: string, files: Map<string, VisualFile>, where: string): unknown {
  const [path = '', key = ''] = ref.split('#')
  const file = files.get(path)
  if (!file) refuse('answer', `${where}的 from「${ref}」指的文件不在 files 或 sealedFiles 里；先把 run_code 写出的这个文件交进 sealedFiles`)
  let value: unknown
  try { value = JSON.parse(file.content) } catch { refuse('answer', `${where}的 from「${ref}」指的文件不是 JSON；from 只能指 JSON 文件`) }
  for (const part of key.split('.').filter(Boolean)) value = (value as Record<string, unknown> | null)?.[part]
  if (value === undefined) refuse('answer', `${where}的 from「${ref}」在文件里取不到值；# 后面写键路径，如 sealed/half.json#half_step`)
  return value
}

function shapeOk(kind: SealedAnswer['kind'], answer: unknown) {
  if (kind === 'choice') return typeof answer === 'string'
  if (kind === 'value') return typeof answer === 'number' && Number.isFinite(answer)
  const curve = answer as { x?: unknown; y?: unknown }
  return !!curve && Array.isArray(curve.x) && Array.isArray(curve.y) && curve.x.length === curve.y.length && curve.x.length > 1 && [...curve.x, ...curve.y].every(Number.isFinite)
}

export function createVisualTools(studio: Studio, access: Access, writer: BoardWriter, workdir: WorkdirResolver, owner: RequestOwner, sees: VisionCheck) {
  const pending = new Map<string, { topicId: string; itemId: string; version: number }>()

  async function checkPins(context: Context, opened: Awaited<ReturnType<Access['open']>>, pins: { page?: number; quote: string; where: string }[]) {
    const { item, bytes } = opened
    let pages: string[] | undefined, text: string | undefined
    for (const pin of pins) {
      const quote = normalizeQuote(pin.quote)
      if (quote.length < READING_LIMITS.quoteMin) refuse('pin', `${pin.where}的引文只有 ${quote.length} 字，至少 ${READING_LIMITS.quoteMin} 字才核对得了；摘长一点，或改标示意（illustrative）`)
      if (item.mediaType === PDF) {
        if (pin.page === undefined) refuse('pin', `${pin.where}引的是 PDF，要写 page（引文所在的页码）`)
        pages ??= await access.pages(item, bytes, context?.abortSignal)
        if (pin.page > pages.length) refuse('pin', `${pin.where}写的是第 ${pin.page} 页，这份 PDF 只有 ${pages.length} 页`)
        if (!quoteFound(pages[pin.page - 1]!, quote))
          refuse('pin', `${pin.where}的引文「${quote.slice(0, 40)}」不在第 ${pin.page} 页上。用 read_material({ itemId: "${item.id}", page: ${pin.page} }) 读那一页，照原文一字不差地摘（空白可以不同，不跨行）；找不到原句就改标推断或示意`)
      } else {
        text ??= await access.text(item, bytes, context?.abortSignal)
        if (!quoteFound(text, quote)) refuse('pin', `${pin.where}的引文「${quote.slice(0, 40)}」在「${item.title}」里找不到；用 read_material 读到原句，照原文摘`)
      }
    }
  }

  const tools = {
    visual_guide: createTool({ id: 'visual_guide', description: '做可视化之前先调：返回中栏「可视化」的写法手册——信念、工作循环、kit 组件、封存答案的格式和一个完整范例。',
      inputSchema: z.object({}),
      execute: async () => ({ guide: VISUAL_GUIDE }),
    }),
    visual_write: createTool({ id: 'visual_write',
      description: [
        '为本主题引用的一份材料写可视化（每份材料一件，新的一版替换旧的，上一版留着供用户回退）。写之前先调 visual_guide。',
        'html：整页，用 kit 的壳子与组件；files：页面要读的数据 [{ path, run }]，path 是 run_code 在工作区写出的相对路径，run 是那次 run_code 返回的 runPath；',
        'sealedFiles：只给判题用的文件，形状同 files，页面读不到；answers：{ 题目id: { kind, answer（值，或 { from: "路径#键" }）, tolerance?, reveal?: { text（{answer} 与 {键} 从数据里填）, data? }, secrets?（揭晓前不能出现在页面上的字）, source?: { page, quote } } }。',
        '服务核对：数据文件确实是那次运行写的、出处钉与答案出处的引文在所引那一页、每道 predict 都有同种封存答案、页面不联网不自建灯和材质、声明的参数都被读到。拒绝时说明是哪一条、怎么改。写完用 visual_look 看。',
      ].join(''),
      inputSchema: writeInput,
      execute: async (input, context) => {
        const opened = await access.open(context, input.itemId)
        const root = workdir(context)
        const files = new Map<string, VisualFile>(), visible: Record<string, VisualFile> = {}, sealedPaths: string[] = []
        let total = 0
        for (const [list, sealed] of [[input.files ?? [], false], [input.sealedFiles ?? [], true]] as const) for (const [index, ref] of list.entries()) {
          const where = `${sealed ? 'sealedFiles' : 'files'} 第 ${index + 1} 个`
          if (files.has(ref.path)) refuse('file', `${where}「${ref.path}」重复了；每个路径只交一次`)
          const file = await provenance(root, ref, where)
          total += file.prov.bytes
          if (total > VISUAL_LIMITS.files) refuse('file', `交来的数据文件合计超过 ${VISUAL_LIMITS.files} 字节；只导出页面要画的那些数`)
          files.set(ref.path, file)
          if (sealed) sealedPaths.push(ref.path)
          else visible[ref.path] = file
        }
        const sealed: Record<string, SealedAnswer> = {}
        const pins: { page?: number; quote: string; where: string }[] = []
        for (const [id, spec] of Object.entries(input.answers ?? {})) {
          const where = `answers.${id} `
          const answerFrom = fromRef.safeParse(spec.answer)
          const answer = answerFrom.success ? resolveFrom(answerFrom.data.from, files, where) : spec.answer
          if (!shapeOk(spec.kind, answer)) refuse('answer', `${where}的答案和 kind「${spec.kind}」不合：choice 是选项的 value 字符串，value 是数字，curve 是 { x: [...], y: [...] }（等长，至少两点）`)
          if (spec.kind !== 'choice' && spec.tolerance === undefined) refuse('answer', `${where}是 ${spec.kind}，要写 tolerance（判对的容差${spec.kind === 'curve' ? '，按答案量程的比例' : ''}）`)
          const dataFrom = fromRef.safeParse(spec.reveal?.data)
          const data = dataFrom.success ? resolveFrom(dataFrom.data.from, files, `${where}reveal.data `) : spec.reveal?.data ?? null
          const text = fill(spec.reveal?.text ?? '', answer, data)
          if (/\{[\w.]+\}/.test(text)) refuse('answer', `${where}的 reveal.text 里有填不上的占位「${/\{[\w.]+\}/.exec(text)![0]}」；{answer} 取答案，{键} 取 reveal.data 里的值`)
          const source: VisualReveal['source'] = spec.source ? { kind: 'pin', page: spec.source.page ?? 0, quote: normalizeQuote(spec.source.quote) }
            : answerFrom.success ? { kind: 'data', file: answerFrom.data.from.split('#')[0]! } : { kind: 'illus' }
          if (spec.source) pins.push({ page: spec.source.page, quote: spec.source.quote, where: `${where}source ` })
          sealed[id] = { kind: spec.kind, answer, ...(spec.tolerance !== undefined ? { tolerance: spec.tolerance } : {}), reveal: { text, data }, source, secrets: spec.secrets ?? [] }
        }
        const contents = Object.fromEntries(Object.entries(visible).map(([path, file]) => [path, file.content]))
        const checked = checkVisualHtml(input.html, { visible: contents, sealedPaths, answers: sealed })
        await checkPins(context, opened, [...checked.pins.map((pin, index) => ({ ...pin, where: `页面第 ${index + 1} 处出处钉` })), ...pins])
        const origin = await writer(context)
        const result = studio.visuals.write(origin.topicId, input.itemId, { title: input.title, html: input.html, files: visible, questions: checked.questions, sealed }, origin)
        return { version: result.version, replaced: result.replaced, questions: checked.questions.map(question => question.id), files: Object.keys(visible),
          note: '已写入；用户在中栏「可视化」里看到它。接着调 visual_look，看截图和自检报告，看懂了再交' }
      },
    }),
    visual_look: createTool({ id: 'visual_look',
      description: '写完一版后调：等桌面把这件可视化渲染在屏上（最多约 20 秒），返回页面自检报告（控制台错误、来路、读法、重叠、同量、补间、同屏、依据底线、每处操弄改的是数据还是视图）；你能看图时，截图在下一步可见。拿不到就说明用户没开着「可视化」视图。',
      inputSchema: z.object({ itemId: z.string().min(1).max(128) }).strict(),
      execute: async ({ itemId }, context) => {
        const { topicId, threadId } = await writer(context)
        const visual = studio.visuals.view(topicId, itemId)
        if (!visual) throw new StudioError('这份材料在这个主题里还没有可视化；先用 visual_write 写一版', 404, 'visual.not_found', { itemId })
        const signal = context?.abortSignal
        for (const end = Date.now() + LOOK_MS; ;) {
          const look = studio.visuals.look(topicId, itemId)
          if (look && look.version === visual.version) {
            const shown = !!look.png && sees(context)
            if (shown && threadId) pending.set(threadId, { topicId, itemId, version: look.version })
            const hung = studio.visuals.hung(topicId, itemId)
            return { seen: true, version: look.version, size: `${look.width}×${look.height}`, report: look.report, ...(hung ? { hung } : {}),
              note: hung ? '这一版上次打开时没交回就被中断（应用被冻住或被强制退出），桌面不再自动运行它；查死循环或长时间的同步计算，改好写新的一版'
                : shown ? '截图在下一步可见：先看图，再对照报告决定改什么'
                : look.png ? '这次只有自检报告，没有截图（当前模型不看图）；按自检报告决定改什么' : '这次只有自检报告，没有截图（不在桌面壳里）' }
          }
          if (Date.now() >= end || signal?.aborted) return { seen: false, version: visual.version, note: '拿不到画面：用户没开着「可视化」视图，或页面没调 stage.rendered()。在对话里请用户打开它，别凭想象交付' }
          await new Promise(resolve => setTimeout(resolve, POLL_MS))
        }
      },
    }),
  }
  const processor = {
      id: 'lumen-visual-look',
      processLLMRequest(context: ProcessLLMRequestArgs) {
        const resourceId = owner(context)
        const wanted = resourceId ? pending.get(resourceId) : undefined
        if (!resourceId || !wanted) return undefined
        pending.delete(resourceId)
        const look = studio.visuals.look(wanted.topicId, wanted.itemId), visual = studio.visuals.view(wanted.topicId, wanted.itemId)
        if (!look?.png || !visual || look.version !== wanted.version) return undefined
        const parts: UserContent = [
          { type: 'text', text: `可视化「${visual.title}」第 ${look.version} 版此刻在屏上的样子（${look.width}×${look.height}）：` },
          { type: 'file', data: look.png, mediaType: 'image/png' },
        ]
        const prompt = [...context.prompt]
        const last = prompt.at(-1)
        if (last?.role === 'user') prompt[prompt.length - 1] = { ...last, content: [...last.content, ...parts] }
        else prompt.push({ role: 'user', content: parts })
        return { prompt }
      },
    } satisfies InputProcessor
  return { tools, processor }
}

export function chainProcessors(id: string, first: InputProcessor, second: InputProcessor): InputProcessor {
  return {
    id,
    async processLLMRequest(context: ProcessLLMRequestArgs) {
      const a = await first.processLLMRequest?.(context)
      const b = await second.processLLMRequest?.(a && 'prompt' in a && a.prompt ? { ...context, prompt: a.prompt } : context)
      return b ?? a
    },
  }
}
