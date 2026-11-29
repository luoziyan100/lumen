/**
 * [INPUT]: the service's ConceptGraph (types from mastra-service studio/types.ts through data/client.ts); elkjs 0.9.3 (the bundled layered layout, no worker)
 * [OUTPUT]: Drawing, MapNode (label: the whole name; text: what fits), MapEdge, MapScene, Placed; defaultDrawing; fitLabel; the three drawings of one graph: bomScene (one paper: the concepts it consumed on the left, the ones it produced on the right,
 *           the external papers it cites on the far left, the paper in the middle), chainScene (one concept in the middle, everything it transitively builds on to the left, everything
 *           built on it to the right, its alike neighbours beside it) and allScene (every drawn node and edge); placeScene (ELK layered, left to right, alike edges kept out of the layering)
 * [POS]: the concept map's pure rules, outside React so tests run them; ConceptMap only draws what these return. Flow runs upstream to downstream: builds_on(from X, to Y) is drawn Y → X.
 *        A concept is the paper's product when its definition cites that paper and it is not external; every other concept the paper mentions is consumed. The layout never fits to width:
 *        nodes keep a 12px label at zoom 1, so a large map pans instead of shrinking; a label wider than a 260px node ends in an ellipsis (fitLabel) and the node keeps the whole name
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import ELK from 'elkjs/lib/elk.bundled.js'
import type { ConceptEdge, ConceptGraph, ConceptNode } from '../data/client.ts'

export type Drawing = 'bom' | 'chain' | 'all'
export type NodeRole = 'paper' | 'consumed' | 'produced' | 'external' | 'center' | 'up' | 'down' | 'alike' | 'node'
export interface MapNode { id: string; label: string; text: string; role: NodeRole; external: boolean; yours: boolean; depth: number }
export interface MapEdge { id: string; from: string; to: string; line: 'solid' | 'dashed'; tone: 'builds' | 'alike' | 'feeds' }
export interface MapScene { drawing: Drawing; nodes: MapNode[]; edges: MapEdge[]; selected: string | null }
export interface Placed { nodes: (MapNode & { x: number; y: number; width: number; height: number })[]; edges: (MapEdge & { points: { x: number; y: number }[] })[]; width: number; height: number }

export const LABEL_PX = 12
const NODE_H = 32, PAD_X = 14, MARGIN = 24, MAX_W = 260
const glyph = (char: string) => /[⺀-￯]/.test(char) ? LABEL_PX : LABEL_PX * 0.6

export function fitLabel(label: string) {
  const room = MAX_W - PAD_X * 2
  let width = 0, text = ''
  for (const char of label) {
    if (width + glyph(char) > room) return text.trimEnd() + '…'
    width += glyph(char); text += char
  }
  return label
}
const paperId = (itemId: string) => `paper:${itemId}`

export function defaultDrawing(hasReading: boolean): Drawing { return hasReading ? 'bom' : 'all' }

function depthOf(node: ConceptNode) { return Number(node.depth.read) + Number(node.depth.asked) + Number(node.depth.yours) }
function asNode(node: ConceptNode, role: NodeRole): MapNode {
  return { id: node.id, label: node.name, text: fitLabel(node.name), role: node.external && role !== 'center' ? 'external' : role, external: node.external, yours: node.depth.yours, depth: depthOf(node) }
}
function asEdge(edge: ConceptEdge): MapEdge {
  return edge.kind === 'alike' ? { id: edge.id, from: edge.from, to: edge.to, line: edge.status === 'sourced' ? 'solid' : 'dashed', tone: 'alike' }
    : { id: edge.id, from: edge.to, to: edge.from, line: edge.status === 'sourced' ? 'solid' : 'dashed', tone: 'builds' }
}
function between(graph: ConceptGraph, ids: Set<string>) { return graph.edges.filter(edge => ids.has(edge.from) && ids.has(edge.to)).map(asEdge) }

export function bomScene(graph: ConceptGraph, itemId: string, title: string): MapScene {
  const mentioned = graph.concepts.filter(node => node.items.includes(itemId))
  const produced = (node: ConceptNode) => !node.external && node.definition.source.kind === 'paper' && node.definition.source.itemId === itemId
  const nodes: MapNode[] = [{ id: paperId(itemId), label: title, text: fitLabel(title), role: 'paper', external: false, yours: false, depth: 0 }]
  const edges: MapEdge[] = []
  for (const node of mentioned) {
    const role: NodeRole = node.external ? 'external' : produced(node) ? 'produced' : 'consumed'
    nodes.push(asNode(node, role))
    edges.push(role === 'produced' ? { id: `feed:${node.id}`, from: paperId(itemId), to: node.id, line: 'solid', tone: 'feeds' } : { id: `feed:${node.id}`, from: node.id, to: paperId(itemId), line: 'solid', tone: 'feeds' })
  }
  return { drawing: 'bom', nodes, edges: [...edges, ...between(graph, new Set(mentioned.map(node => node.id)))], selected: null }
}

function reach(graph: ConceptGraph, start: string, step: (edge: ConceptEdge) => [string, string]) {
  const seen = new Set<string>(), queue = [start]
  while (queue.length) {
    const at = queue.shift()!
    for (const edge of graph.edges) {
      if (edge.kind !== 'builds_on') continue
      const [here, next] = step(edge)
      if (here === at && next !== start && !seen.has(next)) { seen.add(next); queue.push(next) }
    }
  }
  return seen
}

export function chainScene(graph: ConceptGraph, centerId: string): MapScene {
  const byId = new Map(graph.concepts.map(node => [node.id, node]))
  const center = byId.get(centerId)
  if (!center) return { drawing: 'chain', nodes: [], edges: [], selected: null }
  const up = reach(graph, centerId, edge => [edge.from, edge.to]), down = reach(graph, centerId, edge => [edge.to, edge.from])
  const alike = new Set(graph.edges.filter(edge => edge.kind === 'alike' && (edge.from === centerId || edge.to === centerId)).map(edge => edge.from === centerId ? edge.to : edge.from))
  const nodes: MapNode[] = [asNode(center, 'center')]
  const add = (ids: Set<string>, role: NodeRole) => { for (const id of ids) { const node = byId.get(id); if (node && !nodes.some(item => item.id === id)) nodes.push(asNode(node, role)) } }
  add(up, 'up'); add(down, 'down'); add(alike, 'alike')
  return { drawing: 'chain', nodes, edges: between(graph, new Set(nodes.map(node => node.id))), selected: centerId }
}

export function allScene(graph: ConceptGraph, selected: string | null = null): MapScene {
  return { drawing: 'all', nodes: graph.concepts.map(node => asNode(node, 'node')), edges: graph.edges.map(asEdge), selected: selected && graph.concepts.some(node => node.id === selected) ? selected : null }
}

export function labelWidth(label: string) {
  let width = 0
  for (const char of fitLabel(label)) width += glyph(char)
  return Math.ceil(Math.min(Math.max(width + PAD_X * 2, 56), MAX_W))
}

const elk = new ELK()

export async function placeScene(scene: MapScene): Promise<Placed> {
  const layered = scene.edges.filter(edge => edge.tone !== 'alike')
  const laid = await elk.layout({
    id: 'root',
    layoutOptions: { 'elk.algorithm': 'layered', 'elk.direction': 'RIGHT', 'elk.edgeRouting': 'SPLINES', 'elk.spacing.nodeNode': '20', 'elk.layered.spacing.nodeNodeBetweenLayers': '56',
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES', 'elk.padding': `[top=${MARGIN},left=${MARGIN},bottom=${MARGIN},right=${MARGIN}]` },
    children: scene.nodes.map(node => ({ id: node.id, width: labelWidth(node.label), height: NODE_H })),
    edges: layered.map(edge => ({ id: edge.id, sources: [edge.from], targets: [edge.to] })),
  })
  const box = new Map((laid.children ?? []).map(child => [child.id, child]))
  const nodes = scene.nodes.map(node => { const at = box.get(node.id)!; return { ...node, x: at.x ?? 0, y: at.y ?? 0, width: at.width ?? labelWidth(node.label), height: at.height ?? NODE_H } })
  const placed = new Map(nodes.map(node => [node.id, node]))
  const routed = new Map((laid.edges ?? []).map(edge => [edge.id, edge.sections?.[0]]))
  const edges = scene.edges.flatMap(edge => {
    const a = placed.get(edge.from), b = placed.get(edge.to)
    if (!a || !b) return []
    const section = routed.get(edge.id)
    const points = section ? [section.startPoint, ...(section.bendPoints ?? []), section.endPoint] : [{ x: a.x + a.width / 2, y: a.y + a.height / 2 }, { x: b.x + b.width / 2, y: b.y + b.height / 2 }]
    return [{ ...edge, points }]
  })
  return { nodes, edges, width: laid.width ?? 0, height: laid.height ?? 0 }
}
