/**
 * [INPUT]: the real components/Tips with React DOM (JSDOM), the pointer path (elementFromPoint stubbed, as JSDOM has no layout)
 * [OUTPUT]: evidence that the app's one tooltip layer takes an svg element only by an explicit data-tip (a concept-map line shows its sentence and keeps the attribute after hiding),
 *           while an svg element with a title stays the svg's own and an HTML title still shows and comes back
 * [POS]: the unit layer of Tips; the browser layers (ui-assert-objects for the view tabs, ui-assert-concepts for the lines) check placement and keyboard focus
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { register } from 'node:module'
import { setTimeout as delay } from 'node:timers/promises'
import { createElement, act } from 'react'
import { JSDOM } from 'jsdom'

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true })
for (const name of ['window', 'document', 'HTMLElement', 'Element', 'SVGElement', 'Node', 'DocumentFragment', 'MutationObserver', 'getComputedStyle', 'navigator']) {
  Object.defineProperty(globalThis, name, { configurable: true, value: dom.window[name as keyof typeof dom.window] })
}
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window), cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window) })
after(() => dom.window.close())
register('./helpers/tsx-loader.mjs', import.meta.url)
const { createRoot } = await import('react-dom/client')
const { Tips } = await import('../src/components/Tips.tsx')

test('Tips：svg 内只认显式 data-tip（概念图的线），带 title 的 svg 元素不接管；HTML 的 title 照旧', { timeout: 10000 }, async () => {
  document.body.innerHTML = `<div id="host"></div><svg><g id="line" data-tip="RoFormer 用到了 自注意力" tabindex="0"><path id="hit" d="M0,0 L10,0" /></g><path id="own" title="svg 自己的" d="M0,0 L1,1" /></svg><button id="html" title="复制">x</button>`
  const root = createRoot(document.getElementById('host')!)
  await act(async () => root.render(createElement(Tips)))
  let under: Element | null = null
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => under })
  const point = async (id: string | null) => {
    under = id ? document.getElementById(id) : document.body
    await act(async () => { document.dispatchEvent(new window.PointerEvent('pointermove', { clientX: 1, clientY: 1, pointerType: 'mouse' })); await delay(420) })
  }
  const shown = () => document.querySelector('.lumen-tip .kumo-tooltip-popup')?.textContent ?? null

  await point('hit')
  assert.equal(shown(), 'RoFormer 用到了 自注意力', 'the line shows its sentence')
  await point(null)
  assert.equal(shown(), null)
  assert.equal(document.getElementById('line')!.getAttribute('data-tip'), 'RoFormer 用到了 自注意力', 'the explicit data-tip stays on the svg element')
  assert.equal(document.getElementById('line')!.hasAttribute('title'), false, 'and never turns into a title')
  await point('hit')
  assert.equal(shown(), 'RoFormer 用到了 自注意力', 'it shows again')

  await point('own')
  assert.equal(shown(), null, 'an svg title is the svg\'s own')
  await point('html')
  assert.equal(shown(), '复制', 'an HTML title still shows')
  assert.equal(document.getElementById('html')!.hasAttribute('title'), false, 'borrowed while shown')
  await point(null)
  assert.equal(document.getElementById('html')!.getAttribute('title'), '复制', 'and given back')
  await act(async () => root.unmount())
})
