/**
 * [INPUT]: frame.ts (receiver url, page document, theme css), the visual routes of mastra/data/visuals.ts (bets and looks), useVisuals' state, Kumo Button and Switch, the studio's DeskObject (the lamp) and useSpriteRoom (mastra/studio/sprite-room.ts, the sprite's figure box from StudioApp),
 *          the shell's visualSnapshot (shell/desktop.ts → electron/visual.ts), i18n `studio.visual` and MODEL_TEXT (visualFix, visualHung), components/codeFrame.ts (pageErrorText, codeFrame); the page talks through the kit's lumen:* messages (public/visual-kit/stage.js)
 * [OUTPUT]: VisualView: the centre's Visuals view. No visual for the shown paper → the lamp alone (role=img, the name for screen readers only). Otherwise a slim bar (依据 switch, 回到上一版 when
 *           there is one) over the page's sandboxed iframe, which fills the stage; the whole column gives way to the floating sprite by the Reading view's rule (padding on the figure's side, the page never narrower than 360px; a style change only, so the page neither reloads nor loses its state); one quiet failure line with 「请 AI 修正」 when the page throws or never finishes drawing;
 *           in place of the page, one line 「这一版卡住了」 with 回到上一版 (when there is one), 请 AI 修正 and 仍然打开 when the breaker says the version hung.
 *           A diagnostic's text is one shape everywhere it goes (failure line, fix request, look): an error in the page's own script names its place and shows the lines around it, cut from the page as the model wrote it (`source`), with the stack after it;
 *           a loop the guard broke off already names its line and column, so only the code there is added. The first error of a stage stays the failure line, the fix request and the 15-second failure look (a later error, loop or not, or a prior console.error,
 *           changes none of them, as widget/WidgetFrame keeps the first; 2026-11-30), switching version clears stale failure/note even when returning to a hung version, and a stage's diagnostics stop at 30, so a page throwing in every frame fills neither the look's report nor the redraws
 * [POS]: the host side of the stage, the Lumen twin of the stage's host.js: the only judge-keeper and state-keeper of a visual page. It sends the page its document (diagnostics, import map,
 *        theme, kit css) through the receiver, answers hello with saved state, bets, theme, the 依据 switch, the data files and whether to audit; persists page state per visual version in localStorage;
 *        sends a bet to the service and hands the reveal back; lands 原文 through the reading's split reader; follows the app's light/dark. Each version is audited once per app: init asks the
 *        page for the kit self-check (public/visual-kit/audit.js) until a look is posted, and the look carries the on-screen PNG when the iframe is fully in view inside the desktop shell (else none),
 *        the kit's report and the diagnostics it saw, for visual_look. A page that never finishes drawing is looked at too: the report is { failed, errors: [the first diagnostic] }, so
 *        visual_look tells the model its page is broken instead of that the view is closed. The 15 seconds count only while the window is visible: a hidden or occluded WebView stops
 *        requestAnimationFrame, so the kit's rendered() waits, and a deadline that falls while document.hidden starts a fresh 15 seconds at the next visibilitychange instead of
 *        telling the model a working page is broken (GLM's bb run, 2026-11-30: three such false failures behind another window). A loop the service's guard breaks off (lumen:diag with source loop, the reason naming the line
 *        of the original page) is looked at at once, audited version or not, before or after drawing, once per document; a failure look still goes out without a PNG when the
 *        person left the view before the snapshot. Messages are taken
 *        only from its own iframe. A new version mounts a fresh document; nothing runs twice in one document. Each Stage draws its visual origin once (in the shell a fresh lumenvisual host,
 *        so each document has its own renderer) and uses it for the iframe and the page's import map. A light/dark change does not remount: it posts lumen:theme with the new
 *        variables, the page keeps its state and the kit's theme listeners (scene3d, a page's own canvas) repaint.
 *        The breaker: before the page document is sent, the service marks the version opening (POST …/open, all breaker calls in one serial chain so a remount cannot reorder them);
 *        the mark goes when the page answers (rendered or any look) or the stage unmounts. A frozen or killed app never clears it, so the next open answers hung: the page is not run,
 *        the line shows, and the open that found the hang posts one look { failed, hung, errors: [visualHung] }. 仍然打开 forces this version for this view; a hang after that is caught again.
 *        The mark lives in the service, not in the WebView's storage, so it survives a renderer that froze before it could write and a change of shell. A version the service no longer
 *        shows (409 on open) is never run: the stage asks useVisuals to refetch, so a stale hung page cannot freeze the app again (found in the packaged app, 2026-11-30)
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { useEffect, useRef, useState } from 'react'
import { Button } from '@cloudflare/kumo/components/button'
import { Switch } from '@cloudflare/kumo/components/switch'
import { useT } from '../../i18n/index.ts'
import { MODEL_TEXT } from '../../i18n/locales/model.ts'
import { desktop } from '../../shell/desktop.ts'
import type { LumenApi } from '../../mastra/data/client.ts'
import { openVisual, placeBet, postVisualLook, visualOpened, type Visual, type VisualBet, type VisualOpen } from '../../mastra/data/visuals.ts'
import { DeskObject } from '../../mastra/studio/objects/DeskObject'
import type { SpriteBox } from '../../mastra/studio/Sprite'
import { useSpriteRoom } from '../../mastra/studio/sprite-room.ts'
import { codeFrame, pageErrorText } from '../codeFrame.ts'
import { pageDocument, receiverUrl, visualOrigin, visualThemeCss, type VisualTheme } from './frame.ts'
import type { VisualsState } from './useVisuals.ts'
import './visual.css'

const BASIS_KEY = 'lumen.visual.basis'
const RENDER_MS = 15_000, SETTLE_MS = 900
/** One stage keeps this many diagnostics: a page throwing in every animation frame would otherwise fill the look's report and redraw the failure line sixty times a second */
const MAX_DIAGNOSTICS = 30
const LOOP_PLACE = /第 (\d+) 行第 (\d+) 列/

