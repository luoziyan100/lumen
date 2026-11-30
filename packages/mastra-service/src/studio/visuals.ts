/**
 * [INPUT]: studio/db's connection and transaction, studio/errors's StudioError, the visual shapes of studio/visual-types
 * [OUTPUT]: VisualStore: write (a new version becomes the shown one; only it and the version shown before it stay), view (the shown version without its sealed answers,
 *           with the user's bets on that version), list, rollback (flip to the other kept version), bet (judge one guess against the sealed answer, record it once, hand back the reveal),
 *           recordLook / look (the app's latest look at one version); open / opened / hung (the breaker: open marks the shown version opening before the app runs it, and a mark the app never
 *           cleared turns hung at the next open so the app does not run that version again unless forced; opened clears an opening mark once the page answered); judge and fill (the stage host's rules, kept here so the answer never leaves before a bet);
 *           SealedAnswer, VISUAL_LIMITS
 * [POS]: the only store of visuals. visual_write (the AI) is the only writer of versions; the user's HTTP only bets, rolls back and reports looks. A bet is final for that version and question:
 *        a second bet returns the first verdict, so the reveal cannot be fished for. Everything cascades from the topic and the library item. What the page shows and how is the model's call
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { transaction } from './db.ts'
import { StudioError } from './errors.ts'
import type { Visual, VisualAnswerKind, VisualBet, VisualFile, VisualGuess, VisualLook, VisualOpen, VisualQuestion, VisualReveal, VisualSummary } from './visual-types.ts'

export const VISUAL_LIMITS = { html: 256 * 1024, file: 512 * 1024, files: 2 * 1024 * 1024, fileCount: 16, questions: 6, title: 80, curvePoints: 200, report: 64 * 1024, png: 4 * 1024 * 1024 } as const

export interface SealedAnswer {
  kind: VisualAnswerKind
  answer: unknown
  tolerance?: number
  reveal: { text: string; data: unknown }
  source: VisualReveal['source']
  secrets: string[]
}

export interface VisualWrite {
  title: string
  html: string
  files: Record<string, VisualFile>
  questions: VisualQuestion[]
  sealed: Record<string, SealedAnswer>
}

function interp(xs: number[], ys: number[], x: number) {
  if (x <= xs[0]!) return ys[0]!
  for (let i = 1; i < xs.length; i++) if (x <= xs[i]!) return ys[i - 1]! + (ys[i]! - ys[i - 1]!) * (x - xs[i - 1]!) / (xs[i]! - xs[i - 1]!)
  return ys[ys.length - 1]!
}

export function judge(spec: SealedAnswer, guess: VisualGuess): { correct: boolean; error?: number } {
  if (spec.kind === 'choice') return { correct: guess === spec.answer }
  if (spec.kind === 'value') {
    const error = Math.abs(Number(guess) - Number(spec.answer))
    return { correct: error <= (spec.tolerance ?? 0), error }
  }
  const answer = spec.answer as { x: number[]; y: number[] }, curve = guess as { x: number[]; y: number[] }
  const span = Math.max(...answer.y) - Math.min(...answer.y) || 1
  const errors = curve.x.map((x, i) => Math.abs(curve.y[i]! - interp(answer.x, answer.y, x)))
  const error = errors.reduce((a, b) => a + b, 0) / errors.length / span
  return { correct: error <= (spec.tolerance ?? 0), error }
}

export function fill(text: string, answer: unknown, data: unknown) {
  return text.replace(/\{([\w.]+)\}/g, (match, key: string) => {
    let value: unknown = key === 'answer' ? answer : data
    if (key !== 'answer') for (const part of key.split('.')) value = (value as Record<string, unknown> | undefined)?.[part]
    return value === undefined || (typeof value === 'object' && value !== null) ? match : String(typeof value === 'number' ? +value.toPrecision(3) : value)
  })
}

function validGuess(kind: VisualAnswerKind, guess: VisualGuess) {
  if (kind === 'choice') return typeof guess === 'string' && guess.length > 0 && guess.length <= 200
  if (kind === 'value') return typeof guess === 'number' && Number.isFinite(guess)
  return typeof guess === 'object' && Array.isArray(guess.x) && Array.isArray(guess.y) && guess.x.length === guess.y.length && guess.x.length > 0
    && guess.x.length <= VISUAL_LIMITS.curvePoints && [...guess.x, ...guess.y].every(Number.isFinite)
}

const notFound = (itemId: string) => new StudioError('这份材料在这个主题里还没有可视化', 404, 'visual.not_found', { itemId })

export class VisualStore {
  private readonly db: DatabaseSync

  constructor(db: DatabaseSync) { this.db = db }

  private pointer(topicId: string, itemId: string) {
    const row = this.db.prepare('SELECT id, version, created_at, updated_at FROM visuals WHERE topic_id = ? AND item_id = ?').get(topicId, itemId)
    return row ? { id: String(row.id), version: Number(row.version), createdAt: String(row.created_at), updatedAt: String(row.updated_at) } : null
  }

  private versions(visualId: string) {
    return this.db.prepare('SELECT version FROM visual_versions WHERE visual_id = ? ORDER BY version').all(visualId).map(row => Number(row.version))
  }

  write(topicId: string, itemId: string, input: VisualWrite, origin: { threadId: string | null; runId: string | null }): { visualId: string; version: number; replaced: boolean } {
    const now = new Date().toISOString()
    return transaction(this.db, () => {
      let current = this.pointer(topicId, itemId)
      if (!current) {
        const id = randomUUID()
        this.db.prepare('INSERT INTO visuals (id, topic_id, item_id, version, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?)').run(id, topicId, itemId, now, now)
        current = { id, version: 0, createdAt: now, updatedAt: now }
      }
      const kept = this.versions(current.id), version = Math.max(0, ...kept) + 1
      this.db.prepare(`INSERT INTO visual_versions (visual_id, version, title, html, files, questions, sealed, author, thread_id, run_id, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'ai', ?, ?, ?)`).run(current.id, version, input.title, input.html, JSON.stringify(input.files), JSON.stringify(input.questions),
        JSON.stringify(input.sealed), origin.threadId, origin.runId, now)
      this.db.prepare('DELETE FROM visual_versions WHERE visual_id = ? AND version NOT IN (?, ?)').run(current.id, version, current.version)
      this.db.prepare('DELETE FROM visual_bets WHERE visual_id = ? AND version NOT IN (?, ?)').run(current.id, version, current.version)
      this.db.prepare('DELETE FROM visual_opens WHERE visual_id = ? AND version NOT IN (?, ?)').run(current.id, version, current.version)
      this.db.prepare('UPDATE visuals SET version = ?, updated_at = ? WHERE id = ?').run(version, now, current.id)
      return { visualId: current.id, version, replaced: current.version > 0 }
    })
  }

  view(topicId: string, itemId: string): Visual | null {
    const pointer = this.pointer(topicId, itemId)
    if (!pointer) return null
    const row = this.db.prepare('SELECT title, html, files, questions, author, thread_id, run_id, created_at FROM visual_versions WHERE visual_id = ? AND version = ?').get(pointer.id, pointer.version)
    if (!row) return null
    const bets: Record<string, VisualBet> = {}
    for (const bet of this.db.prepare('SELECT question_id, kind, question, guess, revealed, at FROM visual_bets WHERE visual_id = ? AND version = ?').all(pointer.id, pointer.version))
      bets[String(bet.question_id)] = { questionId: String(bet.question_id), kind: bet.kind as VisualAnswerKind, question: String(bet.question), guess: JSON.parse(String(bet.guess)) as VisualGuess,
        betAt: String(bet.at), revealed: JSON.parse(String(bet.revealed)) as VisualReveal }
    return { id: pointer.id, topicId, itemId, version: pointer.version, previous: this.versions(pointer.id).find(version => version !== pointer.version) ?? null,
      title: String(row.title), html: String(row.html), files: JSON.parse(String(row.files)) as Record<string, VisualFile>, questions: JSON.parse(String(row.questions)) as VisualQuestion[],
      bets, author: 'ai', threadId: row.thread_id === null ? null : String(row.thread_id), runId: row.run_id === null ? null : String(row.run_id),
      createdAt: String(row.created_at), updatedAt: pointer.updatedAt }
  }

  list(topicId: string): VisualSummary[] {
    return this.db.prepare(`SELECT v.item_id, v.version, v.updated_at, w.title FROM visuals v JOIN visual_versions w ON w.visual_id = v.id AND w.version = v.version
      WHERE v.topic_id = ? ORDER BY v.updated_at DESC`).all(topicId)
      .map(row => ({ itemId: String(row.item_id), version: Number(row.version), title: String(row.title), updatedAt: String(row.updated_at) }))
  }

  rollback(topicId: string, itemId: string): { version: number } {
    return transaction(this.db, () => {
      const pointer = this.pointer(topicId, itemId)
      if (!pointer) throw notFound(itemId)
      const other = this.versions(pointer.id).find(version => version !== pointer.version)
      if (other === undefined) throw new StudioError('这件可视化只有一版，没有上一版可以回去', 409, 'visual.no_previous', { itemId })
      this.db.prepare('UPDATE visuals SET version = ?, updated_at = ? WHERE id = ?').run(other, new Date().toISOString(), pointer.id)
      return { version: other }
    })
  }

  bet(topicId: string, itemId: string, input: { version: number; questionId: string; question: string; kind: VisualAnswerKind; guess: VisualGuess }): VisualBet {
    return transaction(this.db, () => {
      const pointer = this.pointer(topicId, itemId)
      if (!pointer) throw notFound(itemId)
      if (input.version !== pointer.version)
        throw new StudioError('页面已经换了一版，刷新后再押', 409, 'visual.version_stale', { itemId, version: pointer.version })
      const previous = this.db.prepare('SELECT question_id, kind, question, guess, revealed, at FROM visual_bets WHERE visual_id = ? AND version = ? AND question_id = ?')
        .get(pointer.id, pointer.version, input.questionId)
      if (previous) return { questionId: input.questionId, kind: previous.kind as VisualAnswerKind, question: String(previous.question), guess: JSON.parse(String(previous.guess)) as VisualGuess,
        betAt: String(previous.at), revealed: JSON.parse(String(previous.revealed)) as VisualReveal }
      const row = this.db.prepare('SELECT sealed FROM visual_versions WHERE visual_id = ? AND version = ?').get(pointer.id, pointer.version)
      const spec = (JSON.parse(String(row?.sealed ?? '{}')) as Record<string, SealedAnswer>)[input.questionId]
      if (!spec) throw new StudioError(`这一版没有题目「${input.questionId}」`, 400, 'visual.bet_invalid', { itemId })
      if (spec.kind !== input.kind || !validGuess(spec.kind, input.guess)) throw new StudioError('押注的形式和题目不一致', 400, 'visual.bet_invalid', { itemId })
      const verdict = judge(spec, input.guess), at = new Date().toISOString()
      const revealed: VisualReveal = { ...verdict, answer: spec.answer, reveal: spec.reveal, source: spec.source, revealedAt: at }
      const question = input.question.trim().slice(0, 400)
      this.db.prepare('INSERT INTO visual_bets (visual_id, version, question_id, kind, question, guess, correct, error, revealed, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(pointer.id, pointer.version, input.questionId, spec.kind, question, JSON.stringify(input.guess), verdict.correct ? 1 : 0, verdict.error ?? null, JSON.stringify(revealed), at)
      return { questionId: input.questionId, kind: spec.kind, question, guess: input.guess, betAt: at, revealed }
    })
  }

  recordLook(topicId: string, itemId: string, input: { version: number; png: Uint8Array | null; width: number; height: number; report: Record<string, unknown> }): void {
    const pointer = this.pointer(topicId, itemId)
    if (!pointer) throw notFound(itemId)
    if (input.version !== pointer.version) throw new StudioError('页面已经换了一版，这次画面作废', 409, 'visual.version_stale', { itemId, version: pointer.version })
    this.db.prepare(`INSERT INTO visual_looks (visual_id, version, png, width, height, report, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (visual_id) DO UPDATE SET version = excluded.version, png = excluded.png, width = excluded.width, height = excluded.height, report = excluded.report, updated_at = excluded.updated_at`)
      .run(pointer.id, input.version, input.png, input.width, input.height, JSON.stringify(input.report), new Date().toISOString())
  }

  open(topicId: string, itemId: string, input: { version: number; force: boolean }): VisualOpen {
    return transaction(this.db, () => {
      const pointer = this.pointer(topicId, itemId)
      if (!pointer) throw notFound(itemId)
      if (input.version !== pointer.version) throw new StudioError('页面已经换了一版，这次画面作废', 409, 'visual.version_stale', { itemId, version: pointer.version })
      const now = new Date().toISOString()
      const state = this.db.prepare('SELECT state FROM visual_opens WHERE visual_id = ? AND version = ?').get(pointer.id, input.version)?.state
      if (state === undefined || input.force) {
        this.db.prepare(`INSERT INTO visual_opens (visual_id, version, state, at) VALUES (?, ?, 'opening', ?)
          ON CONFLICT (visual_id, version) DO UPDATE SET state = 'opening', at = excluded.at`).run(pointer.id, input.version, now)
        return { run: true, hung: false, first: false }
      }
      if (state === 'hung') return { run: false, hung: true, first: false }
      this.db.prepare(`UPDATE visual_opens SET state = 'hung', at = ? WHERE visual_id = ? AND version = ?`).run(now, pointer.id, input.version)
      return { run: false, hung: true, first: true }
    })
  }

  opened(topicId: string, itemId: string, version: number): void {
    const pointer = this.pointer(topicId, itemId)
    if (!pointer) throw notFound(itemId)
    this.db.prepare(`DELETE FROM visual_opens WHERE visual_id = ? AND version = ? AND state = 'opening'`).run(pointer.id, version)
  }

  hung(topicId: string, itemId: string): boolean {
    const pointer = this.pointer(topicId, itemId)
    return !!pointer && this.db.prepare(`SELECT 1 FROM visual_opens WHERE visual_id = ? AND version = ? AND state = 'hung'`).get(pointer.id, pointer.version) !== undefined
  }

  look(topicId: string, itemId: string): VisualLook | null {
    const pointer = this.pointer(topicId, itemId)
    if (!pointer) return null
    const row = this.db.prepare('SELECT version, png, width, height, report, updated_at FROM visual_looks WHERE visual_id = ?').get(pointer.id)
    if (!row) return null
    return { version: Number(row.version), png: row.png ? new Uint8Array(row.png as Uint8Array) : null, width: Number(row.width), height: Number(row.height),
      report: JSON.parse(String(row.report)) as Record<string, unknown>, updatedAt: String(row.updated_at) }
  }
}
