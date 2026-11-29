/**
 * [INPUT]: concept-layout's pure drawings and ELK placement, the real ConceptMap with React DOM (JSDOM) over a fixed ConceptsState, concepts.css as text, the zh catalog
 * [OUTPUT]: evidence for the concept map's three drawings (2026-11-29): the default drawing (bill of materials when the shown paper has concepts, else all); the bill's node set (the paper, what it produced, what it consumed,
 *           the external papers it cites) and feed directions; the supply chain's center, transitive upstream and downstream and alike neighbours; all; line styles (builds_on drawn upstream → downstream, sourced solid,
 *           conjecture dashed, alike its own tone); ELK places upstream left of downstream; rendered: external papers carry the dashed frame, the 「你的」 mark, 12px labels at zoom 1, clicking a node enters its supply chain
 *           and selects it, an empty graph is the orrery alone with no visible text
 * [POS]: the concept map's unit layer; the browser layer is scripts/sprite/ui-assert-concepts.mts
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'
import { setTimeout as delay } from 'node:timers/promises'
import { createElement, act } from 'react'
import { JSDOM } from 'jsdom'
import { zh } from './helpers/zh.ts'
import type { ConceptGraph, ConceptNode, ConceptEdge } from '../src/mastra/data/client.ts'
import { allScene, bomScene, chainScene, defaultDrawing, LABEL_PX, labelWidth, placeScene } from '../src/mastra/studio/concept-layout.ts'
const S = zh.studio.concepts

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true })
for (const name of ['window', 'document', 'HTMLElement', 'HTMLInputElement', 'Element', 'SVGElement', 'Node', 'Text', 'DocumentFragment', 'MutationObserver', 'localStorage', 'getComputedStyle', 'navigator']) {
  Object.defineProperty(globalThis, name, { configurable: true, value: dom.window[name as keyof typeof dom.window] })
}
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window), cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window), ResizeObserver: class { observe() {} unobserve() {} disconnect() {} } })
Object.defineProperty(window, 'matchMedia', { configurable: true, value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) })
after(() => dom.window.close())
register('./helpers/tsx-loader.mjs', import.meta.url)
const { createRoot } = await import('react-dom/client')
const { ConceptMap } = await import('../src/mastra/studio/ConceptMap.tsx')

const paper = (itemId: string, quote = 'a quote long enough') => ({ kind: 'paper' as const, itemId, page: 1, quote })
const node = (id: string, name: string, defined: string, items: string[], extra: Partial<ConceptNode> = {}): ConceptNode => ({
  id, name, aliases: [], external: false, definition: { text: name, source: paper(defined) }, nameBy: 'ai', createdAt: '', updatedAt: '', mentions: items.length, topics: ['t'], items,
  depth: { read: false, asked: false, yours: false }, ...extra,
})
const edge = (id: string, from: string, to: string, kind: ConceptEdge['kind'], status: ConceptEdge['status']): ConceptEdge => ({ id, from, to, kind, status, by: 'ai', sources: [], step: null, createdAt: '' })
const graph: ConceptGraph = {
  concepts: [
    node('c1', '自注意力', 'att', ['att', 'rof'], { depth: { read: true, asked: true, yours: false } }),
    node('c2', '循环神经网络', 'old', ['att']),
    node('c3', 'Transformer', 'rof', ['rof'], { external: true }),
    node('c4', '旋转位置编码', 'rof', ['rof'], { depth: { read: false, asked: false, yours: true } }),
  ],
  edges: [edge('e1', 'c4', 'c1', 'builds_on', 'sourced'), edge('e2', 'c1', 'c2', 'alike', 'conjecture'), edge('e3', 'c1', 'c2', 'builds_on', 'conjecture')],
}
const ids = (items: { id: string }[]) => items.map(item => item.id).sort()
const roles = (items: { id: string; role: string }[]) => Object.fromEntries(items.map(item => [item.id, item.role]))

test('默认画法：展示中的论文有概念时是物料清单，否则是全部', () => {
  assert.equal(defaultDrawing(true), 'bom')
  assert.equal(defaultDrawing(false), 'all')
})

test('物料清单：论文居中，产出、消耗与引用的外部论文；方向从上游流向下游；默认不选中', () => {
  const att = bomScene(graph, 'att', 'Attention')
  assert.deepEqual(ids(att.nodes), ['c1', 'c2', 'paper:att'])
  assert.deepEqual(roles(att.nodes), { 'paper:att': 'paper', c1: 'produced', c2: 'consumed' })
  assert.equal(att.selected, null)
  assert.deepEqual(att.edges.filter(item => item.tone === 'feeds').map(item => [item.from, item.to]).sort(), [['c2', 'paper:att'], ['paper:att', 'c1']])
  const rof = bomScene(graph, 'rof', 'RoFormer')
  assert.deepEqual(roles(rof.nodes), { 'paper:rof': 'paper', c1: 'consumed', c3: 'external', c4: 'produced' })
  assert.equal(rof.nodes.find(item => item.id === 'c3')!.external, true)
  assert.deepEqual(rof.edges.filter(item => item.tone === 'builds').map(item => [item.from, item.to, item.line]), [['c1', 'c4', 'solid']], 'builds_on(c4 → c1) is drawn from upstream c1 to c4')
})

test('供应链：中心选中，上游与下游按 builds_on 传递，alike 邻居在旁', () => {
  const chain = chainScene(graph, 'c1')
  assert.equal(chain.selected, 'c1')
  assert.deepEqual(roles(chain.nodes), { c1: 'center', c2: 'up', c4: 'down' })
  const far = chainScene(graph, 'c4')
  assert.deepEqual(roles(far.nodes), { c4: 'center', c1: 'up', c2: 'up' }, 'upstream is transitive')
  assert.deepEqual(chainScene(graph, 'gone'), { drawing: 'chain', nodes: [], edges: [], selected: null })
})

test('全部：每个节点与每条线；线型 sourced 实线、conjecture 虚线、alike 另一种色', () => {
  const all = allScene(graph, 'c3')
  assert.deepEqual(ids(all.nodes), ['c1', 'c2', 'c3', 'c4'])
  assert.equal(all.selected, 'c3')
  assert.equal(allScene(graph, 'nope').selected, null)
  assert.deepEqual(Object.fromEntries(all.edges.map(item => [item.id, [item.tone, item.line]])), { e1: ['builds', 'solid'], e2: ['alike', 'dashed'], e3: ['builds', 'dashed'] })
  assert.equal(all.nodes.find(item => item.id === 'c3')!.role, 'external')
  assert.equal(all.nodes.find(item => item.id === 'c4')!.yours, true)
  assert.equal(all.nodes.find(item => item.id === 'c1')!.depth, 2)
})

test('ELK 布局：上游在左、下游在右；物料清单里消耗 < 论文 < 产出；alike 不参与分层', async () => {
  const x = (placed: Awaited<ReturnType<typeof placeScene>>, id: string) => placed.nodes.find(item => item.id === id)!.x
  const bom = await placeScene(bomScene(graph, 'rof', 'RoFormer'))
  assert.ok(x(bom, 'c1') < x(bom, 'paper:rof') && x(bom, 'paper:rof') < x(bom, 'c4'), JSON.stringify(bom.nodes.map(item => [item.id, item.x])))
  assert.ok(x(bom, 'c3') < x(bom, 'paper:rof'))
  const chain = await placeScene(chainScene(graph, 'c1'))
  assert.ok(x(chain, 'c2') < x(chain, 'c1') && x(chain, 'c1') < x(chain, 'c4'))
  assert.ok(chain.edges.every(item => item.points.length >= 2))
  assert.ok(bom.width > 0 && bom.height > 0)
  const long = bomScene(graph, 'rof', 'Self-attention relates different positions of a single sequence We compare against recurrent and convolutional layers')
  const card = long.nodes.find(item => item.role === 'paper')!
  assert.ok(card.text.endsWith('…') && card.text.length < card.label.length, 'a long title ends in an ellipsis and keeps the whole name')
  assert.ok(labelWidth(card.label) <= 260)
})

test('渲染：外部论文虚框、你的标记、12px 标签；点节点进入它的供应链并选中；空图只有物件', { timeout: 30000 }, async () => {
  const css = readFileSync(new URL('../src/mastra/studio/concepts.css', import.meta.url), 'utf8')
  assert.match(css, /\.concept-node\.is-external > rect \{[^}]*stroke-dasharray/)
  assert.match(css, /\.concept-edge-line\.is-dashed \{[^}]*stroke-dasharray/)
  assert.match(css, /\.concept-edge-line\.is-alike \{[^}]*var\(--info\)/)
  assert.ok(LABEL_PX >= 11)
  const element = document.createElement('div'); document.body.append(element)
  const root = createRoot(element)
  let selected: string | null = null
  const render = (state: { graph: ConceptGraph; loaded: boolean }) => act(async () => root.render(createElement(ConceptMap, {
    state: { ...state, error: '', selected, detail: null, select: (id: string | null) => { selected = id }, rename: async () => null, remove: async () => null },
    topicId: 't', paper: 'rof', titles: new Map([['rof', 'RoFormer']]), jumps: { onLand() {}, onOpenSource() {}, onConversation() {} },
  })))
  const until = async (check: () => boolean, message: string) => { const limit = Date.now() + 10000; while (!check()) { if (Date.now() > limit) throw new Error(message); await act(async () => { await delay(20) }) } }
  await render({ graph, loaded: true })
  await until(() => element.querySelectorAll('[data-testid=concept-node]').length === 4, 'the bill of materials draws')
  assert.equal(element.querySelector('.concept-map')!.getAttribute('data-drawing'), 'bom')
  assert.equal(element.querySelector('[role=tab][aria-selected=true]')!.textContent, S.drawing.bom)
  assert.ok(element.querySelector('.concept-node.is-external[data-id=c3]'), 'the external paper carries the dashed frame class')
  assert.equal(element.querySelector('.concept-node[data-id=c4] .concept-yours-mark text')!.textContent, S.yours)
  assert.ok([...element.querySelectorAll<SVGTextElement>('.concept-node > text')].every(text => text.style.fontSize === `${LABEL_PX}px`))
  assert.ok(element.querySelector('[data-testid=concept-edge][data-tone=builds][data-line=solid]'))
  await act(async () => { element.querySelector<SVGGElement>('.concept-node[data-id=c1]')!.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
  assert.equal(selected, 'c1')
  await render({ graph, loaded: true })
  await until(() => element.querySelector('.concept-map')!.getAttribute('data-drawing') === 'chain', 'a click enters the supply chain')
  await until(() => !!element.querySelector('.concept-node.is-selected[data-id=c1]'), 'the center is selected')
  await render({ graph: { concepts: [], edges: [] }, loaded: true })
  assert.equal(element.querySelector('.studio-later.concept-empty')!.getAttribute('aria-label'), S.empty)
  assert.ok(element.querySelector('.studio-later-object svg.iso-cork'), 'the orrery alone')
  assert.equal([...element.querySelectorAll('.studio-later *:not(svg, svg *)')].filter(item => !item.closest('.studio-later-object') && item.textContent?.trim()).length, 0, 'no visible text outside the object')
  await act(async () => root.unmount())
})