/** One diagnostic as the model reads it back (failure line, fix request, look): the page's own error gets its place and the lines around it in the page as the model wrote it, then the stack (400); a loop the guard broke off already names its line and column, so only the code there is added; any other diagnostic reads as before */
function diagnosticText(data: Record<string, unknown>, page: string): string {
  const kind = String(data.kind), message = String(data.message ?? ''), source = String(data.source ?? ''), stack = String(data.stack ?? '')
  const line = Number(data.line) || 0, column = Number(data.column) || 0
  if (kind === 'error' && data.own === true && line > 0) return pageErrorText({ message, line, column }, page) + (stack ? `\n${stack.slice(0, 400)}` : '')
  const loop = kind === 'error' && source === 'loop' ? LOOP_PLACE.exec(message) : null
  if (loop) return `${message}\n${codeFrame(page, Number(loop[1]), Number(loop[2]))}`
  return `${kind}: ${message}${source ? ` (${source})` : ''}${stack ? ` ${stack}` : ''}`.slice(0, 400)
}

const stateKey = (visual: Visual) => `lumen.visual.state:${visual.id}:${visual.version}`
const auditKey = (visual: Visual) => `lumen.visual.audited:${visual.id}:${visual.version}`
let breaker: Promise<unknown> = Promise.resolve()
function serial<T>(task: () => Promise<T>): Promise<T> {
  const next = breaker.then(task, task)
  breaker = next.catch(() => {})
  return next
}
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
  const shell = desktop()
  if (!shell) return null
  const rect = frame.getBoundingClientRect()
  if (rect.left < 0 || rect.top < 0 || rect.right > window.innerWidth || rect.bottom > window.innerHeight || rect.width < 1 || rect.height < 1) return null
  const png = await shell.visualSnapshot({ x: rect.left, y: rect.top, width: rect.width, height: rect.height }).catch(() => null)
  return png ? `data:image/png;base64,${png}` : null
}

