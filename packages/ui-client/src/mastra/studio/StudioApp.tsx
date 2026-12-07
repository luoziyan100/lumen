/**
 * [INPUT]: components/Tips (the app's one tooltip layer, mounted once here), the service connection, topic/session/board/material/reading data hooks, the one conversation feed (useSessionFeed, read through useFeedSelect), the sprite and reader, settings (specialists pane included), the appearance subscription (it also provides the desk-object kit and sound switch to every DeskObject, and the header speaker flips the switch; deskKit from objects/registry, SoundOnIcon/SoundOffIcon from components/icons), the newest takeaway (useSediment.newestTakeaway; the one sediment state also refreshes on completed sediment_quote calls through toolSignal and draws the conversation's quote cards through QuoteCardRow, lent to the sprite as renderQuote), the concept map (ConceptMap over useConcepts, refreshed by completed concept_write calls through toolSignal)
 * [OUTPUT]: StudioApp: the new shell — the prototype v7 skeleton: rounded panels with 8px gaps over the canvas (topics left, center, materials right, docked sprite; the docked column's chosen width from the sprite's onDocked lands as --sprite-dock-w on main, studio.css clamps it), every panel's
 *           first row on one 50px header line; the center header holds the centered view navigation (icon + text, icons alone when narrow; the topic name goes to aria-label and
 *           the window title) and, in the music kit only, a speaker button at its right end before the right pane's reopen button (aria-pressed; the same instrumentSounds
 *           preference as Settings, so either changes both), and in split view the reader header shares the board header's line; the sprite positions itself on the whole window (no longer inside the board area);
 *           both side panes collapse to width 0 (reopen buttons at the center header's ends, ⌘B / ⌘⌥B); the reader has three states: closed / split (draggable divider) / full center
 *           (the board hides but stays mounted with its camera; Esc restores); the Reading view (first in the navigation, the default) with its material action and selection window
 *           (whether the conversation is open decides where an answer shows; a sent question or a footprint reveals it there, switching to the footprint's conversation first);
 *           the material on the empty Reading view's typewriter (the picked one, else the one open beside, else the only one) and the request's end (first section, run end, or an idle
 *           conversation that already answered: a short run can end unseen); the Concept map view (2026-11-29) on the paper the Reading view shows, whose jumps land on a reading block,
 *           open the original alongside, or open a conversation at a message (identity + reveal + the sprite's summon); a reading open is recorded whenever the Reading view shows a reading, and a reading question with its block once the service accepted it (a refused send records nothing);
 *           the Visuals view (2026-11-29; components/visual/VisualView over useVisuals) on the same paper as the Reading view: the Materials row's 「做可视化」 sends MODEL_TEXT.visualMake, and a
 *           completed visual_write of the current turn while the topic runs pulls the centre to that paper's visual; its 原文 opens the original alongside;
 *           the All placeholder is its slot's object alone, centred, named 「还没开放」 for screen readers only (the kit decides type case or metronome)
 * [POS]: the desktop's only workbench (it replaced the S2 transitional entry). It owns the topic's single conversation feed and lends it to the sprite, which reads the full view;
 *        the shell selects only the values it shows, so streamed text never re-renders the workbench. The sprite and the Reading view
 *        both post visible user messages on the native path (`say`), never a hidden prompt. Board, reading and visual refresh ride only on the conversation's tool completion signals plus
 *        the running ETag fallback — no second event protocol
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { desktop } from '../../shell/desktop.ts'
import { ExternalLinkGate } from '../../components/ExternalLinkDialog'
import { Tips } from '../../components/Tips'
import { SoundOffIcon, SoundOnIcon } from '../../components/icons'
import { useAppearance } from '../../appearance'
import { useT } from '../../i18n/index.ts'
import { LumenApi, type Connection, type Identity, type SedimentInvite, type TopicMaterial } from '../data/client.ts'
import { useFeedSelect, useSessionFeed } from '../data/useSession.ts'
import { MODEL_TEXT } from '../../i18n/locales/model.ts'
import type { FileTarget } from '../data/file-links'
import type { BoardSignal, Reveal } from '../views/Conversation'
import { DocumentReader } from '../views/reader/DocumentReader'
import { Settings } from '../views/Settings'
import { Board } from './Board'
import { Materials, useMaterials } from './Materials'
import { ReadingView, type AskTarget } from './Reading'
import { answered, askStepText, askText, askWidgetText, asksOf, latestReadingWrite, readingSignal, sameAsks, sendErrorText, toolSignal, type Ask } from './reading-ask'
import { ConceptMap } from './ConceptMap'
import type { ConceptJumps } from './ConceptPanel'
import { useConcepts } from './useConcepts'
import { landing, loadPlace, type Landing } from './reading-anchor'
import { useUsage } from './usage'
import { messageRole } from '../data/feed.ts'
import { useReading, useTopicAsks } from './useReading'
import { Sprite, useSessions, type SpriteBox } from './Sprite'
import { QuoteCardRow, Takeaways } from './Takeaways'
import type { QuoteCard } from '../views/conversation/process/project.ts'
import { TopicPanel, useTopics } from './TopicPanel'
import { useBoard } from './useBoard'
import { DeskKitProvider, DeskObject } from './objects/DeskObject'
import { deskKit, type DeskSlot } from './objects/registry.ts'
import { newestTakeaway, useSediment } from './useSediment'
import { PaneToggle, Splitter, usePanes, type Side } from './Panes'
import { ViewNav, type View } from './ViewNav'
import { VisualView } from '../../components/visual/VisualView'
import { latestVisualWrite, useVisuals, visualSignal } from '../../components/visual/useVisuals'
import '../views/workbench.css'
import './studio.css'

const LATER_OBJECTS: Partial<Record<View, DeskSlot>> = { all: 'all' }
const CONCEPT_WRITES = new Set(['concept_write'])
const QUOTES = new Set(['sediment_quote'])

const TOPIC_KEY = 'lumen.studio.topic'

export function StudioApp({ connection }: { connection: Connection }) {
  const S = useT().studio
  const api = useMemo(() => new LumenApi(connection), [connection.baseUrl, connection.token])
  const appearance = useAppearance()
  const [revision, setRevision] = useState(0)
  const activity = useCallback(() => setRevision(value => value + 1), [])
  const { topics, error: topicsError, edit: editTopics } = useTopics(api, revision)
  const [topicId, setTopicId] = useState<string | null>(() => { try { return localStorage.getItem(TOPIC_KEY) } catch { return null } })
  const topic = topics?.find(item => item.id === topicId) ?? null
  const [identity, setIdentity] = useState<Identity | null>(null)
  const { sessions, edit: editSessions } = useSessions(api, topic?.id ?? null, revision)
  const [view, setView] = useState<View>('reading')
  const [signal, setSignal] = useState<BoardSignal>({ drawing: null, done: '' })
  const [focus, setFocus] = useState<{ elementId: string; nonce: number } | null>(null)
  const [reading, setReading] = useState<{ target: FileTarget; title?: string } | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false), [dock, setDock] = useState<{ docked: boolean; width: number | null }>({ docked: false, width: null }), [figure, setFigure] = useState<SpriteBox | null>(null)
  const [chatShown, setChatShown] = useState(false), [reveal, setReveal] = useState<Reveal | null>(null), [summon, setSummon] = useState(0)
  const [full, setFull] = useState(false), [center, setCenter] = useState<HTMLElement | null>(null)
  const panes = usePanes()
  const live = !!topic?.running
  const board = useBoard(api, topic?.id ?? null, `${signal.done}|${revision}`, live)
  const materials = useMaterials(api, topic?.id ?? null, `${signal.done}|${revision}`)
  // Deleted evidence links depend on board state: refetch whenever the board view changes version (a write, a sheet delete, another selection)
  // ---- The one conversation subscription: the sprite renders its full view; the shell selects only the values it shows, so a streamed token re-renders the sprite, not the workbench ----
  const feed = useSessionFeed(api, identity)
  const quoted = useFeedSelect(feed, view => toolSignal(view.messages, QUOTES))
  const sediment = useSediment(api, topic?.id ?? null, `${signal.done}|${revision}|${quoted}|${board.scene?.sheet.id ?? ''}|${board.scene?.sheet.updatedAt ?? ''}`)
  const renderQuote = useCallback((card: QuoteCard) => <QuoteCardRow card={card} sediment={sediment} />, [sediment])
  const written = useFeedSelect(feed, view => readingSignal(view.messages))
  const latestWrite = useFeedSelect(feed, view => latestReadingWrite(view.messages), (a, b) => a?.callId === b?.callId && a?.itemId === b?.itemId)
  const isRunning = useFeedSelect(feed, view => !!view.display?.isRunning)
  const liveAsks = useFeedSelect(feed, view => feed ? asksOf(view.messages, feed.identity) : [], sameAsks)
  const [readingItem, setReadingItem] = useState<string | null>(null), [requested, setRequested] = useState<string | null>(null)
  const readings = useReading(api, topic?.id ?? null, readingItem, `${written}|${revision}`, live)
  const asks = useTopicAsks(api, topic?.id ?? null, sessions, identity, liveAsks)
  const conceptsWritten = useFeedSelect(feed, view => toolSignal(view.messages, CONCEPT_WRITES))
  const concepts = useConcepts(api, `${conceptsWritten}|${revision}|${topic?.id ?? ''}`, live && view === 'map')
  const visualsWritten = useFeedSelect(feed, view => visualSignal(view.messages))
  const latestVisual = useFeedSelect(feed, view => latestVisualWrite(view.messages), (a, b) => a?.callId === b?.callId)
  const visuals = useVisuals(api, topic?.id ?? null, readings.itemId ?? readingItem, `${visualsWritten}|${revision}`, live)
  const seenVisual = useRef('')
  const shownReading = view === 'reading' ? readings.reading?.itemId ?? null : null
  useEffect(() => { if (topic && shownReading) void api.readingOpened(topic.id, shownReading) }, [api, topic?.id, shownReading])
  const running = live || isRunning
  useEffect(() => { if (latestVisual && latestVisual.callId !== seenVisual.current) { seenVisual.current = latestVisual.callId; if (running) { setReadingItem(latestVisual.itemId); setView('visual') } } }, [latestVisual, running])
  const usage = useUsage(api, topic?.id ?? null)
  useEffect(() => { api.userEdit = usage.act; return () => { api.userEdit = null } }, [api, usage.act])
  const lastSent = useFeedSelect(feed, view => { const sent = view.messages.filter(message => messageRole(message) === 'user').at(-1); return sent ? +new Date(sent.createdAt) : 0 })
  useEffect(() => { if (lastSent > usage.openedAt()) usage.act() }, [lastSent, usage])
  const landFor = useRef<string | null>(null), followed = useRef(false)
  const [land, setLand] = useState<Landing | null>(null)
  // ---- Auto-focus the Reading stage when the AI lands a new reading_write / reading_insert / reading_patch in the live conversation's current turn ----
  // History loads after the switch, so only the current turn counts: a write before the person's latest message never pulls the view away
  const seenWrite = useRef<{ taskId: string | null; callId: string }>({ taskId: null, callId: '' })
  useEffect(() => {
    const taskId = identity?.taskId ?? null
    const callId = latestWrite?.callId ?? ''
    if (seenWrite.current.taskId !== taskId) {
      seenWrite.current = { taskId, callId }
      if (latestWrite && running) { followed.current = true; setLand(null); setReadingItem(latestWrite.itemId); setView('reading') }
      return
    }
    if (latestWrite && callId !== seenWrite.current.callId) {
      seenWrite.current.callId = callId
      followed.current = true; setLand(null)
      setReadingItem(latestWrite.itemId)
      setView('reading')
    }
  }, [identity?.taskId, latestWrite, running])
  // A requested reading stops showing "waiting" once the topic's run ends, whether or not a section landed. A short run can end before this view
  // ever sees it running (the topic's flag lags the send), so an idle conversation that already answered the request also ends it
  const wasRunning = useRef(false), requestText = useRef('')
  useEffect(() => { if (wasRunning.current && !running) setRequested(null); wasRunning.current = running }, [running])
  // Selected per frame like the shell's other conversation values; it reads the request text from a ref, which only changes together with a send (a new view follows)
  const replied = useFeedSelect(feed, view => !!requestText.current && answered(view.messages, requestText.current))
  useEffect(() => { if (requested && !running && replied) setRequested(null) }, [requested, running, replied])
  // ---- S9c: the selected sheet's invite (its question opens the row under the canvas) ----
  const [invite, setInvite] = useState<SedimentInvite | null>(null)
  useEffect(() => {
    if (!board.selected || sediment.unsupported) { setInvite(null); return }
    let active = true
    void api.sheetInvite(board.selected).then(result => { if (active) setInvite(result) }).catch(() => { if (active) setInvite(null) })
    return () => { active = false }
  }, [api, board.selected, sediment.unsupported, signal.done, revision])

  // ---- Topic pick: remember the last one; fall back to the first when unset or gone ----
  // A freshly created topic appears only on the next directory refresh and must not be displaced by "pick the first" meanwhile
  const created = useRef<string | null>(null)
  useEffect(() => {
    if (topic) { if (created.current === topic.id) created.current = null; return }
    if (!topics?.length || (topicId && topicId === created.current)) return
    setTopicId(topics[0]!.id)
  }, [topics, topic, topicId])
  useEffect(() => { try { if (topicId) localStorage.setItem(TOPIC_KEY, topicId) } catch { /* without storage the pick lasts this run only */ } }, [topicId])
  useEffect(() => { setIdentity(null); setReading(null); setFull(false); setFocus(null); setSignal({ drawing: null, done: '' }); setReadingItem(null); setRequested(null); landFor.current = topicId; followed.current = false; setLand(null) }, [topicId])
  useEffect(() => {
    if (!topic || landFor.current !== topic.id || !readings.loaded) return
    landFor.current = null
    const next = landing(loadPlace(topic.id), readings.items, followed.current || (running && !!latestWrite))
    if (next) { setReadingItem(next.itemId); setView('reading'); setLand(next) }
  }, [topic?.id, readings.loaded, readings.items])
  const landed = useCallback(() => setLand(null), [])
  // ---- Busy topic with no open conversation: jump straight into the running/waiting one (R1: no new conversation alongside) ----
  useEffect(() => {
    if (identity || !topic || !(topic.running || topic.waiting)) return
    const active = sessions.find(session => session.running || session.waiting)
    if (active) setIdentity({ topicId: active.topicId, taskId: active.taskId })
  }, [identity, topic?.id, topic?.running, topic?.waiting, sessions])

  // ---- The topic name stays out of the center header (the left pane's selection already says it); it lives in aria-label and the window title ----
  useEffect(() => {
    const title = topic ? `${topic.title} — ${S.app}` : S.app
    document.title = title
    void desktop()?.setWindowTitle(title).catch(() => {})
  }, [topic?.title, S.app])

  // ---- In full view Esc returns to split; an Esc inside an input belongs to the input ----
  useEffect(() => {
    if (!full) return
    const onKey = (event: KeyboardEvent) => {
      const target = event.target
      if (event.key !== 'Escape' || event.defaultPrevented || (target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"]'))) return
      setFull(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [full])
  // ---- After toggling a pane the focus moves to the opposite toggle (the collapsed pane is inert and must not keep the focus) ----
  const flipped = useRef<Side | null>(null)
  const flip = (side: Side) => { flipped.current = side; panes.toggle(side) }
  useEffect(() => {
    const side = flipped.current, active = document.activeElement
    flipped.current = null
    if (!side || (active && active !== document.body && !active.closest('[inert]'))) return
    document.querySelector<HTMLElement>(`.app.studio .pane-toggle[data-pane="${side}"]:not([inert] *)`)?.focus()
  }, [panes.left, panes.right])

  const onBoard = useCallback((next: BoardSignal) => setSignal(previous => previous.drawing === next.drawing && previous.done === next.done ? previous : next), [])
  const onDocked = useCallback((docked: boolean, width: number | null) => setDock(previous => previous.docked === docked && previous.width === width ? previous : { docked, width }), [])
  const onFocusBlock = useCallback((elementId: string) => { setView('board'); setFocus({ elementId, nonce: Date.now() }) }, [])
  // ---- Opening from a material or a source chip always enters split view ----
  const openMaterial = (item: TopicMaterial, page?: number) => { setFull(false); setReading({ target: { scope: 'library', path: item.id, ...(page ? { page } : {}) }, title: item.title }) }
  const openSource = (itemId: string, page?: number) => {
    const item = materials.items.find(material => material.id === itemId)
    setFull(false); setReading({ target: { scope: 'library', path: itemId, ...(page ? { page } : {}) }, title: item?.title })
  }
  // ---- Messages from the Reading view go where the person would type them: the given conversation, else the open one, else a new one ----
  /** Whether the conversation a message would go to is itself running or waiting (it would queue, not answer); another conversation's run is the service's 409 to tell */
  const busyFor = (to: Identity | null) => {
    const target = to ?? identity
    if (!target) return false
    if (target.taskId === identity?.taskId && isRunning) return true
    const info = sessions.find(item => item.taskId === target.taskId)
    return !!(info?.running || info?.waiting)
  }
  async function say(to: Identity | null, text: string): Promise<string | null> {
    if (!topic) return null
    const target = to ?? identity
    try {
      if (target && target.taskId === identity?.taskId && feed) await feed.send(text)
      else {
        const next = target ?? { topicId: topic.id, taskId: crypto.randomUUID() }
        if (!target) await api.open(next)
        await api.session(next).sendMessage(text)
        setIdentity(next)
      }
      activity()
      return null
    } catch (error) { return sendErrorText(error) }
  }
  async function writeReading(item: TopicMaterial): Promise<string | null> {
    setReadingItem(item.id); setView('reading')
    if (readings.items.some(reading => reading.itemId === item.id)) return null
    const text = MODEL_TEXT.writeReading(item.title, item.id), failure = await say(null, text)
    if (!failure) { requestText.current = text; setRequested(item.id) }
    return failure
  }
  async function makeVisual(item: TopicMaterial): Promise<string | null> {
    setReadingItem(item.id); setView('visual')
    if (visuals.items.some(visual => visual.itemId === item.id)) return null
    return say(null, MODEL_TEXT.visualMake(item.title, item.id))
  }
  // ---- The empty Reading view's typewriter shows the picked material's title, else the one open beside, else the only one ----
  const opened = reading?.target.scope === 'library' ? reading.target.path : null
  const startItem = materials.items.find(item => item.id === (readingItem ?? opened)) ?? (materials.items.length === 1 ? materials.items[0]! : null)
  async function askReading(target: AskTarget, words: string) {
    usage.act()
    const item = readings.reading?.itemTitle ?? ''
    const failure = await say(target.identity, target.widget ? askWidgetText(target.quote, target.section, item, words)
      : target.step ? askStepText(target.quote, target.section, item, words, target.paragraphId) : askText(target.quote, target.section, item, words, target.paragraphId))
    const itemId = readings.reading?.itemId
    if (!failure && topic && itemId) void api.readingAsked(topic.id, itemId, target.paragraphId)
    if (!failure && chatShown) setReveal({ messageId: null, nonce: Date.now() })
    return failure
  }
  function dismissStep(itemId: string) {
    if (!topic) return
    void api.dismissStep(topic.id, itemId).then(readings.refresh, () => readings.refresh())
  }
  const conceptJumps: ConceptJumps = {
    onLand: (itemId, blockId) => { setReadingItem(itemId); setView('reading'); setLand({ itemId, to: 'block', blockId }) },
    onOpenSource: openSource,
    onConversation: (threadId, messageId) => {
      const [topicPart, taskId] = threadId.split(':')
      if (!topic || topicPart !== topic.id || !taskId) return
      if (taskId !== identity?.taskId) setIdentity({ topicId: topic.id, taskId })
      setSummon(value => value + 1); setReveal({ messageId, nonce: Date.now() })
    },
  }
  function revealAsk(ask: Ask) {
    if (ask.identity.taskId !== identity?.taskId) setIdentity(ask.identity)
    setReveal({ messageId: ask.messageId, nonce: Date.now() })
  }
  // The window keeps only the person's own words, through the takeaways' own route (R13); the quote never goes in
  async function keepWords(text: string): Promise<string | null> {
    if (!topic) return null
    try { await api.createSediment(topic.id, { text }); sediment.refresh(); return null } catch (error) { return error instanceof Error ? error.message : String(error) }
  }
  const reopenLeft = panes.left && <PaneToggle side="left" open={false} onToggle={() => flip('left')} className="head-lead" />
  const reopenRight = topic && panes.right && <PaneToggle side="right" open={false} onToggle={() => flip('right')} className="head-trail" />
  const split = topic && reading
  const sounds = appearance.state.instrumentSounds, trail = !split && reopenRight
  const soundToggle = deskKit(appearance.state.deskObjects) === 'music' && <button type="button" className="icon-btn head-sound" aria-pressed={sounds}
    title={sounds ? S.sounds.off : S.sounds.on} onClick={() => appearance.setAppearance({ instrumentSounds: !sounds })}>{sounds ? <SoundOnIcon /> : <SoundOffIcon />}</button>

  return <ExternalLinkGate><DeskKitProvider kit={appearance.state.deskObjects} sounds={appearance.state.instrumentSounds}><Tips /><main style={dock.docked && dock.width ? { '--sprite-dock-w': `${dock.width}px` } as CSSProperties : undefined} className={`app studio${dock.docked ? ' studio-docked' : ''}${topic ? '' : ' studio-no-topic'}${panes.left ? ' studio-left-collapsed' : ''}${panes.right ? ' studio-right-collapsed' : ''}`}>
    <TopicPanel api={api} topics={topics} error={topicsError} selected={topic?.id ?? null} takeaway={newestTakeaway(sediment.items, topic?.id ?? null)} collapsed={panes.left} onToggle={() => flip('left')} onSelect={setTopicId} onEdit={editTopics}
      onCreated={next => { created.current = next.id; setTopicId(next.id); activity() }} onSettings={() => setSettingsOpen(true)} />
    <section ref={setCenter} className={`studio-panel studio-center${split ? full ? ' studio-full' : ' studio-split' : ''}`} aria-label={topic?.title}
      style={{ '--split-ratio': panes.ratio } as CSSProperties}>
      <div className="studio-pane studio-board-pane">
        <header className="studio-head studio-center-head">
          {reopenLeft}
          {topic && <ViewNav view={view} onView={setView} />}
          {(soundToggle || trail) && <div className="head-trail head-tools">{soundToggle}{trail}</div>}
        </header>
        <div className="studio-stage">
          {!topic ? <div className="studio-later studio-pick"><p>{S.pickTopic}</p></div>
            : view === 'reading' ? <ReadingView state={readings} requested={!!requested && requested === readings.itemId} asks={asks} busyFor={busyFor}
              startItem={startItem}
              onSend={askReading} onWidgetSend={text => say(null, text)} onKeep={keepWords} onOpenSource={openSource} sprite={figure} chatShown={chatShown} onReveal={revealAsk}
              land={land} onLanded={landed} onDismissStep={dismissStep} onAct={usage.act} />
            : view === 'board' ? <Board api={api} board={board} drawing={signal.drawing} focus={focus} sediment={sediment} invite={invite} />
            : view === 'map' ? <ConceptMap state={concepts} topicId={topic.id} paper={readings.items.length ? readings.itemId : null} titles={new Map(materials.items.map(item => [item.id, item.title]))} jumps={conceptJumps} />
            : view === 'visual' ? <VisualView api={api} topicId={topic.id} state={visuals} sprite={figure} onOpenSource={openSource} onSay={text => say(null, text)} />
            : view === 'settled' ? <Takeaways sediment={sediment} onJump={(elementId, sheetId) => { setView('board'); board.select(sheetId); setFocus({ elementId, nonce: Date.now() }) }} />
            // A view not open yet is its object alone, centred; 「还没开放」 is the container's name for screen readers, never visible text
            : <div className="studio-later" role="img" aria-label={S.notOpen}>
              {LATER_OBJECTS[view] && <DeskObject slot={LATER_OBJECTS[view]} className="studio-later-object" />}
            </div>}
        </div>
      </div>
      {split && !full && <Splitter host={center} ratio={panes.ratio} onRatio={panes.setRatio} />}
      {split && <DocumentReader api={api} identity={identity} target={reading.target} title={reading.title} live={live} onClose={() => { setReading(null); setFull(false) }}
        onNavigate={target => setReading({ target })} full={full} onToggleFull={() => setFull(value => !value)} leading={full && reopenLeft} trailing={reopenRight} />}
    </section>
    {topic && <Materials api={api} topicId={topic.id} items={materials.items} error={materials.error} activeId={reading?.target.scope === 'library' ? reading.target.path : null}
      loaded={materials.loaded} collapsed={panes.right} onToggle={() => flip('right')}
      onOpen={item => openMaterial(item)} onChanged={materials.refresh}
      readings={readings.items.map(reading => reading.itemId)} readingBusy={busyFor(null)} onReading={writeReading} visuals={visuals.items.map(visual => visual.itemId)} onVisual={makeVisual} />}
    {topic && <Sprite api={api} topic={topic} identity={identity} feed={feed} sessions={sessions} onSessions={editSessions} onIdentity={setIdentity} onActivity={activity}
      onOpenFile={target => setReading({ target })} onFocusBlock={onFocusBlock} onBoard={onBoard} renderQuote={renderQuote} onSettings={() => setSettingsOpen(true)} onDocked={onDocked} onFigure={setFigure} onShown={setChatShown} reveal={reveal} summon={summon} />}
    {settingsOpen && <Settings api={api} appearance={appearance} onClose={() => setSettingsOpen(false)} />}
  </main></DeskKitProvider></ExternalLinkGate>
}
