/**
 * [INPUT]: useConcepts' state, concept-layout's three drawings and ELK placement, ConceptPanel and its jumps, i18n studio.concepts, the map slot's DeskObject; the shell gives the paper last shown in Reading and the topic's material titles
 * [OUTPUT]: ConceptMap: the Concept map view — the drawing switch (bill of materials / supply chain / all), one SVG map that pans by drag or wheel and zooms by pinch or ctrl+wheel around the pointer (0.4–2, opening at 1, never fit to width; it opens on the drawn content box, not ELK's padded bounds: content that fits is centred whole, wider content centres the focus clamped so the content's edge stays within 16px of the stage's, and it re-centres when the stage resizes until the person pans; the scene keys on the paper's title string, not the shell's per-render title map, so a shell re-render never re-lays the map and throws away a pan),
 *           nodes as labelled boxes (12px labels; external papers in a dashed frame, the paper in the middle of its bill of materials on paper, depth as a deeper tint, the 「你的」 mark, the selected outlined),
 *           edges by kind and status (the bill's feed lines --text-muted, builds_on accent ink and thicker, alike warning with a ≈ at its middle and no arrow; sourced solid, conjecture dashed; rounded orthogonal routes), each edge a focusable group whose
 *           data-tip sentence (「RoFormer 用到了 自注意力」, · 猜想 for a conjecture, from i18n edgeTip) the app's one tooltip layer (components/Tips) shows on hover over a 10px hit stroke or on keyboard focus, the right panel for the selected node; with no concept, the orrery alone, centred
 * [POS]: the center stage's concept map, a sibling of Reading and Board under StudioApp. It owns which drawing shows: the bill of materials of the paper last shown in Reading when that paper has concepts, else all;
 *        clicking a concept always enters its supply chain and selects it; the paper node opens the original alongside. It never writes the map itself: rename, merge and delete live in the panel, the AI writes through concept_write
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useT } from '../../i18n/index.ts'
import { allScene, bomScene, chainScene, defaultDrawing, LABEL_PX, midpoint, placeScene, type Drawing, type MapEdge, type MapScene, type Placed, type Point } from './concept-layout.ts'
import { ConceptPanel, type ConceptJumps } from './ConceptPanel'
import { DeskObject } from './objects/DeskObject'
import type { ConceptsState } from './useConcepts'
import './concepts.css'

const DRAWINGS: Drawing[] = ['bom', 'chain', 'all']
const ZOOM = { min: 0.4, max: 2 }
const INSET = 16
interface Camera { x: number; y: number; k: number }

function useCamera(placed: Placed | null, focus: string | null, host: HTMLDivElement | null) {
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, k: 1 })
  const touched = useRef(false)
  useLayoutEffect(() => {
    if (!placed || !host) return
    touched.current = false
    const centre = () => {
      if (touched.current || !host.clientWidth) return
      const { content } = placed, anchor = placed.nodes.find(node => node.id === focus)
      const along = (start: number, size: number, room: number, at: number | undefined) => {
        if (size <= room || at === undefined) return room / 2 - (start + size / 2)
        return Math.min(INSET - start, Math.max(room - INSET - start - size, room / 2 - at))
      }
      setCamera({ x: along(content.x, content.width, host.clientWidth, anchor && anchor.x + anchor.width / 2), y: along(content.y, content.height, host.clientHeight, anchor && anchor.y + anchor.height / 2), k: 1 })
    }
    centre()
    const resize = new ResizeObserver(centre)
    resize.observe(host)
    return () => resize.disconnect()
  }, [placed, host])
  useEffect(() => {
    if (!host) return
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      const box = host.getBoundingClientRect(), px = event.clientX - box.left, py = event.clientY - box.top
      touched.current = true
      setCamera(at => {
        if (!event.ctrlKey && !event.metaKey) return { ...at, x: at.x - event.deltaX, y: at.y - event.deltaY }
        const k = Math.min(ZOOM.max, Math.max(ZOOM.min, at.k * Math.exp(-event.deltaY / 200)))
        return { k, x: px - (px - at.x) * k / at.k, y: py - (py - at.y) * k / at.k }
      })
    }
    host.addEventListener('wheel', wheel, { passive: false })
    return () => host.removeEventListener('wheel', wheel)
  }, [host])
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null), moved = useRef(false)
  const onPointerDown = (event: ReactPointerEvent) => { moved.current = false; if (event.button === 0) drag.current = { x: event.clientX, y: event.clientY, moved: false } }
  const onPointerMove = (event: ReactPointerEvent) => {
    const at = drag.current
    if (!at) return
    const dx = event.clientX - at.x, dy = event.clientY - at.y
    if (!at.moved && Math.hypot(dx, dy) < 4) return
    if (!at.moved) (event.currentTarget as Element).setPointerCapture(event.pointerId)
    at.moved = true; at.x = event.clientX; at.y = event.clientY; touched.current = true
    setCamera(camera => ({ ...camera, x: camera.x + dx, y: camera.y + dy }))
  }
  const onPointerUp = () => { moved.current = drag.current?.moved ?? false; drag.current = null }
  return { camera, onPointerDown, onPointerMove, onPointerUp, dragged: () => moved.current }
}

const CORNER = 6

function edgePath(points: Point[]) {
  const [start, ...rest] = points
  if (!start) return ''
  let path = `M${start.x},${start.y}`
  for (const [index, at] of rest.entries()) {
    const before = points[index]!, after = rest[index + 1]
    if (!after) { path += ` L${at.x},${at.y}`; break }
    const r = Math.min(CORNER, Math.hypot(at.x - before.x, at.y - before.y) / 2, Math.hypot(after.x - at.x, after.y - at.y) / 2)
    const toward = (from: Point, length: number) => { const d = Math.hypot(from.x - at.x, from.y - at.y) || 1; return { x: at.x + (from.x - at.x) * length / d, y: at.y + (from.y - at.y) * length / d } }
    const a = toward(before, r), b = toward(after, r)
    path += ` L${a.x},${a.y} Q${at.x},${at.y} ${b.x},${b.y}`
  }
  return path
}

export function ConceptMap({ state, topicId, paper, titles, jumps }: {
  state: ConceptsState
  topicId: string
  paper: string | null
  titles: Map<string, string>
  jumps: ConceptJumps
}) {
  const S = useT().studio.concepts
  const { graph, selected, select } = state
  const bomReady = !!paper && graph.concepts.some(node => node.items.includes(paper))
  const [drawing, setDrawing] = useState<Drawing | null>(null)
  const shown: Drawing = drawing === 'chain' && !selected ? defaultDrawing(bomReady) : drawing === 'bom' && !bomReady ? 'all' : drawing ?? defaultDrawing(bomReady)
  useEffect(() => { setDrawing(null) }, [topicId, paper])
  const paperTitle = (paper && titles.get(paper)) || S.paper
  const scene: MapScene = useMemo(() => shown === 'bom' && paper ? bomScene(graph, paper, paperTitle)
    : shown === 'chain' && selected ? chainScene(graph, selected) : allScene(graph, selected), [shown, graph, paper, selected, paperTitle])
  const [placed, setPlaced] = useState<Placed | null>(null)
  useEffect(() => {
    let active = true
    void placeScene(scene).then(result => { if (active) setPlaced(result) })
    return () => { active = false }
  }, [scene])
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const view = useCamera(placed, scene.selected ?? (paper ? `paper:${paper}` : null), host)
  const names = useMemo(() => new Map(graph.concepts.map(node => [node.id, node.name])), [graph])
  const labels = useMemo(() => new Map(scene.nodes.map(node => [node.id, node.label])), [scene])
  const tip = (edge: MapEdge) => {
    const sentence = S.edgeTip[edge.relation](labels.get(edge.subject) ?? edge.subject, labels.get(edge.object) ?? edge.object)
    return edge.line === 'dashed' ? `${sentence} · ${S.conjecture}` : sentence
  }

  if (state.loaded && graph.concepts.length === 0) return <div className="studio-later concept-empty" role="img" aria-label={S.empty}><DeskObject slot="map" className="studio-later-object" /></div>
  const enter = (id: string) => { if (view.dragged()) return; if (id.startsWith('paper:')) { jumps.onOpenSource(id.slice(6)); return } select(id); setDrawing('chain') }
  const { camera } = view
  return <div className="concept-map" data-drawing={shown}>
    <nav className="studio-seg concept-drawings" role="tablist" aria-label={S.drawings}>
      {DRAWINGS.map(key => <button type="button" role="tab" key={key} aria-selected={shown === key} className={shown === key ? 'on' : undefined}
        disabled={key === 'bom' ? !bomReady : key === 'chain' ? !selected : false} onClick={() => setDrawing(key)}><span>{S.drawing[key]}</span></button>)}
    </nav>
    <div ref={setHost} className="concept-stage" aria-label={S.map} onPointerDown={view.onPointerDown} onPointerMove={view.onPointerMove} onPointerUp={view.onPointerUp} onPointerCancel={view.onPointerUp}>
      {placed && <svg className="concept-svg" width="100%" height="100%">
        <defs>
          {(['builds', 'feeds'] as const).map(tone => <marker key={tone} id={`concept-arrow-${tone}`} viewBox="0 0 8 8" refX="7" refY="4" markerUnits="userSpaceOnUse" markerWidth="9" markerHeight="9" orient="auto-start-reverse">
            <path d="M0,0 L8,4 L0,8 z" className={`concept-arrow is-${tone}`} />
          </marker>)}
        </defs>
        <g transform={`translate(${camera.x},${camera.y}) scale(${camera.k})`}>
          {placed.edges.map(edge => {
            const d = edgePath(edge.points), text = tip(edge), mark = edge.tone === 'alike' ? midpoint(edge.points) : null
            return <g key={edge.id} className={`concept-edge is-${edge.tone}`} data-tip={text} aria-label={text} role="img" tabIndex={0}>
              <path d={d} className="concept-edge-hit" />
              <path d={d} className={`concept-edge-line is-${edge.tone} is-${edge.line}`} data-testid="concept-edge" data-id={edge.id} data-tone={edge.tone} data-line={edge.line}
                data-from={edge.from} data-to={edge.to} markerEnd={edge.tone === 'alike' ? undefined : `url(#concept-arrow-${edge.tone})`} />
              {mark && <g className="concept-alike-mark" transform={`translate(${mark.x},${mark.y})`}><circle r={7} /><text dominantBaseline="central" textAnchor="middle">≈</text></g>}
            </g>
          })}
          {placed.nodes.map(node => <g key={node.id} className={`concept-node is-${node.role}${node.external ? ' is-external' : ''}${node.id === scene.selected ? ' is-selected' : ''}`}
            data-testid="concept-node" data-id={node.id} data-role={node.role} data-depth={node.depth} transform={`translate(${node.x},${node.y})`}
            role="button" tabIndex={0} aria-label={node.label} onClick={() => enter(node.id)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); enter(node.id) } }}>
            <rect width={node.width} height={node.height} rx={node.role === 'paper' ? 4 : 8} />
            <text x={node.width / 2} y={node.height / 2} dominantBaseline="central" textAnchor="middle" style={{ fontSize: LABEL_PX }}>{node.text}</text>
            {node.text !== node.label && <title>{node.label}</title>}
            {node.yours && <g className="concept-yours-mark" transform={`translate(${node.width - 6},-8)`}>
              <rect x={-30} width={36} height={16} rx={8} /><text x={-12} y={8} dominantBaseline="central" textAnchor="middle">{S.yours}</text>
            </g>}
          </g>)}
        </g>
      </svg>}
    </div>
    {state.detail && <ConceptPanel detail={state.detail} topicId={topicId} names={names} jumps={jumps} onSelect={id => { select(id); setDrawing('chain') }}
      onClose={() => { select(null); if (shown === 'chain') setDrawing(null) }} onRename={name => state.rename(state.detail!.concept.id, name)} onRemove={() => state.remove(state.detail!.concept.id)}
      onMerge={into => state.merge(state.detail!.concept.id, into)} onSearch={state.search} />}
  </div>
}
