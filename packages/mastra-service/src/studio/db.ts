/**
 * [INPUT]: Node SQLite, an explicit data root
 * [OUTPUT]: openStudioDb: catalog.sqlite tables for topics/library/references/sheets/blocks/versions, the user's selected sheet (sheet_selection) and each run's write target (run_targets),
 *           the co-drawn canvas (elements, files, pending AI ops, erasures, snapshots, viewports, the latest glance; blocks/sheet_versions are kept but no longer written),
 *           the sediment tables (entries/revisions/evidence links/offers/per-sheet invites), the global speech_habits, the readings/reading_sections pair with each reading's half-step (reading_steps: one row per reading, the latest replaces, dismissal stamps dismissed_at and keeps the row, answer_at is JSON {page} or {blockId}), the usage_events measurement rows (kind open/first_action, topic, time; never text), reading_opens (which reading the user opened, when; the concept map's 「读过」) and reading_asks (an accepted reading question: which reading, which block when it has one, when; never its text; the concept map's 「问过」), both kept apart from usage_events so that baseline stays untouched,
 *           the visuals (visuals: one per topic and library item pointing at the shown version; visual_versions keeps that one and the one before the last write, html, data files with provenance, questions and sealed answers; visual_bets: the user's bets, one per version and question; visual_looks: the app's latest look at one version; visual_opens: the breaker's opening or hung mark per version), all cascading from the topic and the library item,
 *           the global concept map (concepts with name_by, concept_names: every normalized name and alias, globally unique, dying with its concept; concept_mentions cascading from the topic and the library item, with introduced (1 the paper introduced the concept, 0 it only used it, NULL not said; added on demand); concept_edges cascading from both ends; concept_tombstones: names the user deleted) and the R20 pending_deletions journal — all additive, no legacy column migrations; older libraries get
 *           missing columns on demand (only on this service-start path)
 *           schema=false only opens, never creates or adds columns, and refuses an incomplete schema (for data-only tools like backfill); schemaGaps; transaction: a synchronous immediate transaction.
 *           Optional columns (sediment_entries.offer_id, 2026-12-03, no foreign key since offer rows are deleted) are added on start like the rest but never counted as gaps: their readers take a missing column as null
 * [POS]: the only place studio tables are created; shares the file with catalog/ reading cursors, never touches Mastra's mastra.sqlite
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { DatabaseSync } from 'node:sqlite'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

// ---------------------------------------------------------------------------
// Schema: plan.md §2. Block rev/state/sources landed in P0 already, leaving room for P1 locks and P2 sources
// ---------------------------------------------------------------------------
const SCHEMA = `
CREATE TABLE IF NOT EXISTS topics (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS library_items (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('file','pdf','web')), title TEXT NOT NULL,
  file TEXT NOT NULL, source_url TEXT, sha256 TEXT NOT NULL UNIQUE, media_type TEXT NOT NULL, size INTEGER NOT NULL,
  added_by TEXT NOT NULL CHECK (added_by IN ('you','ai')), created_at TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS topic_materials (
  topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES library_items(id) ON DELETE CASCADE,
  added_at TEXT NOT NULL, read_progress REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (topic_id, item_id)
) STRICT;
CREATE TABLE IF NOT EXISTS sheets (
  id TEXT PRIMARY KEY, topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE, title TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('live','folded')), capacity INTEGER NOT NULL DEFAULT 8, ord INTEGER NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE (topic_id, ord)
) STRICT;
CREATE TABLE IF NOT EXISTS blocks (
  id TEXT PRIMARY KEY, sheet_id TEXT NOT NULL REFERENCES sheets(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('text','ladder','table','widget')), title TEXT NOT NULL, content TEXT NOT NULL,
  x REAL NOT NULL, y REAL NOT NULL, w REAL NOT NULL, h REAL NOT NULL,
  state TEXT NOT NULL DEFAULT 'current' CHECK (state IN ('current','superseded','settled')),
  superseded_by TEXT, rev INTEGER NOT NULL, sources TEXT NOT NULL DEFAULT '[]',
  thread_id TEXT, run_id TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS blocks_sheet ON blocks (sheet_id);
CREATE INDEX IF NOT EXISTS blocks_run ON blocks (run_id);
CREATE TABLE IF NOT EXISTS sheet_selection (
  topic_id TEXT PRIMARY KEY REFERENCES topics(id) ON DELETE CASCADE,
  sheet_id TEXT NOT NULL REFERENCES sheets(id) ON DELETE CASCADE, updated_at TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS run_targets (
  thread_id TEXT PRIMARY KEY, topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  sheet_id TEXT REFERENCES sheets(id) ON DELETE CASCADE, created_at TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS sheet_versions (
  sheet_id TEXT NOT NULL REFERENCES sheets(id) ON DELETE CASCADE, version INTEGER NOT NULL,
  thread_id TEXT, run_id TEXT, snapshot TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY (sheet_id, version)
) STRICT;
-- P1 sediment (R13): entries hold only the user's own words; links carry no foreign key so they keep their titles after a sheet delete (S3); invites cascade with the sheet
CREATE TABLE IF NOT EXISTS sediment_entries (
  id TEXT PRIMARY KEY, topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  text TEXT NOT NULL, origin TEXT NOT NULL CHECK (origin IN ('typed','quoted')),
  state TEXT NOT NULL DEFAULT 'unverified',
  quote_thread_id TEXT, quote_message_id TEXT, quote_original TEXT, quote_fragments TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS sediment_revisions (
  entry_id TEXT NOT NULL REFERENCES sediment_entries(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL, old_text TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY (entry_id, revision)
) STRICT;
CREATE TABLE IF NOT EXISTS sediment_links (
  entry_id TEXT NOT NULL REFERENCES sediment_entries(id) ON DELETE CASCADE,
  block_id TEXT NOT NULL, block_title TEXT NOT NULL, sheet_id TEXT NOT NULL,
  created_at TEXT NOT NULL, PRIMARY KEY (entry_id, block_id)
) STRICT;
CREATE INDEX IF NOT EXISTS sediment_links_block ON sediment_links (block_id);
CREATE TABLE IF NOT EXISTS sediment_offers (
  id TEXT PRIMARY KEY, topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  thread_id TEXT NOT NULL, message_id TEXT NOT NULL, text TEXT NOT NULL, original TEXT NOT NULL,
  fragments TEXT NOT NULL DEFAULT '[]', block_ids TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS sediment_invites (
  sheet_id TEXT PRIMARY KEY REFERENCES sheets(id) ON DELETE CASCADE,
  block_ids TEXT NOT NULL, question TEXT NOT NULL, thread_id TEXT, run_id TEXT, created_at TEXT NOT NULL
) STRICT;
-- P1-2 readings: one per (topic, library item); sections are ordered and replaced whole, their paragraphs stored as JSON like block content
CREATE TABLE IF NOT EXISTS readings (
  id TEXT PRIMARY KEY, topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES library_items(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE (topic_id, item_id)
) STRICT;
CREATE TABLE IF NOT EXISTS reading_sections (
  id TEXT PRIMARY KEY, reading_id TEXT NOT NULL REFERENCES readings(id) ON DELETE CASCADE,
  ord INTEGER NOT NULL, title TEXT NOT NULL, paragraphs TEXT NOT NULL,
  thread_id TEXT, run_id TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE (reading_id, ord)
) STRICT;
CREATE TABLE IF NOT EXISTS reading_steps (
  reading_id TEXT PRIMARY KEY REFERENCES readings(id) ON DELETE CASCADE,
  block_id TEXT NOT NULL, unknown TEXT NOT NULL, answer_at TEXT NOT NULL,
  thread_id TEXT, run_id TEXT, created_at TEXT NOT NULL, dismissed_at TEXT
) STRICT;
CREATE TABLE IF NOT EXISTS usage_events (
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('open','first_action')),
  topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE, at TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS usage_events_topic ON usage_events (topic_id, at);
CREATE TABLE IF NOT EXISTS reading_opens (
  id INTEGER PRIMARY KEY, reading_id TEXT NOT NULL REFERENCES readings(id) ON DELETE CASCADE, at TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS reading_opens_reading ON reading_opens (reading_id);
CREATE TABLE IF NOT EXISTS reading_asks (
  id INTEGER PRIMARY KEY, reading_id TEXT NOT NULL REFERENCES readings(id) ON DELETE CASCADE, block_id TEXT, at TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS reading_asks_reading ON reading_asks (reading_id);
CREATE TABLE IF NOT EXISTS concepts (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, aliases TEXT NOT NULL DEFAULT '[]', external INTEGER NOT NULL DEFAULT 0,
  definition TEXT NOT NULL, definition_source TEXT NOT NULL, name_by TEXT NOT NULL CHECK (name_by IN ('ai','user')),
  thread_id TEXT, run_id TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS concept_names (
  norm TEXT PRIMARY KEY, concept_id TEXT NOT NULL REFERENCES concepts(id) ON DELETE CASCADE
) STRICT;
CREATE INDEX IF NOT EXISTS concept_names_concept ON concept_names (concept_id);
CREATE TABLE IF NOT EXISTS concept_mentions (
  id TEXT PRIMARY KEY, concept_id TEXT NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
  topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE, item_id TEXT REFERENCES library_items(id) ON DELETE CASCADE,
  block_id TEXT, source TEXT NOT NULL, finding TEXT, thread_id TEXT, run_id TEXT, created_at TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS concept_mentions_concept ON concept_mentions (concept_id);
CREATE INDEX IF NOT EXISTS concept_mentions_topic ON concept_mentions (topic_id, item_id);
CREATE TABLE IF NOT EXISTS concept_edges (
  id TEXT PRIMARY KEY, from_id TEXT NOT NULL REFERENCES concepts(id) ON DELETE CASCADE, to_id TEXT NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('builds_on','alike')), status TEXT NOT NULL CHECK (status IN ('sourced','conjecture')), by TEXT NOT NULL CHECK (by IN ('ai','user')),
  sources TEXT NOT NULL DEFAULT '[]', step TEXT, thread_id TEXT, run_id TEXT, created_at TEXT NOT NULL, UNIQUE (from_id, to_id, kind)
) STRICT;
CREATE TABLE IF NOT EXISTS concept_tombstones (
  norm TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL
) STRICT;
-- S14 speech habits: one global table, counted only by the user's keep action (kept = deletion left standing, restored = fragment restored); the AI only reads it
CREATE TABLE IF NOT EXISTS speech_habits (
  fragment TEXT PRIMARY KEY, kept INTEGER NOT NULL DEFAULT 0, restored INTEGER NOT NULL DEFAULT 0, last_seen TEXT NOT NULL
) STRICT;
-- 2026-11-19 co-drawn canvas (R2/R5/R7): additive tables only; blocks and sheet_versions above stay untouched and unwritten.
-- One row per Excalidraw element: merged by id, the higher version wins; author is the service's record, not the client's word
CREATE TABLE IF NOT EXISTS canvas_elements (
  sheet_id TEXT NOT NULL REFERENCES sheets(id) ON DELETE CASCADE, id TEXT NOT NULL,
  author TEXT NOT NULL CHECK (author IN ('you','ai')), type TEXT NOT NULL, version INTEGER NOT NULL,
  deleted_by TEXT CHECK (deleted_by IN ('you','ai')), element TEXT NOT NULL,
  thread_id TEXT, run_id TEXT, updated_at TEXT NOT NULL, PRIMARY KEY (sheet_id, id)
) STRICT;
CREATE INDEX IF NOT EXISTS canvas_elements_thread ON canvas_elements (thread_id);
-- Image bytes of image elements (Excalidraw BinaryFiles), written once per file id
CREATE TABLE IF NOT EXISTS canvas_files (
  sheet_id TEXT NOT NULL REFERENCES sheets(id) ON DELETE CASCADE, id TEXT NOT NULL,
  mime_type TEXT NOT NULL, data_url TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (sheet_id, id)
) STRICT;
-- AI writes waiting for the app to lay them out with real fonts (the service cannot measure text); the first commit consumes the row
CREATE TABLE IF NOT EXISTS canvas_ops (
  id TEXT PRIMARY KEY, sheet_id TEXT NOT NULL REFERENCES sheets(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('draw','update')), payload TEXT NOT NULL, thread_id TEXT, run_id TEXT, created_at TEXT NOT NULL
) STRICT;
-- R5 recycle records: the user's strokes the AI soft-deleted, restorable in one click
CREATE TABLE IF NOT EXISTS canvas_erasures (
  id TEXT PRIMARY KEY, sheet_id TEXT NOT NULL REFERENCES sheets(id) ON DELETE CASCADE,
  element_ids TEXT NOT NULL, reason TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open','restored','dismissed')),
  thread_id TEXT, run_id TEXT, created_at TEXT NOT NULL
) STRICT;
-- R7 scene snapshots, one per run that changed the sheet; hash compares scenes without loading them
CREATE TABLE IF NOT EXISTS canvas_snapshots (
  sheet_id TEXT NOT NULL REFERENCES sheets(id) ON DELETE CASCADE, version INTEGER NOT NULL,
  hash TEXT NOT NULL, elements TEXT NOT NULL, thread_id TEXT, run_id TEXT, created_at TEXT NOT NULL,
  PRIMARY KEY (sheet_id, version)
) STRICT;
-- The scene rectangle the user looks at, one row per sheet, overwritten, never versioned
CREATE TABLE IF NOT EXISTS canvas_viewports (
  sheet_id TEXT PRIMARY KEY REFERENCES sheets(id) ON DELETE CASCADE,
  x REAL NOT NULL, y REAL NOT NULL, width REAL NOT NULL, height REAL NOT NULL, updated_at TEXT NOT NULL
) STRICT;
-- What the AI sees of a sheet (Q6): the app's latest PNG of it, one row per sheet, overwritten, never a version; scene_version is the element-version sum it shows
CREATE TABLE IF NOT EXISTS canvas_glances (
  sheet_id TEXT PRIMARY KEY REFERENCES sheets(id) ON DELETE CASCADE,
  scene_version INTEGER NOT NULL, png BLOB NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, updated_at TEXT NOT NULL
) STRICT;
-- Visuals (2026-11-29): one per (topic, library item); the pointer row names the shown version. Only the newest version and the one before the last write are kept (rollback flips between them).
-- sealed holds the resolved answers; no route returns it, a bet takes one answer out. visual_bets is R25's act recorded when it happens; visual_looks is the app's latest look at one version, overwritten
CREATE TABLE IF NOT EXISTS visuals (
  id TEXT PRIMARY KEY, topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES library_items(id) ON DELETE CASCADE,
  version INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE (topic_id, item_id)
) STRICT;
CREATE TABLE IF NOT EXISTS visual_versions (
  visual_id TEXT NOT NULL REFERENCES visuals(id) ON DELETE CASCADE, version INTEGER NOT NULL,
  title TEXT NOT NULL, html TEXT NOT NULL, files TEXT NOT NULL, questions TEXT NOT NULL, sealed TEXT NOT NULL,
  author TEXT NOT NULL CHECK (author IN ('ai')), thread_id TEXT, run_id TEXT, created_at TEXT NOT NULL,
  PRIMARY KEY (visual_id, version)
) STRICT;
CREATE TABLE IF NOT EXISTS visual_bets (
  visual_id TEXT NOT NULL REFERENCES visuals(id) ON DELETE CASCADE, version INTEGER NOT NULL, question_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('choice','value','curve')), question TEXT NOT NULL, guess TEXT NOT NULL,
  correct INTEGER NOT NULL, error REAL, revealed TEXT NOT NULL, at TEXT NOT NULL,
  PRIMARY KEY (visual_id, version, question_id)
) STRICT;
CREATE TABLE IF NOT EXISTS visual_looks (
  visual_id TEXT PRIMARY KEY REFERENCES visuals(id) ON DELETE CASCADE, version INTEGER NOT NULL,
  png BLOB, width INTEGER NOT NULL, height INTEGER NOT NULL, report TEXT NOT NULL, updated_at TEXT NOT NULL
) STRICT;
-- The breaker (2026-11-30): the app marks a version opening before it runs it and clears the mark when the page answers; a mark still there at the next open means the app froze
-- or was killed on that version, so it becomes hung and the app does not run it again until the user says so. Kept per version; a write drops the marks of versions it drops.
CREATE TABLE IF NOT EXISTS visual_opens (
  visual_id TEXT NOT NULL REFERENCES visuals(id) ON DELETE CASCADE, version INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('opening','hung')), at TEXT NOT NULL,
  PRIMARY KEY (visual_id, version)
) STRICT;
-- R20 deletion journal: written before anything is removed, deleted last; task_id '' is the whole topic. No foreign key: the row outlives the topic row by one statement
CREATE TABLE IF NOT EXISTS pending_deletions (
  topic_id TEXT NOT NULL, task_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (topic_id, task_id)
) STRICT;
`

// ---------------------------------------------------------------------------
// Column migration: add whichever column an older library lacks (same approach as diagnostics/notes); only nullable columns, old rows read as null, forward compatible
// ---------------------------------------------------------------------------
const COLUMNS: [table: string, column: string, type: string][] = [
  ['library_items', 'authors', 'TEXT'], ['library_items', 'year', 'INTEGER'], ['library_items', 'arxiv_id', 'TEXT'], ['library_items', 'title_source', 'TEXT'],
  ['concept_mentions', 'introduced', 'INTEGER'],
]
const OPTIONAL: [table: string, column: string, type: string][] = [['sediment_entries', 'offer_id', 'TEXT']]

function migrate(db: DatabaseSync) {
  for (const [table, column, type] of [...COLUMNS, ...OPTIONAL])
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some(row => row.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`)
}

/** Columns the current code needs that the library still lacks (a missing table counts as all its columns missing). */
export function schemaGaps(db: DatabaseSync): string[] {
  const needed: [string, string][] = [['library_items', 'id'], ['topic_materials', 'item_id'], ...COLUMNS.map(([table, column]) => [table, column] as [string, string])]
  return needed.filter(([table, column]) => !db.prepare(`PRAGMA table_info(${table})`).all().some(row => row.name === column)).map(([table, column]) => `${table}.${column}`)
}

/** Service start: create tables and add missing columns (idempotent; an older library is completed on first start). schema=false: only open a library the service has already built, never change the schema, refuse when incomplete */
export function openStudioDb(root: string, options: { schema?: boolean } = {}): DatabaseSync {
  const schema = options.schema ?? true, path = join(root, 'catalog.sqlite')
  if (!schema && !existsSync(path)) throw new Error(`没有 ${path}：先用服务启动一次这个数据根`)
  const db = new DatabaseSync(path)
  try {
    db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;')
    if (schema) { db.exec(SCHEMA); migrate(db) }
    else {
      const gaps = schemaGaps(db)
      if (gaps.length) throw new Error(`catalog.sqlite 还没被含本次迁移的服务打开过（缺 ${gaps.join('、')}）：先让服务用新代码启动一次（启动时自动补列），这里不改表结构`)
    }
    return db
  } catch (error) { db.close(); throw error }
}

/** A synchronous immediate transaction: capacity and rev checks share the transaction with the writes, a failure rolls back everything and leaves no half block (R8). */
export function transaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = work()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}
