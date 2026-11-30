/**
 * [INPUT]: LumenApi's authenticated request and headers (client.ts); the catalog's requestFailed text (i18n); the visual shapes of mastra-service studio/visual-types.ts
 * [OUTPUT]: the visual routes as functions over one LumenApi: visualList (which materials have a visual; an older service reads as none), visualVersion (one visual by ETag:
 *           unchanged answers visual=null, none yet answers missing), placeBet (the verdict and reveal of one guess), rollbackVisual, postVisualLook (the app's PNG and self-check report),
 *           openVisual / visualOpened (the breaker: ask before running a version, an older service answers run, a version the service no longer shows (409) answers do-not-run
 *           and not hung, so the host refetches instead of running a stale page; clear the mark once the page answered);
 *           re-exports Visual, VisualBet, VisualOpen, VisualSummary
 * [POS]: the visual's part of the data layer, kept beside client.ts instead of inside it so the visual work adds a file. The person never writes a visual: bets, rollback, looks and the breaker's marks only
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import type { Visual, VisualBet, VisualGuess, VisualOpen, VisualSummary } from '../../../../mastra-service/src/studio/visual-types.ts'
import { t } from '../../i18n/index.ts'
import { RequestError, type LumenApi } from './client.ts'

export type { Visual, VisualBet, VisualGuess, VisualOpen, VisualSummary } from '../../../../mastra-service/src/studio/visual-types.ts'

const path = (topicId: string, itemId?: string) => `/lumen/topics/${encodeURIComponent(topicId)}/visuals${itemId ? `/${encodeURIComponent(itemId)}` : ''}`

export async function visualList(api: LumenApi, topicId: string): Promise<VisualSummary[]> {
  try { return (await api.request<{ items: VisualSummary[] }>(path(topicId))).items }
  catch (error) { if (error instanceof RequestError && error.routeMissing) return []; throw error }
}

export async function visualVersion(api: LumenApi, topicId: string, itemId: string, etag?: string | null): Promise<{ visual: Visual | null; etag: string | null; missing: boolean }> {
  const response = await fetch(`${api.connection.baseUrl}${path(topicId, itemId)}`, { headers: { ...api.headers(), ...(etag ? { 'If-None-Match': etag } : {}) } })
  if (response.status === 304) return { visual: null, etag: etag ?? null, missing: false }
  if (response.status === 404 || response.status === 405) return { visual: null, etag: null, missing: true }
  if (!response.ok) throw new RequestError(t().data.requestFailed(response.status), response.status)
  return { visual: await response.json() as Visual, etag: response.headers.get('ETag'), missing: false }
}

export function placeBet(api: LumenApi, topicId: string, itemId: string, body: { version: number; questionId: string; question: string; kind: VisualBet['kind']; guess: VisualGuess }) {
  return api.request<VisualBet>(`${path(topicId, itemId)}/bets`, 'POST', body)
}

export function rollbackVisual(api: LumenApi, topicId: string, itemId: string) {
  return api.request<{ version: number }>(`${path(topicId, itemId)}/rollback`, 'POST')
}

export function postVisualLook(api: LumenApi, topicId: string, itemId: string, body: { version: number; png: string | null; width: number; height: number; report: Record<string, unknown> }) {
  return api.request<void>(`${path(topicId, itemId)}/look`, 'POST', body)
}

export async function openVisual(api: LumenApi, topicId: string, itemId: string, body: { version: number; force?: boolean }): Promise<VisualOpen> {
  try { return await api.request<VisualOpen>(`${path(topicId, itemId)}/open`, 'POST', body) }
  catch (error) {
    if (error instanceof RequestError && error.routeMissing) return { run: true, hung: false, first: false }
    if (error instanceof RequestError && error.status === 409) return { run: false, hung: false, first: false }
    throw error
  }
}

export function visualOpened(api: LumenApi, topicId: string, itemId: string, version: number) {
  return api.request<void>(`${path(topicId, itemId)}/opened`, 'POST', { version })
}
