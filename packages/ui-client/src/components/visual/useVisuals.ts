/**
 * [INPUT]: the visual routes of mastra/data/visuals.ts; feed's messageRole (only the current turn's writes count); the refresh signal (completed visual_write calls plus topic activity) and the running state
 * [OUTPUT]: useVisuals: the topic's visual list (which materials have one), the shown paper's visual by ETag, errors, refresh and rollback; visualSignal (completed visual_write call ids);
 *           latestVisualWrite (the current turn's latest completed visual_write and its material, so the centre follows what the AI just made)
 * [POS]: the Visuals view's data. Refresh rides the conversation's visual_write completions plus a 5-second list/ETag fallback only while the topic runs — the reading's rule, no new protocol
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { MastraDBMessage } from '@mastra/client-js'
import type { LumenApi } from '../../mastra/data/client.ts'
import { messageRole } from '../../mastra/data/feed.ts'
import { rollbackVisual, visualList, visualVersion, type Visual, type VisualSummary } from '../../mastra/data/visuals.ts'

const WRITE = 'visual_write'
const failed = (result: unknown) => !!result && typeof result === 'object' && 'error' in result && !!(result as { error?: unknown }).error

export function visualSignal(messages: MastraDBMessage[]): string {
  const done: string[] = []
  for (const message of messages) for (const part of message.content.parts)
    if (part.type === 'tool-invocation' && part.toolInvocation.toolName === WRITE && 'result' in part.toolInvocation && !failed(part.toolInvocation.result)) done.push(part.toolInvocation.toolCallId)
  return done.join(',')
}

export function latestVisualWrite(messages: MastraDBMessage[]): { callId: string; itemId: string } | null {
  let turn = messages.length
  while (turn > 0 && messageRole(messages[turn - 1]!) !== 'user') turn--
  let latest: { callId: string; itemId: string } | null = null
  for (const message of messages.slice(turn)) for (const part of message.content.parts) {
    if (part.type !== 'tool-invocation' || part.toolInvocation.toolName !== WRITE || !('result' in part.toolInvocation) || failed(part.toolInvocation.result)) continue
    const itemId = (part.toolInvocation.args as { itemId?: unknown } | undefined)?.itemId
    if (typeof itemId === 'string' && itemId) latest = { callId: part.toolInvocation.toolCallId, itemId }
  }
  return latest
}

export interface VisualsState {
  items: VisualSummary[]
  visual: Visual | null
  loaded: boolean
  error: string
  refresh: () => void
  rollback: () => Promise<string | null>
}

export function useVisuals(api: LumenApi, topicId: string | null, itemId: string | null, signal: string, live: boolean): VisualsState {
  const [list, setList] = useState<{ topicId: string | null; items: VisualSummary[] }>({ topicId: null, items: [] })
  const [visual, setVisual] = useState<Visual | null>(null), [error, setError] = useState(''), [tick, setTick] = useState(0)
  const etag = useRef<{ item: string; etag: string | null } | null>(null)
  const items = list.topicId === topicId ? list.items : []
  useEffect(() => { setVisual(null); setError(''); etag.current = null }, [api, topicId])

  useEffect(() => {
    if (!topicId) return
    let active = true
    const load = () => void visualList(api, topicId).then(result => { if (active) { setList({ topicId, items: result }); setError('') } })
      .catch(failure => { if (active) setError(failure instanceof Error ? failure.message : String(failure)) })
    load()
    const timer = live ? window.setInterval(load, 5000) : undefined
    return () => { active = false; if (timer !== undefined) clearInterval(timer) }
  }, [api, topicId, signal, tick, live])

  const stamp = items.find(item => item.itemId === itemId)
  const key = stamp ? `${stamp.version}|${stamp.updatedAt}` : ''
  useEffect(() => {
    if (!topicId || !itemId || !key) { setVisual(null); etag.current = null; return }
    let active = true
    const previous = etag.current?.item === itemId ? etag.current.etag : null
    void visualVersion(api, topicId, itemId, previous).then(result => {
      if (!active) return
      etag.current = { item: itemId, etag: result.etag }
      if (result.missing) setVisual(null)
      else if (result.visual) setVisual(result.visual)
      setError('')
    }).catch(failure => { if (active) setError(failure instanceof Error ? failure.message : String(failure)) })
    return () => { active = false }
  }, [api, topicId, itemId, key, signal, tick])

  const rollback = useCallback(async () => {
    if (!topicId || !itemId) return null
    try { await rollbackVisual(api, topicId, itemId); setTick(value => value + 1); return null } catch (failure) { return failure instanceof Error ? failure.message : String(failure) }
  }, [api, topicId, itemId])

  return { items, visual: visual?.itemId === itemId ? visual : null, loaded: list.topicId === topicId && topicId !== null, error, refresh: () => setTick(value => value + 1), rollback }
}
