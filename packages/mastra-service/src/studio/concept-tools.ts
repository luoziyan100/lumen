/**
 * [INPUT]: the concept store and its batch shape and limits, material access (R15 open, the PDF page cache, plain text), reading's quote rule and limits, reading-question's userWords,
 *          the board's trusted writer (topic, conversation, run), a trusted channel reading the topic's messages
 * [OUTPUT]: createConceptTools: concept_view (read: this topic's concepts; a global search by name or alias; one node with every mention, edge and stair) and concept_write (edit: one atomic batch of
 *           concepts, mentions with an optional introduced flag, and edges; a new concept in the batch can be referred to by its name; alike means two different concepts about a near phenomenon or method); TopicMessages
 * [POS]: the AI's only way into the concept map (main agent only). It checks what the store cannot: every source. A paper quote must be on the cited page of exactly the text read_material returns
 *        (same refusals and codes as reading_write, R15 the same sentence); a user quote must be in the user's own words of some user message of this topic (userWords: the two program lines of a
 *        question and program messages are not the user's); an AI quote must be in an assistant message of this topic, the given one when messageId is set, else the newest that holds it. Message ids are
 *        bound here and never typed by the model. A block must exist in this topic's reading of that material, so a mention can land back on it. All checks run before the store's transaction;
 *        the store then checks names, tombstones, renames, cycles, sourced edges and the caps. What is a concept and what is a finding, what to register and how to connect is the model's call
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { createTool, type ToolExecutionContext } from '@mastra/core/tools'
import { z } from 'zod'
import type { BoardWriter } from './board-tools.ts'
import { CONCEPT_LIMITS, type ConceptBatch } from './concepts.ts'
import { notReferenced, StudioError } from './errors.ts'
import { normalizeQuote, quoteFound, READING_LIMITS } from './reading.ts'
import { userWords } from './reading-question.ts'
import type { Studio } from './studio.ts'
import type { createMaterialAccess } from './tools.ts'
import type { ConceptSource } from './types.ts'

type Access = ReturnType<typeof createMaterialAccess>
type Context = ToolExecutionContext | undefined

export type TopicMessages = (topicId: string) => Promise<{ id: string; threadId: string; role: 'user' | 'assistant'; text: string }[]>

const PDF = 'application/pdf'
const item = z.string().min(1).max(128)
const ref = z.string().trim().min(1).max(CONCEPT_LIMITS.name)
const source = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('paper'), itemId: item, page: z.number().int().min(1).optional(), quote: z.string().max(800) }).strict(),
  z.object({ kind: z.literal('user'), quote: z.string().max(800) }).strict(),
  z.object({ kind: z.literal('ai'), quote: z.string().max(800), messageId: z.string().max(128).optional() }).strict(),
])
type SourceInput = z.infer<typeof source>

const writeInput = z.object({
  concepts: z.array(z.object({ id: z.string().max(64).optional(), name: ref.optional(), aliases: z.array(ref).max(CONCEPT_LIMITS.aliases).optional(), external: z.boolean().optional(),
    definition: z.object({ text: z.string().trim().min(1).max(CONCEPT_LIMITS.definition * 2), source }).strict().optional() }).strict()).max(CONCEPT_LIMITS.batch * 2).optional(),
  mentions: z.array(z.object({ concept: ref, source, itemId: item.optional(), blockId: z.string().max(64).optional(), finding: z.string().trim().max(CONCEPT_LIMITS.finding * 2).optional(), introduced: z.boolean().optional() }).strict()).max(CONCEPT_LIMITS.batch * 2).optional(),
  edges: z.array(z.object({ from: ref, to: ref, kind: z.enum(['builds_on', 'alike']), status: z.enum(['sourced', 'conjecture']).optional(), by: z.enum(['ai', 'user']).optional(),
    sources: z.array(source).max(6).optional(),
    step: z.object({ who: z.string().trim().min(1).max(CONCEPT_LIMITS.who * 2), year: z.number().int().min(1000).max(2100).optional(), added: z.string().trim().min(1).max(CONCEPT_LIMITS.added * 2), ref: source, at: source }).strict().optional() }).strict()).max(CONCEPT_LIMITS.batch * 2).optional(),
}).strict()

export function createConceptTools(studio: Studio, access: Access, writer: BoardWriter, messages: TopicMessages) {
  async function verify(context: Context, topicId: string, where: string, input: SourceInput, cache: { messages?: Awaited<ReturnType<TopicMessages>> }): Promise<ConceptSource> {
    if (input.kind === 'paper') {
      const { item, bytes } = await access.open(context, input.itemId)
      const quote = normalizeQuote(input.quote)
      if (quote.length < READING_LIMITS.quoteMin)
        throw new StudioError(`${where}的引文只有 ${quote.length} 字，至少 ${READING_LIMITS.quoteMin} 字才核对得了；摘长一点`, 400, 'reading.quote_too_short', { paragraph: 1, min: READING_LIMITS.quoteMin })
      if (item.mediaType === PDF) {
        if (input.page === undefined) throw new StudioError(`${where}引的是 PDF，要写 page（引文所在的页码）`, 400, 'reading.page_required', { paragraph: 1 })
        const pages = await access.pages(item, bytes, context?.abortSignal)
        if (input.page > pages.length) throw new StudioError(`${where}写的是第 ${input.page} 页，这份 PDF 只有 ${pages.length} 页`, 400, 'reading.page_out_of_range', { paragraph: 1, page: input.page, pages: pages.length })
        if (!quoteFound(pages[input.page - 1]!, quote))
          throw new StudioError(`${where}的引文不在第 ${input.page} 页上。用 read_material({ itemId: "${item.id}", page: ${input.page} }) 读那一页，照原文一字不差地摘一句（空白可以不同）；摘在同一行里更稳，跨行的断词连字符对不上`, 400, 'reading.quote_not_on_page', { paragraph: 1, page: input.page })
        return { kind: 'paper', itemId: item.id, page: input.page, quote }
      }
      if (input.page !== undefined) throw new StudioError(`${where}写了 page，但「${item.title}」没有页码；省掉 page`, 400, 'reading.page_not_applicable', { paragraph: 1 })
      if (!quoteFound(await access.text(item, bytes, context?.abortSignal), quote))
        throw new StudioError(`${where}的引文在「${item.title}」里找不到。用 read_material 读到原句，照原文一字不差地摘`, 400, 'reading.quote_not_in_text', { paragraph: 1 })
      return { kind: 'paper', itemId: item.id, quote }
    }
    const quote = normalizeQuote(input.quote)
    if (!quote) throw new StudioError(`${where}的引文是空的`, 400, 'concept.invalid')
    if (!cache.messages) { await context?.agent?.flushMessages?.(); cache.messages = await messages(topicId) }
    if (input.kind === 'user') {
      const found = cache.messages.find(message => message.role === 'user' && quoteFound(userWords(message.text), quote))
      if (!found) throw new StudioError(`${where}：「${quote.slice(0, 40)}」不在这个主题任何一条用户消息里。只算用户自己写的字：解读提问开头的引文和位置行、程序写的消息都不算；照用户原话一字不差地摘，摘不到就不要标 user`, 400, 'concept.invalid')
      return { kind: 'user', threadId: found.threadId, messageId: found.id, quote }
    }
    const found = cache.messages.find(message => message.role === 'assistant' && (!input.messageId || message.id === input.messageId) && quoteFound(message.text, quote))
    if (!found) throw new StudioError(`${where}：「${quote.slice(0, 40)}」不在${input.messageId ? `消息 ${input.messageId} ` : '这个主题的任何一条 AI 回复'}里；ai 出处只指对话里已经说出的话，照原文摘`, 400, 'concept.invalid')
    return { kind: 'ai', threadId: found.threadId, messageId: found.id, quote }
  }

  function checkBlock(topicId: string, where: string, itemId: string | null, blockId: string) {
    if (!itemId) throw new StudioError(`${where}给了 blockId，也要给 itemId（那块所在解读的材料）`, 400, 'concept.invalid')
    const reading = studio.readings.view(topicId, itemId)
    if (!reading?.sections.some(section => section.paragraphs.some(block => block.id === blockId)))
      throw new StudioError(`${where}：这个主题里「${itemId}」的解读没有块 ${blockId}；用 reading_view({ itemId: "${itemId}" }) 看现有各块的 id，或省掉 blockId`, 400, 'concept.invalid')
  }

  return {
    concept_view: createTool({ id: 'concept_view',
      description: `看全局概念图。不带参数：本主题出现过的概念（id、名字、别名、在本主题出现几次）。带 query：按名字和别名在全局搜（登记前先这样查重，能复用就复用）。带 conceptId：这个节点的全部出现（含发现与出处）、连线和台阶。`,
      inputSchema: z.object({ query: z.string().trim().min(1).max(CONCEPT_LIMITS.name).optional(), conceptId: z.string().max(64).optional() }).strict(),
      execute: async ({ query, conceptId }, context) => {
        const { topicId } = await writer(context)
        const brief = (concept: { id: string; name: string; aliases: string[]; external: boolean; mentions: number }) =>
          ({ id: concept.id, name: concept.name, ...(concept.aliases.length ? { aliases: concept.aliases } : {}), ...(concept.external ? { external: true } : {}), mentions: concept.mentions })
        if (conceptId) {
          const detail = studio.concepts.detail(conceptId)
          return { concept: { ...brief(detail.concept), nameBy: detail.concept.nameBy, definition: detail.concept.definition },
            mentions: detail.mentions.map(mention => ({ topic: mention.topicId === topicId ? '本主题' : mention.topicTitle, ...(mention.itemTitle ? { item: mention.itemTitle } : {}), ...(mention.blockId ? { blockId: mention.blockId } : {}),
              source: mention.source, ...(mention.finding ? { finding: mention.finding } : {}), ...(mention.introduced ? { introduced: true } : {}) })),
            edges: detail.edges.map(edge => ({ id: edge.id, from: edge.from, to: edge.to, kind: edge.kind, status: edge.status, by: edge.by, sources: edge.sources.length, ...(edge.step ? { step: { who: edge.step.who, year: edge.step.year, added: edge.step.added } } : {}) })) }
        }
        if (query) return { query, matches: studio.concepts.search(query).map(brief) }
        return { here: studio.concepts.here(topicId).map(brief) }
      },
    }),
    concept_write: createTool({ id: 'concept_write',
      description: [
        `登记进全局概念图，一批最多 ${CONCEPT_LIMITS.batch} 条（concepts、mentions、edges 合计），整批成功或整批不写。`,
        'concepts：新概念 { name, aliases?, definition: { text（一句话）, source }, external?（参考文献里的外部论文为 true）}；改已有的 { id, name?, aliases?, definition? }（用户改过名的节点不能改名）。',
        'mentions：{ concept（id，或本批/已有概念的名字）, source, itemId?, blockId?（解读里那一块的 id）, finding?（这篇里关于它的一句发现，≤200 字）, introduced?（这篇论文提出了它为 true，只是用到就省掉）}。',
        'edges：{ from, to, kind: "builds_on"（from 建立在 to 之上）| "alike"（不同的概念，说的是相近的现象或做法；真是同一个东西就复用同一个节点、加别名；拿不准是哪种关系就不连）, status?: "sourced" | "conjecture", by?: "ai" | "user"（用户提的连线一律先是猜想）, sources?, step?: { who, year?, added, ref, at } }。',
        'source 三种：{ kind: "paper", itemId, page, quote }（那一页的原文）；{ kind: "user", quote }（用户在本主题对话里的原话）；{ kind: "ai", quote, messageId? }（你在对话里说过的话，算推断）。',
        '服务核对每条出处，查重名、用户删过的名字和 builds_on 成环，拒绝时说明是哪一条、怎么改。',
      ].join(''),
      inputSchema: writeInput,
      execute: async (input, context) => {
        const origin = await writer(context)
        const { topicId } = origin
        const cache: { messages?: Awaited<ReturnType<TopicMessages>> } = {}
        const batch: ConceptBatch = { concepts: [], mentions: [], edges: [] }
        for (const [index, concept] of (input.concepts ?? []).entries()) {
          const where = `concepts 第 ${index + 1} 条 definition `
          const { definition, ...rest } = concept
          batch.concepts.push({ ...rest, ...(definition ? { definition: { text: definition.text, source: await verify(context, topicId, where, definition.source, cache) } } : {}) })
        }
        for (const [index, mention] of (input.mentions ?? []).entries()) {
          const where = `mentions 第 ${index + 1} 条`
          const itemId = mention.source.kind === 'paper' ? mention.source.itemId : mention.itemId ?? null
          if (mention.itemId && mention.source.kind === 'paper' && mention.itemId !== mention.source.itemId) throw new StudioError(`${where}：itemId 与出处的 itemId 不同；论文出处的出现就挂在那份材料上`, 400, 'concept.invalid')
          if (itemId && !studio.topics.isReferenced(topicId, itemId)) throw notReferenced(itemId)
          if (mention.blockId) checkBlock(topicId, where, itemId, mention.blockId)
          batch.mentions.push({ concept: mention.concept, itemId, blockId: mention.blockId ?? null, source: await verify(context, topicId, where, mention.source, cache), finding: mention.finding || null, introduced: mention.introduced ?? null })
        }
        for (const [index, edge] of (input.edges ?? []).entries()) {
          const where = `edges 第 ${index + 1} 条`
          const sources = [] as ConceptSource[]
          for (const [n, item] of (edge.sources ?? []).entries()) sources.push(await verify(context, topicId, `${where}出处 ${n + 1} `, item, cache))
          const by = edge.by ?? 'ai'
          if (by === 'user' && !sources.some(item => item.kind === 'user')) throw new StudioError(`${where}：by: "user" 的连线要有一条 user 出处，指向用户提出它的那句原话`, 400, 'concept.invalid')
          const step = edge.step ? { who: edge.step.who, year: edge.step.year ?? null, added: edge.step.added,
            ref: await verify(context, topicId, `${where}台阶 ref `, edge.step.ref, cache), at: await verify(context, topicId, `${where}台阶 at `, edge.step.at, cache) } : null
          batch.edges.push({ from: edge.from, to: edge.to, kind: edge.kind, status: edge.status ?? (sources.length ? 'sourced' : 'conjecture'), by, sources, step })
        }
        const result = studio.concepts.write(topicId, batch, origin)
        return { ...result, note: '已登记进概念图；用户在中栏「概念图」里能看到' }
      },
    }),
  }
}
