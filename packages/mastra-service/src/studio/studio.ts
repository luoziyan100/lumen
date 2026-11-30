/**
 * [INPUT]: an explicit data root; studio/db, topics, board, sediment, readings, reading steps, usage, concepts, visuals, library, deletions
 * [OUTPUT]: openStudio / Studio: topic, board, sediment, reading, half-step (steps), usage, concept map (concepts), visual (visuals) and library stores and the R20 deletion journal over one shared catalog.sqlite connection (db) plus close; schema=false only opens and never changes the schema
 * [POS]: the studio module's composition entry; the server assembles HTTP and board tools read/write the same instance from S3 on — no second connection
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { BoardStore } from './board.ts'
import { ConceptStore } from './concepts.ts'
import { openStudioDb } from './db.ts'
import { DeletionJournal } from './deletions.ts'
import { LibraryStore } from './library.ts'
import { ReadingStore } from './reading.ts'
import { ReadingStepStore } from './reading-step.ts'
import { SedimentStore } from './sediment.ts'
import { TopicStore } from './topics.ts'
import { UsageStore } from './usage.ts'
import { VisualStore } from './visuals.ts'

/** schema=false: only open a library the service already built; no tables, no columns (for data-only tools such as backfill) */
export function openStudio(dataRoot: string, options: { schema?: boolean } = {}) {
  const db = openStudioDb(dataRoot, options)
  let closed = false
  return {
    /** The same connection; the backfill command uses it for its VACUUM INTO backup */
    db,
    topics: new TopicStore(db),
    board: new BoardStore(db),
    sediment: new SedimentStore(db),
    readings: new ReadingStore(db),
    steps: new ReadingStepStore(db),
    usage: new UsageStore(db),
    concepts: new ConceptStore(db),
    visuals: new VisualStore(db),
    library: new LibraryStore(db, dataRoot),
    deletions: new DeletionJournal(db),
    close() {
      if (closed) return
      closed = true
      db.close()
    },
  }
}

export type Studio = ReturnType<typeof openStudio>
