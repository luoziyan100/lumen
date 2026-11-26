/**
 * [INPUT]: LumenApi.recordUsage, the document's visibility and the window's focus, React effects
 * [OUTPUT]: RETURN_AFTER_MS; createOpenTracker: the open/first_action rules over an injected clock, visibility and recorder; useUsage: wires the tracker to the document and the window and returns `act`
 *           (records `first_action` once per open) and openedAt (ms of the current open, so the shell can tell a message sent after it from history)
 * [POS]: H7's two recording points on the desktop. An open is recorded when the app starts with a topic, when the document comes back from hidden, and when the window gets focus back after
 *        losing it (blur or hidden) for at least RETURN_AFTER_MS: the desktop app stays visible behind other windows, so cmd-tab and the Dock only move focus, and a short switch is not a new open.
 *        Recording an open clears the time away, so a long absence that ends with both visible and focus counts once. The shell calls `act` from the person's own moves
 *        (a question from the reading, a half-step, a sent message, a widget control, a board stroke); what is recorded is kind and topic only. Nothing reads it back in the product
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { useCallback, useEffect, useMemo, useRef } from 'react'
import type { LumenApi, UsageKind } from '../data/client.ts'

export const RETURN_AFTER_MS = 5 * 60_000

export function createOpenTracker(clock: () => number, visible: () => boolean, record: (kind: UsageKind) => void) {
  let open = false, acted = false, openedAt = Infinity, awaySince: number | null = null
  const start = () => {
    if (open || !visible()) return
    open = true; acted = false; openedAt = clock(); awaySince = null
    record('open')
  }
  const leave = () => { if (awaySince === null) awaySince = clock() }
  return {
    start,
    blur: leave,
    hidden() { leave(); open = false },
    visible: start,
    focus() {
      if (awaySince !== null && clock() - awaySince >= RETURN_AFTER_MS) open = false
      awaySince = null
      start()
    },
    act() {
      if (!open || acted) return
      acted = true
      record('first_action')
    },
    openedAt: () => openedAt,
  }
}

export function useUsage(api: LumenApi, topicId: string | null) {
  const topic = useRef(topicId)
  topic.current = topicId
  const tracker = useMemo(() => createOpenTracker(Date.now, () => document.visibilityState === 'visible', kind => { if (topic.current) void api.recordUsage(kind, topic.current) }), [api])
  useEffect(() => {
    if (topicId) tracker.start()
  }, [tracker, topicId])
  useEffect(() => {
    const onVisibility = () => { if (document.visibilityState === 'hidden') tracker.hidden(); else if (topic.current) tracker.visible() }
    const onBlur = () => tracker.blur()
    const onFocus = () => { if (topic.current) tracker.focus() }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('blur', onBlur)
    window.addEventListener('focus', onFocus)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('focus', onFocus)
    }
  }, [tracker])
  const act = useCallback(() => { if (topic.current) tracker.act() }, [tracker])
  return useMemo(() => ({ act, openedAt: tracker.openedAt }), [act, tracker])
}
