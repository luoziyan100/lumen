/**
 * [INPUT]: studio/db's connection and transaction, studio/types's ReadingStep
 * [OUTPUT]: ReadingStepStore: leave (one half-step per reading, the latest replaces the earlier and clears a dismissal), of (the reading's half-step, null once dismissed), dismiss (the user's ×: stamps dismissed_at, keeps the row);
 *           stepOf (the same read by reading id, for ReadingStore.view); STEP_LIMITS
 * [POS]: the only store of half-steps (H1, modelled on sediment_invites). The AI writes through reading_step after the tool checked the block, the page or answer block and the reference;
 *        the user only dismisses over HTTP. Rows die with their reading (cascade from the topic or the library item). Leaving one stamps the reading's updated_at, so the list and the ETag move
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import type { DatabaseSync } from 'node:sqlite'
import { transaction } from './db.ts'
import type { ReadingStep, ReadingStepAnswer } from './types.ts'

export const STEP_LIMITS = { unknown: 160 } as const

export function stepOf(db: DatabaseSync, readingId: string): ReadingStep | null {
  const row = db.prepare('SELECT block_id, unknown, answer_at, created_at FROM reading_steps WHERE reading_id = ? AND dismissed_at IS NULL').get(readingId)
  return row ? { blockId: String(row.block_id), unknown: String(row.unknown), answerAt: JSON.parse(String(row.answer_at)) as ReadingStepAnswer, createdAt: String(row.created_at) } : null
}

export class ReadingStepStore {
  private readonly db: DatabaseSync

  constructor(db: DatabaseSync) { this.db = db }

  private readingId(topicId: string, itemId: string) {
    return this.db.prepare('SELECT id FROM readings WHERE topic_id = ? AND item_id = ?').get(topicId, itemId)?.id as string | undefined
  }

  /** null when the reading does not exist; the tool has already checked that it does and that its block is there */
  leave(topicId: string, itemId: string, input: { blockId: string; unknown: string; answerAt: ReadingStepAnswer }, origin: { threadId: string | null; runId: string | null }): { step: ReadingStep; replaced: boolean } | null {
    const now = new Date().toISOString()
    return transaction(this.db, () => {
      const readingId = this.readingId(topicId, itemId)
      if (!readingId) return null
      const replaced = !!this.db.prepare('SELECT 1 FROM reading_steps WHERE reading_id = ?').get(readingId)
      this.db.prepare(`INSERT INTO reading_steps (reading_id, block_id, unknown, answer_at, thread_id, run_id, created_at, dismissed_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
        ON CONFLICT (reading_id) DO UPDATE SET block_id = excluded.block_id, unknown = excluded.unknown, answer_at = excluded.answer_at,
          thread_id = excluded.thread_id, run_id = excluded.run_id, created_at = excluded.created_at, dismissed_at = NULL`)
        .run(readingId, input.blockId, input.unknown, JSON.stringify(input.answerAt), origin.threadId, origin.runId, now)
      this.db.prepare('UPDATE readings SET updated_at = ? WHERE id = ?').run(now, readingId)
      return { step: stepOf(this.db, readingId)!, replaced }
    })
  }

  of(topicId: string, itemId: string): ReadingStep | null {
    const readingId = this.readingId(topicId, itemId)
    return readingId ? stepOf(this.db, readingId) : null
  }

  /** false when the reading does not exist; dismissing twice is harmless */
  dismiss(topicId: string, itemId: string): boolean {
    const readingId = this.readingId(topicId, itemId)
    if (!readingId) return false
    this.db.prepare('UPDATE reading_steps SET dismissed_at = ? WHERE reading_id = ? AND dismissed_at IS NULL').run(new Date().toISOString(), readingId)
    return true
  }
}
