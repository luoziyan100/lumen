/**
 * [INPUT]: visual-check's checkVisualHtml; studio/errors's StudioError (the refusal's rule sits in params.rule)
 * [OUTPUT]: evidence for the color rule (2026-11-30): hex, rgb/rgba, hsl/hsla and CSS named colors are refused in <style>, style attributes, SVG color attributes, element.style,
 *           style.setProperty, cssText, setAttribute and d3's attr/style, Object.assign onto a style, a canvas fillStyle and markup inside a script string; a kit argument is refused
 *           only for a hex or a color function, since 'red' or 'ink-3' there is a theme name. Each refusal names the page line and the variable to use (var(--lm-*), stage.color(名)
 *           for a canvas, a theme name for the kit). transparent, currentColor, inherit, var() without a fixed fallback, url(#…), selectors, comments and data attributes pass
 * [POS]: the color rule's unit proof beside visuals.test.ts (which runs the handbook example through the same check); the theme switch in a running page is asserted in ui-assert-visual-guard.mts
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { StudioError } from '../../src/studio/errors.ts'
import { checkVisualHtml } from '../../src/studio/visual-check.ts'

const INPUT = { visible: {}, sealedPaths: [], answers: {} }

function page(markup: string, code = '') {
  return `<!doctype html>\n<html><head><style>.lm-stage { min-height: 200px }</style></head>\n<body>\n<div class="lm-shell"><main class="lm-main">${markup}</main></div>\n`
    + `<script type="module">\nimport { stage, legend, glyph } from '@lumen/kit'\nawait stage.ready({ title: 't' })\nconst el = document.body, ctx = {}\n${code}\nstage.rendered()\n</script>\n</body></html>`
}

function refused(html: string, found: string, use: string) {
  const line = html.split('\n').findIndex(row => row.includes(found)) + 1
  assert.throws(() => checkVisualHtml(html, INPUT), (error: unknown) => {
    assert.ok(error instanceof StudioError && error.params?.rule === 'color', String(error))
    assert.ok(error.message.includes(`第 ${line} 行`), `${found}: ${error.message}`)
    assert.ok(error.message.includes(`「${found}」`), `${found}: ${error.message}`)
    assert.ok(error.message.includes(`改成 ${use}`), `${found} → ${use}: ${error.message}`)
    return true
  })
}

test('color rule: every form of a fixed color is refused in markup and CSS, with its line and the variable to use', () => {
  refused(page('<style>\n.x { color: #c23b33 }\n</style>'), '#c23b33', 'var(--lm-red)')
  refused(page('<style>\n@media (min-width: 1px) {\n  .x { border: 1px solid #3d6fd6aa }\n}\n</style>'), '#3d6fd6aa', 'var(--lm-blue)')
  refused(page('<div\n  style="padding: 4px; background: rgb(240, 240, 240)"></div>'), 'rgb(240, 240, 240)', 'var(--lm-paper)')
  refused(page('<svg><rect\n fill="rgba(0, 0, 0, .5)"/></svg>'), 'rgba(0, 0, 0, .5)', 'var(--lm-ink)')
  refused(page('<svg><line stroke="hsl(220, 65%, 54%)"/></svg>'), 'hsl(220, 65%, 54%)', 'var(--lm-blue)')
  refused(page('<svg><stop stop-color="hsla(150, 50%, 90%, 1)"/></svg>'), 'hsla(150, 50%, 90%, 1)', 'var(--lm-green-soft)')
  refused(page('<svg><circle fill="Black"/></svg>'), 'Black', 'var(--lm-ink)')
  refused(page('<svg><circle fill="steelblue"/></svg>'), 'steelblue', 'var(--lm-*)')
  refused(page('<style>.x { color: var(--lm-ink, #333) }</style>'), '#333', 'var(--lm-ink)')
  refused(page('<style>:root { --mine: oklch(70% 0.1 30) }</style>'), 'oklch(70% 0.1 30)', 'var(--lm-*)')
})

test('color rule: every style sink in a script is checked, a canvas is pointed at stage.color and a kit argument at a theme name', () => {
  refused(page('', "el.style.color = 'red'"), 'red', 'var(--lm-red)')
  refused(page('', "el.style['border-color'] = 'orange'"), 'orange', 'var(--lm-accent)')
  refused(page('', "el.style.setProperty('border-color', '#333')"), '#333', 'var(--lm-ink)')
  refused(page('', "el.style.cssText = 'margin: 0; color: white'"), 'white', 'var(--lm-paper)')
  refused(page('', "el.setAttribute('fill', '#7a4fc0')"), '#7a4fc0', 'var(--lm-violet)')
  refused(page('', "el.setAttribute('style', 'stroke: #b58a12')"), '#b58a12', 'var(--lm-yellow)')
  refused(page('', "const d3 = { attr() { return d3 }, style() { return d3 } }\nd3.attr('x', 1).attr('stroke', '#2f8a57')"), '#2f8a57', 'var(--lm-green)')
  refused(page('', "const d3 = { style() { return d3 } }\nd3.style('fill', 'gold')"), 'gold', 'var(--lm-yellow)')
  refused(page('', "Object.assign(el.style, { padding: '2px', color: 'navy' })"), 'navy', 'var(--lm-blue)')
  refused(page('', "ctx.fillStyle = '#c8682a'"), '#c8682a', "stage.color('accent')")
  refused(page('', 'const x = 1\nel.innerHTML = `<b style="width: ${x}px; color: #eeeeee">${x}</b>`'), '#eeeeee', 'var(--lm-paper)')
  refused(page('', "el.insertAdjacentHTML('beforeend', '<svg><path stroke=\"tomato\"/></svg>')"), 'tomato', 'var(--lm-*)')
  refused(page('<div id="legend"></div>', "legend(el, { rows: [{ sym: 'a', glyph: glyph.line({ color: '#f3dcc8' }), text: 'a' }] })"), '#f3dcc8', "'accent-soft'")
})

test('color rule: theme variables, the three keywords, theme names in kit arguments and look-alikes all pass', () => {
  const markup = [
    '<style>',
    '/* old: #ffffff */',
    '#scene:not(.red) { color: var(--lm-ink); background: color-mix(in srgb, var(--lm-panel) 94%, transparent); white-space: nowrap; animation-name: red-pulse }',
    '.y { border-color: currentColor; color: inherit; fill: transparent; font-family: "Black Ops", serif }',
    '</style>',
    '<a href="#top">top</a>',
    '<svg><rect fill="var(--lm-red)" stroke="none"/><rect fill="url(#grad)" stroke="currentColor"/><stop stop-color="var(--lm-blue-soft)"/></svg>',
    '<div style="color: var(--lm-violet-soft); border: 1px solid var(--lm-line)" data-color="red" class="red"></div>',
  ].join('\n')
  const code = [
    '// el.style.color = "#f00"',
    "el.style.color = 'var(--lm-green)'",
    "el.style.background = 'transparent'",
    "el.setAttribute('class', 'red')",
    "el.dataset.color = 'blue'",
    "ctx.fillStyle = stage.color('blue')",
    "ctx.strokeStyle = 'currentColor'",
    "legend(el, { rows: [{ sym: 'a', glyph: glyph.line({ color: 'red' }), text: 'a < b' }, { sym: 'b', glyph: glyph.dash({ color: 'ink-3' }), text: 'b' }] })",
    "const label = '#1 号样本'",
    "el.innerHTML = '<b class=\"lm-chip\">a</b>'",
  ].join('\n')
  assert.doesNotThrow(() => checkVisualHtml(page(markup, code), INPUT))
})
