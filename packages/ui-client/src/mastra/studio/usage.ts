/**
 * [INPUT]: LumenApi.recordUsage, the document's visibility, React effects
 * [OUTPUT]: useUsage: records `open` once per foreground session (the app opened with a topic, or came back to the front) and returns `act`, which records `first_action` once per open;
 *           openedAt, when the current open was recorded (ms), so the shell can tell a message sent after it from history
 * [POS]: H7's two recording points on the desktop. The shell calls `act` from the person's own moves (a question from the reading, a half-step, a sent message, a widget control, a board stroke);
 *        what is recorded is kind and topic only. Nothing reads it back in the product
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { useCallback, useEffect, useMemo, useRef } from 'react'
import type { LumenApi } from '../data/client.ts'

export function useUsage(api: LumenApi, topicId: string | null) {
  const state = useRef<{ open: boolean; acted: boolean; openedAt: number }>({ open: false, acted: false, openedAt: Infinity })
  const topic = useRef(topicId)
  topic.current = topicId
  useEffect(() => {
    const open = () => {
      const id = topic.current
      if (!id || state.current.open || document.visibilityState !== 'visible') return
      state.current = { open: true, acted: false, openedAt: Date.now() }
      void api.recordUsage('open', id)
    }
    const onVisibility = () => { if (document.visibilityState === 'hidden') state.current.open = false; else open() }
    open()
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [api, topicId])
  const act = useCallback(() => {
    const id = topic.current
    if (!id || !state.current.open || state.current.acted) return
    state.current.acted = true
    void api.recordUsage('first_action', id)
  }, [api])
  return useMemo(() => ({ act, openedAt: () => state.current.openedAt }), [act])
}
