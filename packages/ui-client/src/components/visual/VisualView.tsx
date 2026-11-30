/**
 * [INPUT]: frame.ts (receiver url, page document, theme css), the visual routes of mastra/data/visuals.ts (bets and looks), useVisuals' state, Kumo Button and Switch, the studio's DeskObject (the lamp),
 *          Tauri's visual_snapshot command (src-tauri/src/visual.rs), i18n `studio.visual`; the page talks through the kit's lumen:* messages (public/visual-kit/stage.js)
 * [OUTPUT]: VisualView: the centre's Visuals view. No visual for the shown paper → the lamp alone (role=img, the name for screen readers only). Otherwise a slim bar (依据 switch, 回到上一版 when
 *           there is one) over the page's sandboxed iframe, which fills the stage; one quiet failure line with 「请 AI 修正」 when the page throws or never finishes drawing
 * [POS]: the host side of the stage, the Lumen twin of the stage's host.js: the only judge-keeper and state-keeper of a visual page. It sends the page its document (diagnostics, import map,
 *        theme, kit css) through the receiver, answers hello with saved state, bets, theme, the 依据 switch, the data files and whether to audit; persists page state per visual version in localStorage;
 *        sends a bet to the service and hands the reveal back; lands 原文 through the reading's split reader; follows the app's light/dark. Each version is audited once per app: init asks the
 *        page for the kit self-check (public/visual-kit/audit.js) until a look is posted, and the look carries the on-screen PNG when the iframe is fully in view inside the Tauri shell (else none),
 *        the kit's report and the diagnostics it saw, for visual_look. A page that never finishes drawing is looked at too: the report is { failed, errors: [the first diagnostic] }, so
 *        visual_look tells the model its page is broken instead of that the view is closed. Messages are taken
 *        only from its own iframe. A new version or a theme change mounts a fresh document; nothing runs twice in one document
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { useEffect, useRef, useState } from 'react'
import { Button } from '@cloudflare/kumo/components/button'
import { Switch } from '@cloudflare/kumo/components/switch'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { useT } from '../../i18n/index.ts'
import { MODEL_TEXT } from '../../i18n/locales/model.ts'
import type { LumenApi } from '../../mastra/data/client.ts'
import { placeBet, postVisualLook, type Visual, type VisualBet } from '../../mastra/data/visuals.ts'
import { DeskObject } from '../../mastra/studio/objects/DeskObject'
import { pageDocument, receiverUrl, visualOrigin, visualThemeCss, type VisualTheme } from './frame.ts'
import type { VisualsState } from './useVisuals.ts'
import './visual.css'

const BASIS_KEY = 'lumen.visual.basis'
const RENDER_MS = 15_000, SETTLE_MS = 900

const stateKey = (visual: Visual) => `lumen.visual.state:${visual.id}:${visual.version}`
const auditKey = (visual: Visual) => `lumen.visual.audited:${visual.id}:${visual.version}`
function audited(visual: Visual) {
  try { return localStorage.getItem(auditKey(visual)) === '1' } catch { return false }
}
function markAudited(visual: Visual) {
  try { localStorage.setItem(auditKey(visual), '1') } catch { }
}
function loadState(visual: Visual): Record<string, unknown> {
  try { return JSON.parse(localStorage.getItem(stateKey(visual)) ?? '{}') as Record<string, unknown> } catch { return {} }
}
function saveState(visual: Visual, state: unknown) {
  try { localStorage.setItem(stateKey(visual), JSON.stringify(state ?? {})) } catch { }
}

function useScheme(): VisualTheme {
  const read = (): VisualTheme => document.documentElement.style.colorScheme === 'dark' ? 'dark' : 'light'
  const [scheme, setScheme] = useState<VisualTheme>(read)
  useEffect(() => {
    const observer = new MutationObserver(() => setScheme(read()))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] })
    return () => observer.disconnect()
  }, [])
  return scheme
}

async function snapshot(frame: HTMLIFrameElement): Promise<string | null> {
  if (!isTauri()) return null
  const rect = frame.getBoundingClientRect()
  if (rect.left < 0 || rect.top < 0 || rect.right > window.innerWidth || rect.bottom > window.innerHeight || rect.width < 1 || rect.height < 1) return null
  const png = await invoke<string>('visual_snapshot', { x: rect.left, y: rect.top, width: rect.width, height: rect.height }).catch(() => null)
  return png ? `data:image/png;base64,${png}` : null
}

function Stage({ api, topicId, visual, theme, basis, onOpenSource, onFailed }: {
  api: LumenApi; topicId: string; visual: Visual; theme: VisualTheme; basis: boolean
  onOpenSource: (itemId: string, page?: number) => void
  onFailed: (message: string | null) => void
}) {
  const S = useT().studio.visual
  const frame = useRef<HTMLIFrameElement>(null)
  const bets = useRef<Record<string, VisualBet>>(visual.bets)
  const basisRef = useRef(basis), jump = useRef(onOpenSource), shown = useRef(visual)
  basisRef.current = basis; jump.current = onOpenSource; shown.current = visual

  useEffect(() => { frame.current?.contentWindow?.postMessage({ type: 'lumen:basis', on: basis }, '*') }, [basis])

  useEffect(() => {
    const visual = shown.current, origin = visualOrigin(), diagnostics: string[] = []
    let looked = false, rendered = false
    const audit = !audited(visual)
    const post = (type: string, body: Record<string, unknown> = {}) => frame.current?.contentWindow?.postMessage({ type, ...body }, '*')
    const stall = window.setTimeout(() => {
      if (rendered) return
      const reason = diagnostics[0] ?? 'stage.rendered() was never called'
      onFailed(reason)
      void look({ failed: true, errors: [reason], warnings: [] })
    }, RENDER_MS)
    onFailed(null)
    async function look(report: Record<string, unknown>) {
      if (!audit || looked || !frame.current) return
      looked = true
      await new Promise(resolve => setTimeout(resolve, SETTLE_MS))
      const target = frame.current
      if (!target) return
      const rect = target.getBoundingClientRect()
      const png = await snapshot(target)
      await postVisualLook(api, topicId, visual.itemId, { version: visual.version, png, width: Math.round(rect.width), height: Math.round(rect.height),
        report: { ...report, diagnostics, theme } }).then(() => markAudited(visual), () => {})
    }
    async function onMessage(event: MessageEvent) {
      if (!frame.current || event.source !== frame.current.contentWindow) return
      const data = (event.data ?? {}) as Record<string, unknown>
      const type = typeof data.type === 'string' ? data.type : ''
      if (type === 'lumen-visual:receiver') post('lumen-visual:page', { html: pageDocument(visual.html, { origin, theme }) })
      else if (type === 'lumen:hello') post('lumen:init', { state: loadState(visual), predictions: bets.current, theme, css: visualThemeCss(theme), basis: basisRef.current, files: visual.files, audit })
      else if (type === 'lumen:state') saveState(visual, data.state)
      else if (type === 'lumen:goto') jump.current(visual.itemId, typeof data.page === 'number' ? data.page : undefined)
      else if (type === 'lumen:diag') {
        const line = `${String(data.kind)}: ${String(data.message ?? '')}${data.source ? ` (${String(data.source)})` : ''}`
        if (data.kind !== 'request') diagnostics.push(line.slice(0, 400))
        if (data.kind === 'error') onFailed(line.slice(0, 400))
      } else if (type === 'lumen:rendered') {
        rendered = true
        if (data.report && typeof data.report === 'object') void look(data.report as Record<string, unknown>)
      } else if (type === 'lumen:bet') {
        const id = String(data.id ?? '')
        try {
          const verdict = await placeBet(api, topicId, visual.itemId, { version: visual.version, questionId: id, question: String(data.question ?? ''), kind: data.kind as VisualBet['kind'], guess: data.guess as VisualBet['guess'] })
          bets.current = { ...bets.current, [id]: verdict }
          post('lumen:revealed', { id, ...verdict.revealed, guess: verdict.guess })
        } catch (failure) { post('lumen:error', { id, message: failure instanceof Error ? failure.message : String(failure) }) }
      }
    }
    window.addEventListener('message', onMessage)
    return () => { window.removeEventListener('message', onMessage); clearTimeout(stall) }
  }, [api, topicId, visual.id, visual.version, theme, onFailed])

  return <iframe ref={frame} className="visual-frame" title={S.frame(visual.title)} sandbox="allow-scripts" src={receiverUrl()} />
}

export function VisualView({ api, topicId, state, onOpenSource, onSay }: {
  api: LumenApi
  topicId: string
  state: VisualsState
  onOpenSource: (itemId: string, page?: number) => void
  onSay: (text: string) => Promise<string | null>
}) {
  const S = useT().studio.visual
  const theme = useScheme()
  const [basis, setBasis] = useState(() => { try { return localStorage.getItem(BASIS_KEY) === 'on' } catch { return false } })
  const [failure, setFailure] = useState<string | null>(null), [note, setNote] = useState('')
  const visual = state.visual
  const onFailed = useRef((message: string | null) => setFailure(message)).current
  if (!visual) return <div className="studio-later" role="img" aria-label={S.empty}><DeskObject slot="visual" className="studio-later-object" /></div>
  function flipBasis(on: boolean) {
    setBasis(on)
    try { localStorage.setItem(BASIS_KEY, on ? 'on' : 'off') } catch { }
  }
  async function fix() {
    if (!visual || failure === null) return
    setNote((await onSay(MODEL_TEXT.visualFix(visual.title, visual.version, failure, visual.itemId))) ?? '')
  }
  return <div className="visual-view" data-theme-scheme={theme}>
    <div className="visual-bar">
      <span className="visual-bar-title" title={visual.title}>{visual.title}</span>
      <span className="visual-bar-tools">
        <span title={S.basisHint}><Switch size="sm" label={S.basis} checked={basis} onCheckedChange={flipBasis} /></span>
        {visual.previous !== null && <Button variant="ghost" size="sm" title={S.rollbackHint} onClick={() => void state.rollback().then(message => setNote(message ?? ''))}>{S.rollback}</Button>}
      </span>
    </div>
    <Stage key={`${visual.id}:${visual.version}:${theme}`} api={api} topicId={topicId} visual={visual} theme={theme} basis={basis} onOpenSource={onOpenSource} onFailed={onFailed} />
    {failure !== null && <div className="visual-failed" role="status" title={failure}>
      <span>{S.failed}</span>
      <Button variant="secondary" size="sm" onClick={() => void fix()}>{S.fix}</Button>
    </div>}
    {(note || state.error) && <p className="mw-error studio-note visual-note" role="alert">{note || state.error}</p>}
  </div>
}
