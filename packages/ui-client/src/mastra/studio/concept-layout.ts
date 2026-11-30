/**
 * [INPUT]: the service's ConceptGraph (types from mastra-service studio/types.ts through data/client.ts); elkjs 0.9.3 (the bundled layered layout, no worker)
 * [OUTPUT]: Drawing, MapNode (label: the whole name; text: what fits), MapEdge (with its relation — uses, introduces, builds_on, alike — and its subject and object for the hover sentence), MapScene, Placed (with content: the box of every node, route, 「你的」 mark and ≈, which the camera opens on), Point, Box;
 *           defaultDrawing; fitLabel; the three drawings of one graph: bomScene (one paper: the concepts it used on the left, the ones it introduced on the right,
 *           the external papers it cites on the far left, the paper in the middle), chainScene (one concept in the middle, everything it transitively builds on to the left, everything
 *           built on it to the right, its alike neighbours beside it) and allScene (every drawn node and edge); placeScene (ELK layered, left to right, orthogonal routes, every edge in the layering, each node sized to its ports 10px apart so lines into one node enter apart);
 *           midpoint (half the length along a route, for the alike mark); crossings (every route segment that enters a box other than its two ends)
 * [POS]: the concept map's pure rules, outside React so tests run them; ConceptMap only draws what these return. Flow runs upstream to downstream: builds_on(from X, to Y) is drawn Y → X.
 *        A concept is the paper's product only when one of its mentions on that paper says introduced (the model's call, introducedIn); every other concept the paper mentions is used, rows from before
 *        the flag included. alike edges take part in the layering, pointed from the lower flow rank to the higher, so their ends sit in different layers and ELK routes them between layers like any
 *        other edge: no line crosses a node (crossings proves it), which centre-to-centre lines did not. The layout never fits to width:
 *        nodes keep a 12px label at zoom 1, so a large map pans instead of shrinking; a label wider than a 260px node ends in an ellipsis (fitLabel) and the node keeps the whole name
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import ELK from 'elkjs/lib/elk.bundled.js'
import type { ConceptEdge, ConceptGraph, ConceptNode } from '../data/client.ts'

export type Drawing = 'bom' | 'chain' | 'all'
export type NodeRole = 'paper' | 'consumed' | 'produced' | 'external' | 'center' | 'up' | 'down' | 'alike' | 'node'
export interface MapNode { id: string; label: string; text: string; role: NodeRole; external: boolean; yours: boolean; depth: number }
export type Relation = 'uses' | 'introduces' | 'builds_on' | 'alike'
export interface MapEdge { id: string; from: string; to: string; line: 'solid' | 'dashed'; tone: 'builds' | 'alike' | 'feeds'; relation: Relation; subject: string; object: string }
export interface Point { x: number; y: number }
export interface Box { id: string; x: number; y: number; width: number; height: number }
export interface MapScene { drawing: Drawing; nodes: MapNode[]; edges: MapEdge[]; selected: string | null }
export interface Placed { nodes: (MapNode & Box)[]; edges: (MapEdge & { points: Point[] })[]; content: Omit<Box, 'id'> }

export const LABEL_PX = 12
const NODE_H = 32, PAD_X = 14, MARGIN = 24, MAX_W = 260, PORT_GAP = 10, MARK_RISE = 8, ALIKE_R = 7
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
  const line = edge.status === 'sourced' ? 'solid' : 'dashed', ends = { subject: edge.from, object: edge.to }
  return edge.kind === 'alike' ? { id: edge.id, from: edge.from, to: edge.to, line, tone: 'alike', relation: 'alike', ...ends }
    : { id: edge.id, from: edge.to, to: edge.from, line, tone: 'builds', relation: 'builds_on', ...ends }
}
function between(graph: ConceptGraph, ids: Set<string>) { return graph.edges.filter(edge => ids.has(edge.from) && ids.has(edge.to)).map(asEdge) }

export function bomScene(graph: ConceptGraph, itemId: string, title: string): MapScene {
  const mentioned = graph.concepts.filter(node => node.items.includes(itemId))
  const produced = (node: ConceptNode) => !node.external && node.introducedIn.includes(itemId)
  const nodes: MapNode[] = [{ id: paperId(itemId), label: title, text: fitLabel(title), role: 'paper', external: false, yours: false, depth: 0 }]
  const edges: MapEdge[] = []
  for (const node of mentioned) {
    const role: NodeRole = node.external ? 'external' : produced(node) ? 'produced' : 'consumed'
    nodes.push(asNode(node, role))
    const feed = { id: `feed:${node.id}`, line: 'solid', tone: 'feeds', subject: paperId(itemId), object: node.id } as const
    edges.push(role === 'produced' ? { ...feed, from: paperId(itemId), to: node.id, relation: 'introduces' } : { ...feed, from: node.id, to: paperId(itemId), relation: 'uses' })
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

function flowRank(scene: MapScene) {
  const rank = new Map(scene.nodes.map(node => [node.id, 0]))
  const flow = scene.edges.filter(edge => edge.tone !== 'alike')
  for (let round = 0; round < scene.nodes.length; round++)
    for (const edge of flow) if ((rank.get(edge.to) ?? 0) < (rank.get(edge.from) ?? 0) + 1) rank.set(edge.to, (rank.get(edge.from) ?? 0) + 1)
  return rank
}

function along(edge: MapEdge, rank: Map<string, number>) {
  if (edge.tone !== 'alike') return [edge.from, edge.to]
  return (rank.get(edge.to) ?? 0) < (rank.get(edge.from) ?? 0) ? [edge.to, edge.from] : [edge.from, edge.to]
}

export async function placeScene(scene: MapScene): Promise<Placed> {
  const rank = flowRank(scene)
  const laid = await elk.layout({
    id: 'root',
    layoutOptions: { 'elk.algorithm': 'layered', 'elk.direction': 'RIGHT', 'elk.edgeRouting': 'ORTHOGONAL', 'elk.spacing.nodeNode': '20', 'elk.layered.spacing.nodeNodeBetweenLayers': '56',
      'elk.spacing.edgeNode': '14', 'elk.layered.spacing.edgeNodeBetweenLayers': '14',
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES', 'elk.padding': `[top=${MARGIN},left=${MARGIN},bottom=${MARGIN},right=${MARGIN}]` },
    children: scene.nodes.map(node => {
      const width = labelWidth(node.label)
      return { id: node.id, width, height: NODE_H, layoutOptions: { 'elk.nodeSize.constraints': '[PORTS, MINIMUM_SIZE]', 'elk.nodeSize.minimum': `(${width},${NODE_H})`, 'elk.spacing.portPort': `${PORT_GAP}` } }
    }),
    edges: scene.edges.map(edge => { const [source, target] = along(edge, rank); return { id: edge.id, sources: [source!], targets: [target!] } }),
  })
  const box = new Map((laid.children ?? []).map(child => [child.id, child]))
  const nodes = scene.nodes.map(node => { const at = box.get(node.id)!; return { ...node, x: at.x ?? 0, y: at.y ?? 0, width: at.width ?? labelWidth(node.label), height: at.height ?? NODE_H } })
  const placed = new Map(nodes.map(node => [node.id, node]))
  const routed = new Map((laid.edges ?? []).map(edge => [edge.id, edge.sections?.[0]]))
  const edges = scene.edges.flatMap(edge => {
    const a = placed.get(edge.from), b = placed.get(edge.to)
    if (!a || !b) return []
    const section = routed.get(edge.id)
    if (!section) return []
    const points = [section.startPoint, ...(section.bendPoints ?? []), section.endPoint]
    return [{ ...edge, points: along(edge, rank)[0] === edge.from ? points : points.reverse() }]
  })
  return { nodes, edges, content: contentBox(nodes, edges) }
}

function contentBox(nodes: Placed['nodes'], edges: Placed['edges']): Omit<Box, 'id'> {
  const boxes = [...nodes.map(node => ({ left: node.x, top: node.y - (node.yours ? MARK_RISE : 0), right: node.x + node.width, bottom: node.y + node.height })),
    ...edges.flatMap(edge => edge.points.map(point => ({ left: point.x, top: point.y, right: point.x, bottom: point.y }))),
    ...edges.filter(edge => edge.tone === 'alike').map(edge => { const at = midpoint(edge.points); return { left: at.x - ALIKE_R, top: at.y - ALIKE_R, right: at.x + ALIKE_R, bottom: at.y + ALIKE_R } })]
  if (!boxes.length) return { x: 0, y: 0, width: 0, height: 0 }
  const left = Math.min(...boxes.map(box => box.left)), top = Math.min(...boxes.map(box => box.top))
  return { x: left, y: top, width: Math.max(...boxes.map(box => box.right)) - left, height: Math.max(...boxes.map(box => box.bottom)) - top }
}

export function midpoint(points: Point[]): Point {
  const lengths = points.slice(1).map((point, index) => Math.hypot(point.x - points[index]!.x, point.y - points[index]!.y))
  let rest = lengths.reduce((sum, length) => sum + length, 0) / 2
  for (const [index, length] of lengths.entries()) {
    if (rest <= length && length > 0) { const a = points[index]!, b = points[index + 1]!, t = rest / length; return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t } }
    rest -= length
  }
  return points[0] ?? { x: 0, y: 0 }
}

function cuts(a: Point, b: Point, box: Box) {
  const left = box.x, right = box.x + box.width, top = box.y, bottom = box.y + box.height
  let low = 0, high = 1
  for (const [p, q] of [[a.x - b.x, a.x - left], [b.x - a.x, right - a.x], [a.y - b.y, a.y - top], [b.y - a.y, bottom - a.y]] as const) {
    if (p === 0) { if (q <= 0) return false; continue }
    const t = q / p
    if (p < 0) low = Math.max(low, t); else high = Math.min(high, t)
    if (low >= high) return false
  }
  return true
}

export function crossings(placed: Placed): { edge: string; node: string }[] {
  return placed.edges.flatMap(edge => placed.nodes.filter(node => node.id !== edge.from && node.id !== edge.to)
    .filter(node => edge.points.slice(1).some((point, index) => cuts(edge.points[index]!, point, node))).map(node => ({ edge: edge.id, node: node.id })))
}