function Stage({ api, topicId, visual, theme, basis, force, onOpenSource, onFailed, onHung, onStale }: {
  api: LumenApi; topicId: string; visual: Visual; theme: VisualTheme; basis: boolean; force: boolean
  onOpenSource: (itemId: string, page?: number) => void
  onFailed: (message: string | null) => void
  onHung: (key: string) => void
  onStale: () => void
}) {
  const S = useT().studio.visual
  const [origin] = useState(visualOrigin)
  const frame = useRef<HTMLIFrameElement>(null)
  const bets = useRef<Record<string, VisualBet>>(visual.bets)
  const basisRef = useRef(basis), themeRef = useRef(theme), jump = useRef(onOpenSource), stale = useRef(onStale), shown = useRef(visual)
  basisRef.current = basis; themeRef.current = theme; jump.current = onOpenSource; stale.current = onStale; shown.current = visual

  useEffect(() => { frame.current?.contentWindow?.postMessage({ type: 'lumen:basis', on: basis }, '*') }, [basis])
  useEffect(() => { frame.current?.contentWindow?.postMessage({ type: 'lumen:theme', theme, css: visualThemeCss(theme) }, '*') }, [theme])

  useEffect(() => {
    const visual = shown.current, diagnostics: string[] = []
    let looked = false, rendered = false, broke = false, cleared = false, firstError: string | null = null
    const gate: Promise<VisualOpen> = serial(() => openVisual(api, topicId, visual.itemId, { version: visual.version, force }))
      .catch(() => ({ run: true, hung: false, first: false }))
    void gate.then(open => {
      if (open.run) return
      clearTimeout(stall)
      if (!open.hung) { stale.current(); return }
      onHung(`${visual.id}:${visual.version}`)
      if (open.first) void postVisualLook(api, topicId, visual.itemId, { version: visual.version, png: null, width: 1, height: 1,
        report: { failed: true, hung: true, errors: [MODEL_TEXT.visualHung], warnings: [], theme: themeRef.current } }).catch(() => {})
    })
    const clear = () => {
      if (cleared) return
      cleared = true
      void serial(async () => { if ((await gate).run) await visualOpened(api, topicId, visual.itemId, visual.version) }).catch(() => {})
    }
    const audit = !audited(visual)
    const post = (type: string, body: Record<string, unknown> = {}) => frame.current?.contentWindow?.postMessage({ type, ...body }, '*')
    let stall = 0
    const arm = () => {
      stall = window.setTimeout(() => {
        if (rendered) return
        if (document.hidden) { document.addEventListener('visibilitychange', arm, { once: true }); return }
        const reason = firstError ?? diagnostics[0] ?? 'stage.rendered() was never called'
        if (firstError === null) { firstError = reason; onFailed(reason) }
        void look({ failed: true, errors: [reason], warnings: [] })
      }, RENDER_MS)
    }
    arm()
    onFailed(null)
    function broken(reason: string) {
      if (broke) return
      broke = rendered = looked = true
      if (firstError === null) { firstError = reason; onFailed(reason) }
      void send({ failed: true, errors: [reason], warnings: [] })
    }
    async function look(report: Record<string, unknown>) {
      if (!audit || looked || !frame.current) return
      looked = true
      await send(report)
    }
    async function send(report: Record<string, unknown>) {
      clear()
      const first = frame.current?.getBoundingClientRect()
      await new Promise(resolve => setTimeout(resolve, SETTLE_MS))
      const target = frame.current
      if (!target && !report.failed) return
      const rect = target?.getBoundingClientRect() ?? first
      const png = target ? await snapshot(target) : null
      await postVisualLook(api, topicId, visual.itemId, { version: visual.version, png, width: Math.max(1, Math.round(rect?.width ?? 1)), height: Math.max(1, Math.round(rect?.height ?? 1)),
        report: { ...report, diagnostics, theme: themeRef.current } }).then(() => markAudited(visual), () => {})
    }
    async function onMessage(event: MessageEvent) {
      if (!frame.current || event.source !== frame.current.contentWindow) return
      const data = (event.data ?? {}) as Record<string, unknown>
      const type = typeof data.type === 'string' ? data.type : ''
      if (type === 'lumen-visual:receiver') void gate.then(open => { if (open.run) post('lumen-visual:page', { html: pageDocument(visual.html, { origin, theme: themeRef.current }) }) })
      else if (type === 'lumen:hello') post('lumen:init', { state: loadState(visual), predictions: bets.current, theme: themeRef.current, css: visualThemeCss(themeRef.current), basis: basisRef.current, files: visual.files, audit })
      else if (type === 'lumen:state') saveState(visual, data.state)
      else if (type === 'lumen:goto') jump.current(visual.itemId, typeof data.page === 'number' ? data.page : undefined)
      else if (type === 'lumen:diag') {
        const text = diagnosticText(data, visual.source ?? '')
        // The first error of a stage is the one the person and the model read; later ones (a cascade, a throw in every frame) only fill the log, up to its cap
        if (data.kind !== 'request' && diagnostics.length < MAX_DIAGNOSTICS) diagnostics.push(text)
        if (data.kind === 'error' && data.source === 'loop') broken(text)
        else if (data.kind === 'error' && firstError === null) { firstError = text; onFailed(text) }
      } else if (type === 'lumen:rendered') {
        rendered = true
        clear()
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
    return () => { window.removeEventListener('message', onMessage); document.removeEventListener('visibilitychange', arm); clearTimeout(stall); clear() }
  }, [api, topicId, visual.id, visual.version, force, onFailed, onHung, origin])

  return <iframe ref={frame} className="visual-frame" title={S.frame(visual.title)} sandbox="allow-scripts" src={receiverUrl(origin)} />
}

export function VisualView({ api, topicId, state, sprite, onOpenSource, onSay }: {
  api: LumenApi
  topicId: string
  state: VisualsState
  sprite: SpriteBox | null
  onOpenSource: (itemId: string, page?: number) => void
  onSay: (text: string) => Promise<string | null>
}) {
  const S = useT().studio.visual
  const theme = useScheme()
  const [basis, setBasis] = useState(() => { try { return localStorage.getItem(BASIS_KEY) === 'on' } catch { return false } })
  const [failure, setFailure] = useState<string | null>(null), [note, setNote] = useState('')
  const visual = state.visual
  const onFailed = useRef((message: string | null) => setFailure(message)).current
  const [hung, setHung] = useState<string | null>(null), [forced, setForced] = useState<string | null>(null)
  const key = visual ? `${visual.id}:${visual.version}` : ''
  const onHung = useRef((which: string) => setHung(which)).current
  useEffect(() => { setFailure(null); setNote('') }, [key])
  const [view, setView] = useState<HTMLDivElement | null>(null)
  const pad = useSpriteRoom(view, sprite)
  if (!visual) return <div className="studio-later" role="img" aria-label={S.empty}><DeskObject slot="visual" className="studio-later-object" /></div>
  function flipBasis(on: boolean) {
    setBasis(on)
    try { localStorage.setItem(BASIS_KEY, on ? 'on' : 'off') } catch { }
  }
  async function fix() {
    if (!visual || failure === null) return
    setNote((await onSay(MODEL_TEXT.visualFix(visual.title, visual.version, failure, visual.itemId))) ?? '')
  }
  return <div ref={setView} className="visual-view" data-theme-scheme={theme} style={{ paddingInlineStart: pad.start, paddingInlineEnd: pad.end }}>
    <div className="visual-bar">
      <span className="visual-bar-title" title={visual.title}>{visual.title}</span>
      <span className="visual-bar-tools">
        <span title={S.basisHint}><Switch size="sm" label={S.basis} checked={basis} onCheckedChange={flipBasis} /></span>
        {visual.previous !== null && <Button variant="ghost" size="sm" title={S.rollbackHint} onClick={() => void state.rollback().then(message => setNote(message ?? ''))}>{S.rollback}</Button>}
      </span>
    </div>
    {hung === key && forced !== key
      ? <div className="visual-hung" role="status">
        <span>{S.hung}</span>
        {visual.previous !== null && <Button variant="secondary" size="sm" onClick={() => void state.rollback().then(message => setNote(message ?? ''))}>{S.rollback}</Button>}
        <Button variant="secondary" size="sm" onClick={() => void onSay(MODEL_TEXT.visualFix(visual.title, visual.version, MODEL_TEXT.visualHung, visual.itemId)).then(message => setNote(message ?? ''))}>{S.fix}</Button>
        <Button variant="ghost" size="sm" onClick={() => { setForced(key); setHung(null) }}>{S.openAnyway}</Button>
      </div>
      : <Stage key={key} api={api} topicId={topicId} visual={visual} theme={theme} basis={basis} force={forced === key} onOpenSource={onOpenSource} onFailed={onFailed} onHung={onHung} onStale={state.refresh} />}
    {failure !== null && <div className="visual-failed" role="status" title={failure}>
      <span>{S.failed}</span>
      <Button variant="secondary" size="sm" onClick={() => void fix()}>{S.fix}</Button>
    </div>}
    {(note || state.error) && <p className="mw-error studio-note visual-note" role="alert">{note || state.error}</p>}
  </div>
}
