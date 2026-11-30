/**
 * [INPUT]: studio/db's connection and transaction, studio/errors' StudioError, studio/types' concept shapes
 * [OUTPUT]: ConceptStore: write (one atomic batch of new or updated concepts, mentions and edges from the AI), here (this topic's concepts), search (global by name or alias), detail (one node whole),
 *           graph (every node with a mention and the edges between them, optionally narrowed to a topic or a material, with depth computed from reading_opens, reading_asks and the sources at read time), rename, remove and merge (the user's three actions), names (for topicState);
 *           normalizeName, CONCEPT_LIMITS, ConceptBatch
 * [POS]: the only store of the global concept map. Sources arrive already checked and bound by concept-tools (quotes, R15, the user's and the AI's messages); this store checks the rest of the promises
 *        in the same transaction as the write: a name or alias is globally unique after NFKC, lower case and no whitespace; a name the user deleted (concept_tombstones) never returns under any spelling the map knows;
 *        only the AI's names change by the AI; builds_on never closes a cycle; a sourced edge has a source; at most 30 entries a batch and 200 characters a finding.
 *        Every refusal names the entry and the next step and leaves the tables as they were. A concept a batch refers to is its id, or any name or alias in the batch or the map.
 *        The user's rename keeps the old name as an alias, so the AI reusing it lands on the same node; the user's delete removes mentions and edges with the node and writes every name as a tombstone.
 *        The user's merge folds one node into another in one transaction: its name and aliases become the target's aliases (concept_names follow, no tombstone, so the AI using the old name lands on the target),
 *        mentions and edges move to the target, an edge that now joins a node to itself is dropped, duplicates of one pair and kind (alike counts both directions) keep the oldest with the sources united,
 *        the target's name becomes the user's; a merge that would close a builds_on cycle is refused with the cycle named and nothing changed. A mention's introduced is stored as the model said it (true, false, or null)
 *        A concept with no mention left stays stored but is not drawn
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { randomBytes } from 'node:crypto'
import type { DatabaseSync, SQLOutputValue } from 'node:sqlite'
import { transaction } from './db.ts'
import { StudioError } from './errors.ts'
import type { Concept, ConceptDepth, ConceptDetail, ConceptEdge, ConceptEdgeKind, ConceptEdgeStatus, ConceptGraph, ConceptMention, ConceptNode, ConceptSource, ConceptStep } from './types.ts'

export const CONCEPT_LIMITS = { batch: 30, finding: 200, name: 80, aliases: 12, definition: 200, who: 120, added: 200, view: 40 } as const

export function normalizeName(name: string) {
  return name.normalize('NFKC').toLowerCase().replace(/\s+/g, '')
}

export interface ConceptBatch {
  concepts: { id?: string; name?: string; aliases?: string[]; external?: boolean; definition?: { text: string; source: ConceptSource } }[]
  mentions: { concept: string; itemId: string | null; blockId: string | null; source: ConceptSource; finding: string | null; introduced: boolean | null }[]
  edges: { from: string; to: string; kind: ConceptEdgeKind; status: ConceptEdgeStatus; by: 'ai' | 'user'; sources: ConceptSource[]; step: ConceptStep | null }[]
}

export interface ConceptWriteResult {
  concepts: { id: string; name: string; created: boolean }[]
  mentions: string[]
  edges: { id: string; existed: boolean }[]
}

const shortId = (prefix: string) => prefix + randomBytes(5).toString('hex')
const invalid = (message: string) => new StudioError(message, 400, 'concept.invalid')
const notFound = (id: string) => new StudioError(`没有 id 为 ${id} 的概念；用 concept_view({ query }) 按名字找`, 404, 'concept.not_found', { id })

function concept(row: Record<string, SQLOutputValue>): Concept {
  return { id: String(row.id), name: String(row.name), aliases: JSON.parse(String(row.aliases)) as string[], external: Number(row.external) === 1,
    definition: { text: String(row.definition), source: JSON.parse(String(row.definition_source)) as ConceptSource },
    nameBy: row.name_by === 'user' ? 'user' : 'ai', createdAt: String(row.created_at), updatedAt: String(row.updated_at) }
}

function mention(row: Record<string, SQLOutputValue>): ConceptMention {
  return { id: String(row.id), conceptId: String(row.concept_id), topicId: String(row.topic_id), itemId: row.item_id === null ? null : String(row.item_id),
    blockId: row.block_id === null ? null : String(row.block_id), source: JSON.parse(String(row.source)) as ConceptSource,
    finding: row.finding === null ? null : String(row.finding), introduced: row.introduced === null || row.introduced === undefined ? null : Number(row.introduced) === 1, createdAt: String(row.created_at) }
}

function edge(row: Record<string, SQLOutputValue>): ConceptEdge {
  return { id: String(row.id), from: String(row.from_id), to: String(row.to_id), kind: row.kind as ConceptEdgeKind, status: row.status as ConceptEdgeStatus,
    by: row.by === 'user' ? 'user' : 'ai', sources: JSON.parse(String(row.sources)) as ConceptSource[], step: row.step === null ? null : JSON.parse(String(row.step)) as ConceptStep,
    createdAt: String(row.created_at) }
}

export class ConceptStore {
  private readonly db: DatabaseSync

  constructor(db: DatabaseSync) { this.db = db }

  private owner(norm: string) {
    return this.db.prepare('SELECT concept_id FROM concept_names WHERE norm = ?').get(norm)?.concept_id as string | undefined
  }

  private tombstone(norm: string) {
    return this.db.prepare('SELECT name FROM concept_tombstones WHERE norm = ?').get(norm)?.name as string | undefined
  }

  private row(id: string) {
    const row = this.db.prepare('SELECT * FROM concepts WHERE id = ?').get(id)
    return row ? concept(row) : null
  }

  private claim(where: string, name: string, conceptId: string, taken: Map<string, string>) {
    const norm = normalizeName(name)
    if (!norm) throw invalid(`${where}：名字或别名是空的；每个名字至少一个字`)
    if (name.length > CONCEPT_LIMITS.name) throw invalid(`${where}：「${name.slice(0, 20)}…」有 ${name.length} 字，名字最多 ${CONCEPT_LIMITS.name} 字`)
    const dead = this.tombstone(norm)
    if (dead !== undefined) throw invalid(`${where}：「${name}」是用户删过的名字（「${dead}」），不能用它或它的写法加回来；用户删它就是不要这个节点，不要换个名字再登记同一个东西`)
    const owner = this.owner(norm) ?? taken.get(norm)
    if (owner !== undefined && owner !== conceptId) {
      const existing = this.row(owner)
      throw invalid(`${where}：「${name}」已经是节点 ${owner}${existing ? `「${existing.name}」` : '（本批）'}的名字或别名。是同一个东西就复用它：mentions 里写 concept: "${owner}"，要补别名就在 concepts 里给 { id: "${owner}", aliases }；不是同一个东西就换一个更准的名字`)
    }
    taken.set(norm, conceptId)
    return norm
  }

  write(topicId: string, batch: ConceptBatch, origin: { threadId: string | null; runId: string | null }): ConceptWriteResult {
    const total = batch.concepts.length + batch.mentions.length + batch.edges.length
    if (total === 0) throw invalid('这一批是空的；至少给一条 concepts、mentions 或 edges')
    if (total > CONCEPT_LIMITS.batch) throw invalid(`这一批有 ${total} 条，每批最多 ${CONCEPT_LIMITS.batch} 条（concepts、mentions、edges 合计）；拆成几批，先登记概念，再挂出现和连线`)
    const now = new Date().toISOString()
    return transaction(this.db, () => {
      const taken = new Map<string, string>(), refs = new Map<string, string>(), result: ConceptWriteResult = { concepts: [], mentions: [], edges: [] }
      for (const [index, input] of batch.concepts.entries()) {
        const where = `concepts 第 ${index + 1} 条`
        if (input.aliases && input.aliases.length > CONCEPT_LIMITS.aliases) throw invalid(`${where}：别名最多 ${CONCEPT_LIMITS.aliases} 个`)
        if (input.definition && input.definition.text.length > CONCEPT_LIMITS.definition) throw invalid(`${where}：定义有 ${input.definition.text.length} 字，最多 ${CONCEPT_LIMITS.definition} 字，写一句话`)
        if (input.id) {
          const existing = this.row(input.id)
          if (!existing) throw invalid(`${where}：没有 id 为 ${input.id} 的概念；新概念不要带 id，已有的用 concept_view({ query }) 找 id`)
          if (input.external !== undefined && input.external !== existing.external) throw invalid(`${where}：${input.id} 的 external 不能改；外部论文和概念是两种节点`)
          let name = existing.name
          if (input.name !== undefined && normalizeName(input.name) !== normalizeName(existing.name)) {
            if (existing.nameBy === 'user') throw invalid(`${where}：${input.id}「${existing.name}」的名字是用户改的，AI 不能再改；要补另一种叫法就放进 aliases`)
            this.claim(where, input.name, existing.id, taken)
            name = input.name.trim()
          }
          const added = (input.aliases ?? []).map(alias => alias.trim()).filter(alias => !existing.aliases.some(old => normalizeName(old) === normalizeName(alias)) && normalizeName(alias) !== normalizeName(name))
          for (const alias of added) this.claim(where, alias, existing.id, taken)
          const aliases = name !== existing.name ? [...existing.aliases, existing.name, ...added] : [...existing.aliases, ...added]
          const definition = input.definition ?? existing.definition
          this.db.prepare('UPDATE concepts SET name = ?, aliases = ?, definition = ?, definition_source = ?, updated_at = ? WHERE id = ?')
            .run(name, JSON.stringify(aliases), definition.text, JSON.stringify(definition.source), now, existing.id)
          for (const value of [name, ...aliases]) this.db.prepare('INSERT OR IGNORE INTO concept_names (norm, concept_id) VALUES (?, ?)').run(normalizeName(value), existing.id)
          for (const value of [name, ...aliases]) refs.set(normalizeName(value), existing.id)
          result.concepts.push({ id: existing.id, name, created: false })
          continue
        }
        if (!input.name) throw invalid(`${where}：新概念要有 name`)
        if (!input.definition) throw invalid(`${where}：新概念「${input.name}」要有 definition：{ text（一句话）, source（出处）}`)
        const id = shortId('c'), name = input.name.trim()
        const aliases = [...new Set((input.aliases ?? []).map(alias => alias.trim()).filter(alias => normalizeName(alias) !== normalizeName(name)))]
        const norms = [name, ...aliases].map(value => this.claim(where, value, id, taken))
        this.db.prepare(`INSERT INTO concepts (id, name, aliases, external, definition, definition_source, name_by, thread_id, run_id, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, 'ai', ?, ?, ?, ?)`).run(id, name, JSON.stringify(aliases), input.external ? 1 : 0, input.definition.text, JSON.stringify(input.definition.source), origin.threadId, origin.runId, now, now)
        for (const norm of new Set(norms)) { this.db.prepare('INSERT INTO concept_names (norm, concept_id) VALUES (?, ?)').run(norm, id); refs.set(norm, id) }
        result.concepts.push({ id, name, created: true })
      }
      const resolve = (where: string, ref: string) => {
        if (this.row(ref)) return ref
        const id = refs.get(normalizeName(ref)) ?? this.owner(normalizeName(ref))
        if (id) return id
        throw invalid(`${where}：「${ref}」不是已有概念的 id、名字或别名，也不在本批 concepts 里；先在 concepts 里登记它，或用 concept_view({ query }) 找到它的 id`)
      }
      for (const [index, input] of batch.mentions.entries()) {
        const where = `mentions 第 ${index + 1} 条`
        const conceptId = resolve(where, input.concept)
        if (input.finding !== null && input.finding.length > CONCEPT_LIMITS.finding) throw invalid(`${where}：发现有 ${input.finding.length} 字，最多 ${CONCEPT_LIMITS.finding} 字`)
        const id = shortId('m')
        this.db.prepare(`INSERT INTO concept_mentions (id, concept_id, topic_id, item_id, block_id, source, finding, introduced, thread_id, run_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(id, conceptId, topicId, input.itemId, input.blockId, JSON.stringify(input.source), input.finding, input.introduced === null ? null : Number(input.introduced), origin.threadId, origin.runId, now)
        result.mentions.push(id)
      }
      for (const [index, input] of batch.edges.entries()) {
        const where = `edges 第 ${index + 1} 条`
        const from = resolve(where, input.from), to = resolve(where, input.to)
        if (from === to) throw invalid(`${where}：起点和终点是同一个节点 ${from}`)
        const status = input.by === 'user' ? 'conjecture' : input.status
        if (status === 'sourced' && input.sources.length === 0) throw invalid(`${where}：sourced 的连线至少要一条出处；没有出处就写 status: "conjecture"`)
        if (input.step && input.kind !== 'builds_on') throw invalid(`${where}：只有 builds_on 能带台阶`)
        if (input.step && (input.step.who.length > CONCEPT_LIMITS.who || input.step.added.length > CONCEPT_LIMITS.added)) throw invalid(`${where}：台阶的 who 最多 ${CONCEPT_LIMITS.who} 字，added 最多 ${CONCEPT_LIMITS.added} 字`)
        const existing = this.db.prepare('SELECT id FROM concept_edges WHERE from_id = ? AND to_id = ? AND kind = ?').get(from, to, input.kind)?.id as string | undefined
        if (existing) { result.edges.push({ id: existing, existed: true }); continue }
        const id = shortId('e')
        this.db.prepare(`INSERT INTO concept_edges (id, from_id, to_id, kind, status, by, sources, step, thread_id, run_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(id, from, to, input.kind, status, input.by, JSON.stringify(input.sources), input.step ? JSON.stringify(input.step) : null, origin.threadId, origin.runId, now)
        if (input.kind === 'builds_on') {
          const cycle = this.cycleFrom(to, from)
          if (cycle) throw invalid(`${where}：${from} builds_on ${to} 会成环（${[from, ...cycle].join(' → ')}）。builds_on 指向更早、更基础的那个；方向反了就对调；两者是不同的概念、说的是相近的现象或做法才用 alike，是同一个就复用同一个节点`)
        }
        result.edges.push({ id, existed: false })
      }
      return result
    })
  }

  private cycleFrom(start: string, target: string, next: (node: string) => string[] = node => this.db.prepare(`SELECT to_id FROM concept_edges WHERE from_id = ? AND kind = 'builds_on'`).all(node).map(row => String(row.to_id))): string[] | null {
    const seen = new Set<string>(), stack: [string, string[]][] = [[start, [start]]]
    while (stack.length) {
      const [node, path] = stack.pop()!
      if (node === target) return path
      if (seen.has(node)) continue
      seen.add(node)
      for (const to of next(node)) stack.push([to, [...path, to]])
    }
    return null
  }

  here(topicId: string) {
    return this.db.prepare(`SELECT c.*, COUNT(m.id) AS here FROM concepts c JOIN concept_mentions m ON m.concept_id = c.id WHERE m.topic_id = ? GROUP BY c.id ORDER BY MAX(m.created_at) DESC`).all(topicId)
      .map(row => ({ ...concept(row), mentions: Number(row.here) }))
  }

  names(topicId: string): string[] {
    return this.here(topicId).map(item => item.name)
  }

  search(query: string) {
    const norm = normalizeName(query)
    if (!norm) return []
    const ids = this.db.prepare(`SELECT DISTINCT concept_id FROM concept_names WHERE instr(norm, ?) > 0 LIMIT ?`).all(norm, CONCEPT_LIMITS.view).map(row => String(row.concept_id))
    return ids.map(id => this.row(id)!).map(item => ({ ...item, mentions: Number(this.db.prepare('SELECT COUNT(*) AS n FROM concept_mentions WHERE concept_id = ?').get(item.id)!.n) }))
  }

  private opened(): Set<string> {
    return new Set(this.db.prepare('SELECT DISTINCT r.topic_id, r.item_id FROM reading_opens o JOIN readings r ON r.id = o.reading_id').all().map(row => `${row.topic_id}:${row.item_id}`))
  }

  private asked(): Set<string> {
    return new Set(this.db.prepare('SELECT DISTINCT r.topic_id, r.item_id, a.block_id FROM reading_asks a JOIN readings r ON r.id = a.reading_id WHERE a.block_id IS NOT NULL').all().map(row => `${row.topic_id}:${row.item_id}:${row.block_id}`))
  }

  private depth(id: string, mentions: ConceptMention[], edges: ConceptEdge[], asked: Set<string>, opened: Set<string>): ConceptDepth {
    return {
      read: mentions.some(item => item.itemId !== null && item.source.kind === 'paper' && opened.has(`${item.topicId}:${item.itemId}`)),
      asked: mentions.some(item => item.itemId !== null && item.blockId !== null && asked.has(`${item.topicId}:${item.itemId}:${item.blockId}`)),
      yours: mentions.some(item => item.source.kind === 'user') || edges.some(item => item.by === 'user' && (item.from === id || item.to === id)),
    }
  }

  private spread(mentions: ConceptMention[]) {
    const items = (keep: (item: ConceptMention) => boolean) => [...new Set(mentions.flatMap(item => item.itemId && keep(item) ? [item.itemId] : []))]
    return { mentions: mentions.length, topics: [...new Set(mentions.map(item => item.topicId))], items: items(() => true), introducedIn: items(item => item.introduced === true) }
  }

  graph(filter: { topicId?: string; itemId?: string } = {}): ConceptGraph {
    const mentions = this.db.prepare('SELECT * FROM concept_mentions ORDER BY created_at').all().map(mention)
    const edges = this.db.prepare('SELECT * FROM concept_edges ORDER BY created_at').all().map(edge)
    const byConcept = new Map<string, ConceptMention[]>()
    for (const item of mentions) byConcept.set(item.conceptId, [...byConcept.get(item.conceptId) ?? [], item])
    const opened = this.opened(), asked = this.asked()
    let visible = new Set(byConcept.keys())
    if (filter.topicId || filter.itemId) {
      const seed = new Set(mentions.filter(item => (!filter.topicId || item.topicId === filter.topicId) && (!filter.itemId || item.itemId === filter.itemId)).map(item => item.conceptId))
      const near = new Set(seed)
      for (const item of edges) if (seed.has(item.from) || seed.has(item.to)) { near.add(item.from); near.add(item.to) }
      visible = new Set([...near].filter(id => byConcept.has(id)))
    }
    const concepts: ConceptNode[] = this.db.prepare('SELECT * FROM concepts ORDER BY created_at').all().map(concept).filter(item => visible.has(item.id)).map(item => {
      const own = byConcept.get(item.id)!
      return { ...item, ...this.spread(own), depth: this.depth(item.id, own, edges, asked, opened) }
    })
    return { concepts, edges: edges.filter(item => visible.has(item.from) && visible.has(item.to)) }
  }

  detail(id: string): ConceptDetail {
    const found = this.row(id)
    if (!found) throw notFound(id)
    const mentions = this.db.prepare(`SELECT m.*, t.title AS topic_title, i.title AS item_title FROM concept_mentions m JOIN topics t ON t.id = m.topic_id LEFT JOIN library_items i ON i.id = m.item_id
      WHERE m.concept_id = ? ORDER BY m.created_at`).all(id).map(row => ({ ...mention(row), topicTitle: String(row.topic_title), itemTitle: row.item_title === null ? null : String(row.item_title) }))
    const edges = this.db.prepare('SELECT * FROM concept_edges WHERE from_id = ? OR to_id = ? ORDER BY created_at').all(id, id).map(edge)
    const node: ConceptNode = { ...found, ...this.spread(mentions), depth: this.depth(id, mentions, edges, this.asked(), this.opened()) }
    return { concept: node, mentions, edges }
  }

  rename(id: string, name: string): Concept {
    const trimmed = name.trim()
    if (!trimmed) throw new StudioError('名字不能为空', 400, 'concept.name_empty')
    return transaction(this.db, () => {
      const found = this.row(id)
      if (!found) throw notFound(id)
      const norm = normalizeName(trimmed)
      const owner = this.owner(norm)
      if (owner !== undefined && owner !== id) throw new StudioError(`「${trimmed}」已经是另一个概念的名字`, 409, 'concept.name_taken', { name: trimmed, id: owner })
      this.db.prepare('DELETE FROM concept_tombstones WHERE norm = ?').run(norm)
      const aliases = normalizeName(found.name) === norm ? found.aliases : [...found.aliases.filter(alias => normalizeName(alias) !== norm), found.name]
      this.db.prepare(`UPDATE concepts SET name = ?, aliases = ?, name_by = 'user', updated_at = ? WHERE id = ?`).run(trimmed, JSON.stringify(aliases), new Date().toISOString(), id)
      this.db.prepare('INSERT OR IGNORE INTO concept_names (norm, concept_id) VALUES (?, ?)').run(norm, id)
      return this.row(id)!
    })
  }

  merge(id: string, into: string): Concept {
    if (id === into) throw invalid('不能把一个概念合并到它自己')
    return transaction(this.db, () => {
      const gone = this.row(id), kept = this.row(into)
      if (!gone) throw notFound(id)
      if (!kept) throw notFound(into)
      const moved = (node: string) => node === id ? into : node
      const edges = this.db.prepare('SELECT * FROM concept_edges WHERE from_id IN (?, ?) OR to_id IN (?, ?) ORDER BY created_at').all(id, into, id, into).map(edge)
      const builds = this.db.prepare(`SELECT from_id, to_id FROM concept_edges WHERE kind = 'builds_on'`).all().map(row => [moved(String(row.from_id)), moved(String(row.to_id))] as const).filter(([from, to]) => from !== to)
      const cycle = builds.filter(([from]) => from === into).map(([, to]) => this.cycleFrom(to, into, node => builds.filter(([from]) => from === node).map(([, next]) => next))).find(path => path !== null)
      if (cycle) {
        const names = [into, ...cycle].map(node => this.row(node)?.name ?? node)
        throw new StudioError(`合并后 builds_on 会成环：${names.join(' → ')}`, 409, 'concept.merge_cycle', { cycle: names.join(' → ') })
      }
      const now = new Date().toISOString()
      const groups = new Map<string, ConceptEdge[]>()
      for (const item of edges) {
        const from = moved(item.from), to = moved(item.to)
        if (from === to) { this.db.prepare('DELETE FROM concept_edges WHERE id = ?').run(item.id); continue }
        const key = item.kind === 'alike' ? `alike:${[from, to].sort().join(':')}` : `builds_on:${from}:${to}`
        groups.set(key, [...groups.get(key) ?? [], { ...item, from, to }])
      }
      for (const [first, ...rest] of groups.values()) {
        for (const item of rest) this.db.prepare('DELETE FROM concept_edges WHERE id = ?').run(item.id)
        const all = [first!, ...rest], seen = new Set<string>()
        const sources = all.flatMap(item => item.sources).filter(source => { const key = JSON.stringify(source); return !seen.has(key) && !!seen.add(key) })
        const step = all.find(item => item.step)?.step
        this.db.prepare('UPDATE concept_edges SET from_id = ?, to_id = ?, status = ?, by = ?, sources = ?, step = ? WHERE id = ?').run(first!.from, first!.to,
          all.some(item => item.status === 'sourced') ? 'sourced' : 'conjecture', all.some(item => item.by === 'user') ? 'user' : 'ai', JSON.stringify(sources), step ? JSON.stringify(step) : null, first!.id)
      }
      const known = new Set([normalizeName(kept.name), ...kept.aliases.map(normalizeName)])
      const aliases = [...kept.aliases, ...[gone.name, ...gone.aliases].filter(name => { const norm = normalizeName(name); return !known.has(norm) && !!known.add(norm) })]
      this.db.prepare('UPDATE concept_names SET concept_id = ? WHERE concept_id = ?').run(into, id)
      this.db.prepare('UPDATE concept_mentions SET concept_id = ? WHERE concept_id = ?').run(into, id)
      this.db.prepare(`UPDATE concepts SET aliases = ?, name_by = 'user', updated_at = ? WHERE id = ?`).run(JSON.stringify(aliases), now, into)
      this.db.prepare('DELETE FROM concepts WHERE id = ?').run(id)
      return this.row(into)!
    })
  }

  remove(id: string): void {
    transaction(this.db, () => {
      const found = this.row(id)
      if (!found) throw notFound(id)
      const now = new Date().toISOString()
      for (const name of [found.name, ...found.aliases])
        this.db.prepare('INSERT OR IGNORE INTO concept_tombstones (norm, name, created_at) VALUES (?, ?, ?)').run(normalizeName(name), name, now)
      this.db.prepare('DELETE FROM concepts WHERE id = ?').run(id)
    })
  }
}
