/**
 * [INPUT]: none
 * [OUTPUT]: the visual's shared shapes: VisualProvenance (which run_code run wrote a data file, checked by the service), VisualFile, VisualQuestion, VisualAnswerKind,
 *           VisualGuess, VisualReveal (what a bet gets back), VisualBet, Visual (one paper's visual as the desktop reads it: never the sealed answers; `html` to run, `source` to read a runtime error's place from), VisualSummary, VisualLook,
 *           VisualOpen (the breaker's answer before the app runs a version: run it, or not because it hung last time, and whether this open is the one that found the hang)
 * [POS]: the visual half of studio/types.ts, kept apart so the visual work adds files instead of editing the shared one. Service and desktop both import it.
 *        The sealed answers have no type here on purpose: they live only inside visuals.ts and leave the service one at a time, after a bet
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */

export interface VisualProvenance {
  run: string
  script: string
  language: 'python' | 'node'
  scriptSha256: string
  ranAt: string
  finishedAt: string
  sha256: string
  bytes: number
}

export interface VisualFile {
  content: string
  prov: VisualProvenance
}

export type VisualAnswerKind = 'choice' | 'value' | 'curve'

export type VisualGuess = string | number | { x: number[]; y: number[] }

export interface VisualQuestion {
  id: string
  kind: VisualAnswerKind
}

export interface VisualReveal {
  correct: boolean
  error?: number
  answer: unknown
  reveal: { text: string; data: unknown }
  source: { kind: 'data'; file: string } | { kind: 'pin'; page: number; quote: string } | { kind: 'illus' }
  revealedAt: string
}

export interface VisualBet {
  questionId: string
  kind: VisualAnswerKind
  question: string
  guess: VisualGuess
  betAt: string
  revealed: VisualReveal
}

export interface Visual {
  id: string
  topicId: string
  itemId: string
  version: number
  previous: number | null
  title: string
  /** The page as it runs: the GET's loop-guarded copy, written into the frame */
  html: string
  /** The page as the model wrote it (the store's copy): a runtime error's line and column are its coordinates, so the desktop cuts the code frame from here and never from `html`, whose loops carry the guard's calls and whose scripts start with padding. Absent from an older service's answer */
  source?: string
  files: Record<string, VisualFile>
  questions: VisualQuestion[]
  bets: Record<string, VisualBet>
  author: 'ai'
  threadId: string | null
  runId: string | null
  createdAt: string
  updatedAt: string
}

export interface VisualSummary {
  itemId: string
  version: number
  title: string
  updatedAt: string
}

export interface VisualLook {
  version: number
  png: Uint8Array | null
  width: number
  height: number
  report: Record<string, unknown>
  updatedAt: string
}

export interface VisualOpen { run: boolean; hung: boolean; first: boolean }
