/**
 * [INPUT]: LumenApi's concept graph by ETag, one node's detail, the person's rename, delete and merge, the name and alias search for a merge target; the refresh signal (completed concept_write calls in the shared conversation feed plus topic activity) and the running state
 * [OUTPUT]: useConcepts: the global graph (loaded once read), the selected node's detail, errors, select, rename, remove and merge (each refetches the graph and the detail; a merge selects its target; a refusal comes back as text in the UI language), search
 * [POS]: the concept map view's data. Refresh rides the conversation's concept_write completions plus a 5-second ETag fallback only while the topic runs — the board's and the reading's rule, no new protocol
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Concept, ConceptDetail, ConceptGraph, LumenApi } from '../data/client.ts'

export interface ConceptsState {
  graph: ConceptGraph
  loaded: boolean
  error: string
  selected: string | null
  detail: ConceptDetail | null
  select: (id: string | null) => void
  rename: (id: string, name: string) => Promise<string | null>
  remove: (id: string) => Promise<string | null>
  merge: (id: string, into: string) => Promise<string | null>
  search: (query: string) => Promise<(Concept & { mentions: number })[]>
}

const EMPTY: ConceptGraph = { concepts: [], edges: [] }
const message = (error: unknown) => error instanceof Error ? error.message : String(error)

export function useConcepts(api: LumenApi, signal: string, live: boolean): ConceptsState {
  const [graph, setGraph] = useState<ConceptGraph>(EMPTY), [loaded, setLoaded] = useState(false), [error, setError] = useState('')
  const [selected, setSelected] = useState<string | null>(null), [detail, setDetail] = useState<ConceptDetail | null>(null), [tick, setTick] = useState(0)
  const etag = useRef<string | null>(null)

  useEffect(() => {
    let active = true
    const load = () => void api.concepts(etag.current).then(result => {
      if (!active) return
      etag.current = result.etag
      if (result.graph) setGraph(result.graph)
      setLoaded(true); setError('')
    }).catch(failure => { if (active) setError(message(failure)) })
    load()
    const timer = live ? window.setInterval(load, 5000) : undefined
    return () => { active = false; if (timer !== undefined) clearInterval(timer) }
  }, [api, signal, tick, live])

  const stamp = graph.concepts.find(node => node.id === selected)?.updatedAt ?? ''
  useEffect(() => {
    if (!selected) { setDetail(null); return }
    let active = true
    void api.concept(selected).then(result => { if (active) setDetail(result) }, () => { if (active) { setDetail(null); setSelected(null) } })
    return () => { active = false }
  }, [api, selected, stamp, signal, tick])

  const rename = useCallback(async (id: string, name: string) => {
    try { await api.renameConcept(id, name); setTick(value => value + 1); return null } catch (failure) { return message(failure) }
  }, [api])
  const remove = useCallback(async (id: string) => {
    try { await api.removeConcept(id); setSelected(null); setTick(value => value + 1); return null } catch (failure) { return message(failure) }
  }, [api])
  const merge = useCallback(async (id: string, into: string) => {
    try { await api.mergeConcept(id, into); setSelected(into); setTick(value => value + 1); return null } catch (failure) { return message(failure) }
  }, [api])
  const search = useCallback((query: string) => api.searchConcepts(query), [api])
  return { graph, loaded, error, selected, detail: detail?.concept.id === selected ? detail : null, select: setSelected, rename, remove, merge, search }
}
