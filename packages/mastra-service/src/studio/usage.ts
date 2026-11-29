/**
 * [INPUT]: studio/db's connection, studio/types's UsageKind
 * [OUTPUT]: UsageStore: record (one open or first_action row for a topic, stamped by the service clock), readingAsked (one reading_asks row once the service accepted a reading question, with its block id when it has one; false likewise), readingOpened (one reading_opens row when the user opens a reading; false when the topic has no reading of that material), USAGE_KINDS
 * [POS]: FR1's measurement (H7). The desktop posts the two moments; the row carries kind, topic and time only, never text, and stays on this machine.
 *        There is no reader of usage_events in the product: the report's read-only SQL computes the seconds from open to first action.
 *        reading_opens and reading_asks are separate tables so usage_events stays the baseline it was; their only reader is the concept map's 「读过」 and 「问过」.
 *        Both record the user's act at the moment it happens and carry no question text or quote (R25)
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import type { DatabaseSync } from 'node:sqlite'
import type { UsageKind } from './types.ts'

export const USAGE_KINDS = ['open', 'first_action'] as const satisfies readonly UsageKind[]

export class UsageStore {
  private readonly db: DatabaseSync

  constructor(db: DatabaseSync) { this.db = db }

  record(kind: UsageKind, topicId: string): void {
    this.db.prepare('INSERT INTO usage_events (kind, topic_id, at) VALUES (?, ?, ?)').run(kind, topicId, new Date().toISOString())
  }

  readingOpened(topicId: string, itemId: string): boolean {
    const reading = this.db.prepare('SELECT id FROM readings WHERE topic_id = ? AND item_id = ?').get(topicId, itemId)
    if (!reading) return false
    this.db.prepare('INSERT INTO reading_opens (reading_id, at) VALUES (?, ?)').run(String(reading.id), new Date().toISOString())
    return true
  }

  readingAsked(topicId: string, itemId: string, blockId: string | null): boolean {
    const reading = this.db.prepare('SELECT id FROM readings WHERE topic_id = ? AND item_id = ?').get(topicId, itemId)
    if (!reading) return false
    this.db.prepare('INSERT INTO reading_asks (reading_id, block_id, at) VALUES (?, ?, ?)').run(String(reading.id), blockId, new Date().toISOString())
    return true
  }
}
