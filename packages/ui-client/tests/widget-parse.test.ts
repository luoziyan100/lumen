/**
 * show-widget 围栏解析与 sanitize 轻测。
 * npm test -w packages/ui-client
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { register } from 'node:module'
import { JSDOM } from 'jsdom'
import { extractWidgetCodePartial, parseShowWidgets } from '../src/components/widget/parseShowWidget.ts'
import { sanitizeForIframe, sanitizeForStreaming, truncateOpenScript } from '../src/components/widget/sanitize.ts'
import { hoistInlineScripts } from '../src/components/widget/hoistScripts.ts'
import { widgetScriptUrl } from '../src/components/widget/origin.ts'
import { readFileSync } from 'node:fs'
import { nextWidgetHeight } from '../src/components/widget/height.ts'

register('./helpers/tsx-loader.mjs', import.meta.url)
const { buildReceiverSrcdoc, WIDGET_FINALIZE } = await import('../src/components/widget/receiver.ts')

describe('parseShowWidgets', () => {
  it('纯文本原样一段', () => {
    const segs = parseShowWidgets('你好')
    assert.equal(segs.length, 1)
    assert.equal(segs[0]?.kind, 'text')
  })

  it('闭合围栏拆出 widget', () => {
    const md = '先看图\n\n```show-widget\n{"title":"T","widget_code":"<svg></svg>"}\n```\n\n后文'
    const segs = parseShowWidgets(md)
    assert.equal(segs.filter((s) => s.kind === 'text').length, 2)
    const w = segs.find((s) => s.kind === 'widget')
    assert.ok(w && w.kind === 'widget')
    assert.equal(w.closed, true)
    assert.equal(w.title, 'T')
    assert.equal(w.widgetCode, '<svg></svg>')
  })

  it('未闭合围栏 closed=false', () => {
    const md = '```show-widget\n{"title":"X","widget_code":"<div>a'
    const segs = parseShowWidgets(md)
    const w = segs.find((s) => s.kind === 'widget')
    assert.ok(w && w.kind === 'widget')
    assert.equal(w.closed, false)
    assert.match(w.widgetCode, /<div>a/)
  })
})

describe('extractWidgetCodePartial', () => {
  it('反转义换行', () => {
    const { widgetCode } = extractWidgetCodePartial('{"widget_code":"<div>\\n</div>"}')
    assert.equal(widgetCode, '<div>\n</div>')
  })
})

describe('sanitize', () => {
  it('流式剥 script 与 on*', () => {
    const out = sanitizeForStreaming('<div onclick="x()">a</div><script>evil()</script>')
    assert.ok(!out.includes('script'))
    assert.ok(!out.includes('onclick'))
    assert.ok(out.includes('<div'))
  })

  it('未闭合 script 截断', () => {
    const { html, truncated } = truncateOpenScript('<div>ok</div><script>var x=')
    assert.equal(truncated, true)
    assert.equal(html, '<div>ok</div>')
  })

  it('HT-c: sanitizeForIframe 终态保留 script(证伪「finalize 前被剥」)', () => {
    const src = '<div id="x">before-script</div><script>document.getElementById("x").textContent="SCRIPT_RAN"</script>'
    const out = sanitizeForIframe(src)
    assert.match(out, /<script>/)
    assert.match(out, /SCRIPT_RAN/)
    assert.match(out, /before-script/)
  })
})

describe('hoistInlineScripts', () => {
  it('内联改 lumenwidget src,CDN src 不动', async () => {
    const html = '<div></div><script src="https://cdn.jsdelivr.net/x.js"></script><script>foo()</script>'
    const out = await hoistInlineScripts(html, async () => '7')
    assert.match(out, /cdn\.jsdelivr\.net/)
    assert.match(out, new RegExp(widgetScriptUrl('7').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    assert.ok(!out.includes('foo()'))
  })

  it('非 JS 数据块（如 application/json）原样保留，type="module" 保留类型且支持带空白的闭合标签', async () => {
    const put: string[] = []
    const html = '<script type="application/json" id="d">{"v":42}</script><script type="module">export const x = 1</script ><script>run()</script>'
    const out = await hoistInlineScripts(html, async (code) => { put.push(code); return String(put.length) })
    assert.equal(put.length, 2)
    assert.ok(out.includes('<script type="application/json" id="d">{"v":42}</script>'))
    assert.ok(out.includes(`<script type="module" src="${widgetScriptUrl('1')}"></script>`))
    assert.ok(out.includes(`<script src="${widgetScriptUrl('2')}"></script>`))
  })
})

describe('receiver 走查仪表', () => {
  it('源模板含 CSP/error/finalize 打点(避免 node 直引 receiver→sanitize 无扩展名)', () => {
    const src = readFileSync(
      new URL('../src/components/widget/receiver.ts', import.meta.url),
      'utf8',
    )
    assert.match(src, /lumen-widget:diag/)
    assert.match(src, /securitypolicyviolation/)
    assert.match(src, /_diag\('finalize'/)
    assert.match(src, /lumenwidget:/)
  })

  it('同内容终态只初始化一次，单事件只触发一次', async () => {
    const html = '<button id="b">go</button><script>window.__runs=(window.__runs||0)+1;document.addEventListener("click",function(){window.__clicks=(window.__clicks||0)+1})</script>'
    const srcdoc = buildReceiverSrcdoc('', false)
    const dom = new JSDOM(srcdoc, {
      runScripts: 'dangerously',
      pretendToBeVisual: true,
      beforeParse(window) {
        window.ResizeObserver = class { observe() {} disconnect() {} } as unknown as typeof window.ResizeObserver
      },
    })
    try {
      dom.window.postMessage({ type: WIDGET_FINALIZE, html, generation: 1 }, '*')
      dom.window.postMessage({ type: WIDGET_FINALIZE, html, generation: 1 }, '*')
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      assert.equal((dom.window as typeof dom.window & { __runs?: number }).__runs, 1)
      dom.window.document.getElementById('b')?.dispatchEvent(new dom.window.Event('click', { bubbles: true }))
      assert.equal((dom.window as typeof dom.window & { __clicks?: number }).__clicks, 1)
    } finally {
      dom.window.close()
    }
  })

  it('非 JS 数据脚本留在 DOM 中，后续脚本可直接按 id 读取', async () => {
    const html = '<script type="application/json" id="payload">{"v":42}</script><script>window.__val=JSON.parse(document.getElementById("payload").textContent).v</script>'
    const srcdoc = buildReceiverSrcdoc('', false)
    const dom = new JSDOM(srcdoc, {
      runScripts: 'dangerously',
      pretendToBeVisual: true,
      beforeParse(window) {
        window.ResizeObserver = class { observe() {} disconnect() {} } as unknown as typeof window.ResizeObserver
      },
    })
    try {
      dom.window.postMessage({ type: WIDGET_FINALIZE, html, generation: 1 }, '*')
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      assert.equal((dom.window as typeof dom.window & { __val?: number }).__val, 42)
    } finally {
      dom.window.close()
    }
  })
})

describe('nextWidgetHeight', () => {
  it('流式只增不减(防闪烁)', () => {
    assert.equal(nextWidgetHeight(800, 500, { streaming: true, first: false }), 800)
    assert.equal(nextWidgetHeight(500, 800, { streaming: true, first: false }), 800)
  })
  it('终态允许收缩(进出阅读器后消空白)', () => {
    assert.equal(nextWidgetHeight(800, 500, { streaming: false, first: false }), 500)
  })
  it('首帧跟测量', () => {
    assert.equal(nextWidgetHeight(120, 640, { streaming: true, first: true }), 640)
  })
})
