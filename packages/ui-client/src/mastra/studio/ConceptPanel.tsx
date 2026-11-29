/**
 * [INPUT]: one node's ConceptDetail and the graph's names (data/client.ts types), i18n studio.concepts, Kumo Button/Dialog; the shell's landing callbacks (a paper source lands on its reading block, else opens the original at its page; a user quote opens its conversation)
 * [OUTPUT]: ConceptPanel: the concept map's right panel — the name with the 「你的」 mark and the external frame, rename in place (Enter saves, Esc cancels; a refusal shows under the field), merge into another node (a name search through the service's concept search, the node itself left out, then one Kumo dialog; a refusal such as a builds_on cycle shows as text) and delete asked once in a Kumo dialog,
 *           the definition with its source, the three depth marks, every mention (topic and material, the finding, the source's original words) and every connection (builds on / built on / alike, conjecture, the stair)
 * [POS]: the concept map's only writer for the person (rename, merge, delete) and its way back to the material. Only this topic's mentions land; another topic's mention names its topic and stays where it is,
 *        because switching topics from inside a view would reset the shell's landing and conversation. A connection's other end selects that node (the map follows into its supply chain)
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { useEffect, useState } from 'react'
import { Button } from '@cloudflare/kumo/components/button'
import { Dialog } from '@cloudflare/kumo/components/dialog'
import { CloseIcon } from '../../components/icons'
import { useT } from '../../i18n/index.ts'
import type { Concept, ConceptDetail, ConceptSource } from '../data/client.ts'

export interface ConceptJumps {
  onLand: (itemId: string, blockId: string) => void
  onOpenSource: (itemId: string, page?: number) => void
  onConversation: (threadId: string, messageId: string) => void
}

const SEARCH_WAIT = 150

export function ConceptPanel({ detail, topicId, names, jumps, onSelect, onClose, onRename, onRemove, onMerge, onSearch }: {
  detail: ConceptDetail
  topicId: string
  names: Map<string, string>
  jumps: ConceptJumps
  onSelect: (id: string) => void
  onClose: () => void
  onRename: (name: string) => Promise<string | null>
  onRemove: () => Promise<string | null>
  onMerge: (into: string) => Promise<string | null>
  onSearch: (query: string) => Promise<Concept[]>
}) {
  const S = useT().studio.concepts
  const { concept } = detail, defined = concept.definition.source
  const [editing, setEditing] = useState(false), [draft, setDraft] = useState(concept.name), [failure, setFailure] = useState(''), [asking, setAsking] = useState(false), [busy, setBusy] = useState(false)
  const [finding, setFinding] = useState(false), [query, setQuery] = useState(''), [matches, setMatches] = useState<Concept[] | null>(null), [into, setInto] = useState<Concept | null>(null)
  useEffect(() => { setEditing(false); setDraft(concept.name); setFailure(''); setAsking(false); setFinding(false); setQuery(''); setMatches(null); setInto(null) }, [concept.id, concept.name])
  useEffect(() => {
    if (!finding || !query.trim()) { setMatches(null); return }
    let active = true
    const timer = window.setTimeout(() => void onSearch(query.trim()).then(found => { if (active) setMatches(found.filter(item => item.id !== concept.id)) }, () => { if (active) setMatches([]) }), SEARCH_WAIT)
    return () => { active = false; clearTimeout(timer) }
  }, [finding, query, concept.id, onSearch])

  const save = async () => {
    if (draft.trim() === concept.name) { setEditing(false); return }
    setBusy(true)
    const error = await onRename(draft)
    setBusy(false)
    if (error) setFailure(error); else setEditing(false)
  }
  const remove = async () => {
    setBusy(true)
    const error = await onRemove()
    setBusy(false)
    if (error) { setFailure(error); setAsking(false) }
  }

  const merge = async () => {
    if (!into) return
    setBusy(true)
    const error = await onMerge(into.id)
    setBusy(false)
    if (error) { setFailure(error); setInto(null) }
  }

  const sourceLabel = (source: ConceptSource) => source.kind === 'paper' ? (source.page ? S.page(source.page) : S.paper) : source.kind === 'user' ? S.userWords : S.aiWords
  const jump = (source: ConceptSource, here: boolean, itemId: string | null, blockId: string | null) => {
    if (!here) return undefined
    if (source.kind === 'paper') return () => itemId && blockId ? jumps.onLand(itemId, blockId) : jumps.onOpenSource(source.itemId, source.page)
    if (source.kind === 'user') return () => jumps.onConversation(source.threadId, source.messageId)
    return undefined
  }
  const quote = (source: ConceptSource, onClick?: () => void) => <figure className={`concept-source is-${source.kind}`}>
    {onClick ? <button type="button" className="concept-quote" onClick={onClick}>{source.quote}</button> : <blockquote className="concept-quote">{source.quote}</blockquote>}
    <figcaption>{sourceLabel(source)}</figcaption>
  </figure>

  return <aside className="concept-panel" aria-label={concept.name} data-testid="concept-panel">
    <header className="concept-panel-head">
      {editing ? <input className="concept-rename" autoFocus value={draft} disabled={busy} aria-label={S.rename} onChange={event => { setDraft(event.target.value); setFailure('') }}
        onKeyDown={event => { if (event.key === 'Enter') void save(); if (event.key === 'Escape') { event.stopPropagation(); setEditing(false); setDraft(concept.name); setFailure('') } }} />
        : <h3 className={concept.external ? 'is-external' : undefined}>{concept.name}</h3>}
      {concept.depth.yours && <span className="concept-yours">{S.yours}</span>}
      <button type="button" className="icon-btn" aria-label={S.close} title={S.close} onClick={onClose}><CloseIcon /></button>
    </header>
    {concept.aliases.length > 0 && <p className="concept-aliases">{concept.aliases.join(' · ')}</p>}
    <div className="concept-actions">
      {editing ? <Button variant="secondary" size="sm" disabled={busy} onClick={() => void save()}>{S.renameSave}</Button>
        : <Button variant="secondary" size="sm" onClick={() => { setEditing(true); setFailure('') }}>{S.rename}</Button>}
      <Button variant="ghost" size="sm" aria-expanded={finding} onClick={() => { setFinding(open => !open); setQuery(''); setFailure('') }}>{S.merge}</Button>
      <Button variant="ghost" size="sm" onClick={() => setAsking(true)}>{S.remove}</Button>
    </div>
    {finding && <div className="concept-merge">
      <input className="concept-rename" autoFocus value={query} placeholder={S.mergeSearch} aria-label={S.mergeSearch} onChange={event => setQuery(event.target.value)}
        onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); setFinding(false); setQuery('') } }} />
      {matches && (matches.length ? <ul className="concept-merge-matches" aria-label={S.mergeSearch}>
        {matches.map(item => <li key={item.id}><button type="button" className="concept-merge-match" onClick={() => setInto(item)}>
          <span>{item.name}</span>{item.aliases.length > 0 && <span className="concept-merge-aliases">{item.aliases.join(' · ')}</span>}
        </button></li>)}
      </ul> : <p className="concept-merge-none">{S.mergeNone}</p>)}
    </div>}
    {failure && <p className="concept-failure" role="alert">{failure}</p>}

    <section>
      <h4>{S.definition}</h4>
      <p className="concept-definition">{concept.definition.text}</p>
      {quote(defined, defined.kind === 'paper' ? () => jumps.onOpenSource(defined.itemId, defined.page) : undefined)}
    </section>
    <section>
      <h4>{S.depth}</h4>
      <ul className="concept-depth">
        <li className={concept.depth.read ? 'on' : undefined}>{concept.depth.read ? S.read : S.unread}</li>
        {concept.depth.asked && <li className="on">{S.asked}</li>}
        {concept.depth.yours && <li className="on">{S.yours}</li>}
      </ul>
    </section>
    <section>
      <h4>{S.mentions}</h4>
      <ul className="concept-mentions">
        {detail.mentions.map(mention => {
          const here = mention.topicId === topicId
          return <li key={mention.id} data-testid="concept-mention">
            <p className="concept-where">{here ? mention.itemTitle ?? '' : S.openTopic(mention.topicTitle)}{here || !mention.itemTitle ? '' : ` · ${mention.itemTitle}`}</p>
            {mention.finding && <p className="concept-finding">{mention.finding}</p>}
            {quote(mention.source, jump(mention.source, here, mention.itemId, mention.blockId))}
          </li>
        })}
      </ul>
    </section>
    {detail.edges.length > 0 && <section>
      <h4>{S.edges}</h4>
      <ul className="concept-edges">
        {detail.edges.map(edge => {
          const other = edge.from === concept.id ? edge.to : edge.from, name = names.get(other) ?? other
          const label = edge.kind === 'alike' ? S.alike(name) : edge.from === concept.id ? S.buildsOn(name) : S.builtOnBy(name)
          return <li key={edge.id} className={`is-${edge.kind} is-${edge.status}`}>
            <button type="button" className="concept-edge" disabled={!names.has(other)} onClick={() => onSelect(other)}>{label}</button>
            {edge.status === 'conjecture' && <span className="concept-tag">{S.conjecture}</span>}
            {edge.step && <p className="concept-stair">{S.stair(edge.step.who, edge.step.year, edge.step.added)}</p>}
          </li>
        })}
      </ul>
    </section>}

    {into && <Dialog.Root open onOpenChange={open => { if (!open && !busy) setInto(null) }}>
      <Dialog className="ext-link-modal p-0" aria-label={S.mergeTitle(concept.name, into.name)}>
        <h2 className="ext-link-title">{S.mergeTitle(concept.name, into.name)}</h2>
        <p className="ext-link-hint">{S.mergeBody(concept.name, into.name)}</p>
        <div className="ext-link-actions">
          <Button variant="secondary" disabled={busy} onClick={() => setInto(null)}>{S.mergeCancel}</Button>
          <Button variant="primary" disabled={busy} onClick={() => void merge()}>{S.mergeConfirm}</Button>
        </div>
      </Dialog>
    </Dialog.Root>}
    {asking && <Dialog.Root open onOpenChange={open => { if (!open && !busy) setAsking(false) }}>
      <Dialog className="ext-link-modal p-0" aria-label={S.removeTitle(concept.name)}>
        <h2 className="ext-link-title">{S.removeTitle(concept.name)}</h2>
        <p className="ext-link-hint">{S.removeBody}</p>
        <div className="ext-link-actions">
          <Button variant="secondary" disabled={busy} onClick={() => setAsking(false)}>{S.removeCancel}</Button>
          <Button variant="destructive" disabled={busy} onClick={() => void remove()}>{S.removeConfirm}</Button>
        </div>
      </Dialog>
    </Dialog.Root>}
  </aside>
}
