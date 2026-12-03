/**
 * [INPUT]: a self-contained isolated fixture service (real Controller + controllable model: plain replies, sediment_quote of a seeded sentence, a quote that is not the user's words) and the vite dev page on PORT (default 5198);
 *          the root comes from LUMEN_ASSERT_ROOT (default /tmp/lumen-takeaway-data) through assert-env.ts
 * [OUTPUT]: browser evidence for task 2026-12-03-lumen-takeaway-command (Chromium; 1440×900 and 1100×760, each light and dark, zh): the slash menu's fixed takeaway row on top (only for a `/` + takeaway prefix),
 *           picking it and typing `/takeaway` + Enter each send one bare `/takeaway` user message; the quote card in the conversation (struck fragments from the service, restore + Keep lands the final words
 *           as the entry, the card turns 「已留下」 and the Takeaways view lists it; Dismiss turns a second card 「不要了」 and the view's offer goes; a third kept in the Takeaways view turns its card 「已留下」
 *           while the dismissed one stays 「不要了」); a refused quote shows one failure line with the reason; every card and row passes elementFromPoint; page errors fail the pass
 * [POS]: run as `node --experimental-strip-types ui-assert-takeaway.mts <evidence-dir>` from packages/ui-client; an acceptance script that swaps the model network only and touches no product protocol; screenshots and takeaway.json land in the evidence directory, never in the repo
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { chromium } from '/tmp/lumen-s0-pw/node_modules/playwright-core/index.mjs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { assertPortFree, assertRoot } from './assert-env.ts'
import { createHttpService } from '../../../mastra-service/src/server.ts'
import { acquireServiceLock } from '../../../mastra-service/src/deployment/lock.ts'
import { publishDiscovery, removeDiscovery } from '../../../mastra-service/src/deployment/discovery.ts'
import { fixtureProvider, textReply, toolReply } from '../../../mastra-service/tests/provider-fixture.ts'
import { ensureTopic } from '../../../mastra-service/tests/topic-fixture.ts'

const out = process.argv[2]
if (!out) throw new Error('evidence dir required')
const M = (await import('../../src/i18n/locales/zh.ts')).zh
const { MODEL_TEXT } = await import('../../src/i18n/locales/model.ts')
const exe = process.env.HOME + '/Library/Caches/ms-playwright/chromium-1228/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'
const port = process.env.PORT ?? '5198'
const root = assertRoot('/tmp/lumen-takeaway-data')
assertPortFree(port)
const passes = [[1440, 900, 'light'], [1440, 900, 'dark'], [1100, 760, 'light'], [1100, 760, 'dark']]
const ORIGINAL = '我觉得那个注意力就是把查询和键对齐吧'
const QUOTED = '注意力就是把查询和键对齐'
const results = [], record = {}
let failed = 0, failure = ''
const check = (name, ok, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); if (!ok) failed++ }
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const visibleAt = (page, selector) => page.evaluate(target => {
  const element = typeof target === 'string' ? document.querySelector(target) : null
  if (!element) return false
  const box = element.getBoundingClientRect()
  if (box.width === 0 || box.height === 0) return false
  const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
  return !!hit && (hit === element || element.contains(hit))
}, selector)

const model = (() => {
  let calls = 0
  const call = (name, args) => toolReply(name, args, `call-${++calls}`)
  return fixtureProvider(request => {
    const index = request.messages.map(message => message.role).lastIndexOf('user')
    const text = JSON.stringify(request.messages[index])
    const results = request.messages.slice(index).filter(message => message.role === 'tool').length
    if (text.includes('递回错')) return results ? textReply('没递成') : call('sediment_quote', { text: '注意力是把键和查询对齐' })
    if (text.includes('递回')) return results ? textReply('递回去了，你看看') : call('sediment_quote', { text: QUOTED })
    if (text.includes('/takeaway')) return textReply('还没到：先用一句话说说去掉缩放会怎样。')
    return textReply('好')
  })
})()

await rm(root, { recursive: true, force: true })
await mkdir(root, { recursive: true, mode: 0o700 })
await mkdir(out, { recursive: true })
const lock = acquireServiceLock(root)
const service = await createHttpService({ dataRoot: root, token: lock.identity,
  model: { baseURL: 'https://fixture.invalid/v1', apiKey: 'fixture', model: 'test', fetch: model.fetch },
  allowedOrigins: [`http://localhost:${port}`] })
const { serve } = await import('@hono/node-server')
const network = serve({ hostname: '127.0.0.1', port: 0, fetch: request => service.app.fetch(request) })
if (!network.listening) await new Promise(resolve => network.once('listening', resolve))
await publishDiscovery(lock, `http://127.0.0.1:${network.address().port}`)
const base = `http://127.0.0.1:${network.address().port}`
const headers = { Authorization: `Bearer ${lock.identity}`, 'Content-Type': 'application/json' }
const request = (path, init = {}) => fetch(`${base}${path}`, { ...init, headers })
const sediment = async topic => await (await request(`/lumen/topics/${topic}/sediment`)).json()
const running = async topic => (await (await request(`/lumen/topics/${topic}/sessions`)).json()).items.some(item => item.running)
async function waitRun(topic, before, message) {
  const deadline = Date.now() + 60000
  while (model.requests.length <= before) { if (Date.now() > deadline) throw new Error(`run ${message} did not start`); await sleep(50) }
  for (;;) {
    while (await running(topic)) { if (Date.now() > deadline) throw new Error(`run ${message} did not finish`); await sleep(100) }
    const seen = model.requests.length
    await sleep(500)
    if (!(await running(topic)) && model.requests.length === seen) return
  }
}
const lastUserContent = () => {
  const messages = model.requests.at(-1)?.messages ?? []
  const index = messages.map(message => message.role).lastIndexOf('user')
  const content = messages[index]?.content
  return typeof content === 'string' ? content : JSON.stringify(content)
}

const vite = spawn('npm', ['run', 'dev', '--', '--port', port, '--strictPort'], {
  cwd: new URL('../..', import.meta.url).pathname, stdio: 'ignore', detached: true,
  env: { ...process.env, LUMEN_MASTRA_HOME: root, BROWSER: 'none' },
})
process.on('exit', () => { try { process.kill(-vite.pid, 'SIGTERM') } catch {} })
for (let i = 0; ; i++) {
  try { if ((await fetch(`http://localhost:${port}/`)).ok) break } catch {}
  if (i > 120) throw new Error('vite dev page never came up')
  await sleep(500)
}

const browser = await chromium.launch({ executablePath: exe })
try {
  for (const [w, h, mode] of passes) {
    const tag = `${w}-${mode}`, topic = `tk${w}${mode}`, title = `沉淀入口 ${tag}`
    ensureTopic({ studio: service.application.studio }, topic, title)
    await request(`/lumen/topics/${topic}/sessions`, { method: 'POST', body: JSON.stringify({ taskId: 'a' }) })
    const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(String(error)))
    await page.addInitScript(dark => {
      localStorage.setItem('lumen:locale.v1', JSON.stringify({ version: 1, locale: 'zh' }))
      localStorage.setItem('lumen:appearance.v2', JSON.stringify({ version: 1, mode: dark ? 'dark' : 'light', skinId: 'yan-clear', overlay: 0, blurPx: 0, latinFont: 'source-serif', cjkFont: 'wenkai', justify: false }))
    }, mode === 'dark')
    const shot = name => page.screenshot({ path: `${out}/${tag}-${name}.png` })
    const chat = '.sprite-floating[data-phase="open"]'
    const openChat = async () => {
      if (!(await page.locator(`${chat} .composer-input`).isVisible())) { await page.locator('.sprite-orb').focus(); await page.keyboard.press('Enter') }
      await page.waitForSelector(`${chat} .composer-input`, { state: 'visible' })
      await sleep(400)
    }
    const fold = async () => {
      const button = page.locator(`.sprite-floating button[aria-label="${M.studio.sprite.collapse}"]`)
      if (await button.count()) { await button.click(); await page.waitForSelector('.sprite-orb[data-phase="closed"]'); await sleep(300) }
    }
    const say = async message => {
      await openChat()
      const before = model.requests.length
      await page.fill(`${chat} .composer-input`, message)
      await page.press(`${chat} .composer-input`, 'Enter')
      await waitRun(topic, before, message).catch(async error => { await shot(`DEBUG-${message}`); throw error })
      await sleep(600)
    }
    const userBubbles = () => page.$$eval(`${chat} .mw-user`, nodes => nodes.map(node => (node.querySelector('.bubble') ?? node).textContent!.trim()))
    const cards = () => page.$$eval(`${chat} [data-testid=quote-card]`, nodes => nodes.map(node => ({ state: node.getAttribute('data-state'), text: node.textContent!.trim() })))
    const card = index => `${chat} [data-testid=quote-card] >> nth=${index}`
    const settled = async (index, state) => { await page.waitForSelector(`${chat} [data-testid=quote-card]:nth-match([data-testid=quote-card], ${index + 1})[data-state=${state}]`, { timeout: 10000 }).catch(() => {}); return (await cards())[index]?.state === state }
    const toView = async label => { await fold(); await page.locator('.studio-views:not(.studio-views-ghost) [role=tab]', { hasText: label }).first().click(); await sleep(700) }

    await page.goto(`http://localhost:${port}/`)
    await page.waitForSelector('.studio-topics .topic')
    await page.locator('.studio-topics .topic', { hasText: title }).click()
    await sleep(800)
    await say(ORIGINAL)

    await page.fill(`${chat} .composer-input`, '/')
    await page.waitForSelector('.skill-slash-menu')
    const first = await page.$eval('.skill-slash-menu .skill-slash-item', node => ({ takeaway: node.classList.contains('skill-slash-takeaway'), name: node.querySelector('.skill-slash-name')?.textContent, active: node.classList.contains('is-active') }))
    check(`${tag} 输入 / 时顶部第一行是 takeaway，且默认高亮`, first.takeaway && first.name === 'takeaway' && first.active, JSON.stringify(first))
    check(`${tag} takeaway 行可见可点（elementFromPoint）`, await visibleAt(page, '.skill-slash-takeaway'))
    await shot('slash-menu')
    await page.fill(`${chat} .composer-input`, '/tak')
    await sleep(200)
    check(`${tag} 输入 /tak 时 takeaway 行还在`, !!(await page.$('.skill-slash-takeaway')))
    await page.fill(`${chat} .composer-input`, '/tx')
    await sleep(200)
    check(`${tag} 输入 /tx 时没有 takeaway 行`, !(await page.$('.skill-slash-takeaway')))
    await page.fill(`${chat} .composer-input`, '/')
    await page.waitForSelector('.skill-slash-takeaway')
    let before = model.requests.length
    await page.click('.skill-slash-takeaway')
    await waitRun(topic, before, 'slash pick')
    await sleep(600)
    let bubbles = await userBubbles()
    check(`${tag} 选中 takeaway 行：对话里出现一条 /takeaway 用户消息`, bubbles.filter(text => text === MODEL_TEXT.takeaway).length === 1, JSON.stringify(bubbles))
    check(`${tag} 选中后草稿清空、模型收到的正是 /takeaway`, (await page.inputValue(`${chat} .composer-input`)) === '' && lastUserContent().replace(/^"|"$/g, '').trim() === MODEL_TEXT.takeaway, lastUserContent().slice(0, 80))
    before = model.requests.length
    await page.fill(`${chat} .composer-input`, '/takeaway')
    await page.press(`${chat} .composer-input`, 'Enter')
    await waitRun(topic, before, 'typed /takeaway')
    await sleep(600)
    bubbles = await userBubbles()
    check(`${tag} 手打 /takeaway 回车：同样一条 /takeaway 用户消息`, bubbles.filter(text => text === MODEL_TEXT.takeaway).length === 2 && (await page.inputValue(`${chat} .composer-input`)) === '', JSON.stringify(bubbles))
    const program = (await sediment(topic)).offers.length === 0
    check(`${tag} 两次 /takeaway 没有留下报价单`, program)
    await shot('after-takeaway')

    await say('递回')
    check(`${tag} 模型调用 sediment_quote 后对话里出现报价卡`, await settled(0, 'pending'), JSON.stringify(await cards()))
    const struck = await page.$$eval(`${chat} [data-testid=quote-card] .sediment-strike`, nodes => nodes.map(node => node.textContent))
    const offer = (await sediment(topic)).offers[0]
    check(`${tag} 删除线片段与服务一致`, JSON.stringify(struck) === JSON.stringify(offer?.fragments.map(fragment => fragment.text)) && JSON.stringify(struck) === JSON.stringify(['我觉得那个', '吧']), JSON.stringify(struck))
    await page.locator(card(0)).scrollIntoViewIfNeeded()
    check(`${tag} 报价卡的片段与留下/不要可见可点`, await page.evaluate(selector => {
      const root = document.querySelectorAll(selector)[0]
      return [...root.querySelectorAll('.sediment-strike, .sediment-offer-actions button')].every(node => {
        const box = node.getBoundingClientRect(), hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
        return box.width > 0 && !!hit && (hit === node || node.contains(hit))
      })
    }, `${chat} [data-testid=quote-card]`))
    await shot('card-pending')
    await page.locator(card(0)).locator('.sediment-strike').first().click()
    check(`${tag} 点一个片段放回`, await page.locator(card(0)).locator('.sediment-strike').first().evaluate(node => node.classList.contains('is-restored')))
    await page.locator(card(0)).locator('button', { hasText: M.studio.sediment.offerKeep }).click()
    const keptOk = await settled(0, 'kept')
    let state = await sediment(topic)
    const keptText = '我觉得那个注意力就是把查询和键对齐'
    check(`${tag} 点「留下」：服务端条目正文等于卡上的最终文字`, state.items.some(item => item.text === keptText) && state.offers.length === 0, JSON.stringify(state.items.map(item => item.text)))
    check(`${tag} 卡片变「已留下」，不能再点`, keptOk && (await page.locator(card(0)).textContent()).includes(M.studio.sediment.offerKept) && (await page.locator(card(0)).locator('button').count()) === 0, JSON.stringify(await cards()))
    await shot('card-kept')

    await say('递回')
    check(`${tag} 第二张卡待确认`, await settled(1, 'pending'), JSON.stringify(await cards()))
    await page.locator(card(1)).locator('button', { hasText: M.studio.sediment.offerDismiss }).click()
    check(`${tag} 点「不要」：卡片变「不要了」`, await settled(1, 'gone') && (await page.locator(card(1)).textContent()).includes(M.studio.sediment.offerGone), JSON.stringify(await cards()))
    await shot('card-dismissed')
    await toView(M.studio.views.settled)
    check(`${tag} 「沉淀」视图里出现留下的那条，报价单消失`, await page.$$eval('.sediment-view .sediment-entry .sediment-text', nodes => nodes.map(node => node.textContent)).then(texts => texts.includes(keptText)) && (await page.$$('.sediment-view .sediment-offer')).length === 0)
    await shot('view-after-dismiss')

    await say('递回')
    check(`${tag} 第三张卡待确认`, await settled(2, 'pending'), JSON.stringify(await cards()))
    await toView(M.studio.views.settled)
    await page.waitForSelector('.sediment-view .sediment-offer')
    await page.locator('.sediment-view .sediment-offer').first().locator('button', { hasText: M.studio.sediment.offerKeep }).click()
    await sleep(900)
    state = await sediment(topic)
    check(`${tag} 在「沉淀」视图里点「留下」建出条目`, state.offers.length === 0 && state.items.filter(item => item.text === QUOTED).length === 1, JSON.stringify(state.items.map(item => item.text)))
    await shot('view-keep')
    await openChat()
    const all = await cards()
    check(`${tag} 回到对话，第三张卡已是「已留下」，第二张仍是「不要了」，第一张仍是「已留下」`, JSON.stringify(all.map(item => item.state)) === '["kept","gone","kept"]', JSON.stringify(all))
    await page.locator(card(2)).scrollIntoViewIfNeeded()
    await shot('cards-synced')

    await say('递回错')
    const refused = (await cards())[3]
    check(`${tag} 递回失败：一行失败样式带原因`, refused?.state === 'failed' && refused.text.includes(M.studio.sediment.quoteFailed) && /原话/.test(refused.text) && !!(await page.$(`${chat} .board-card-failed`)), JSON.stringify(refused))
    await page.locator(card(3)).scrollIntoViewIfNeeded()
    await shot('card-failed')
    check(`${tag} 页面没有脚本错误`, errors.length === 0, errors.join(' | ').slice(0, 300))
    record[tag] = { cards: await cards(), items: (await sediment(topic)).items.map(item => item.text), bubbles: await userBubbles() }
    await context.close()
  }
} catch (error) {
  failure = error instanceof Error ? `${error.message}\n${error.stack}` : String(error)
  failed++
} finally {
  results.forEach(line => console.log(line))
  if (failure) console.log(`ERROR\n${failure}`)
  console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILURES`)
  await writeFile(`${out}/takeaway.json`, JSON.stringify({ results, record }, null, 2)).catch(() => {})
  await browser.close()
  network.close()
  await service.close()
  await removeDiscovery(lock)
  lock.release()
  try { process.kill(-vite.pid, 'SIGTERM') } catch {}
  await rm(root, { recursive: true, force: true })
  process.exit(failed === 0 ? 0 : 1)
}
