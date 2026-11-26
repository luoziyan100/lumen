/**
 * [INPUT]: the fixture service's studio stores and catalog connection, a Playwright page of the studio, the locale catalog and the caller's check/visibleAt/dragSelect/userMessages helpers; called by ui-assert-reading.mts
 * [OUTPUT]: STEP_TOPIC / seedStepTopic (a topic with a five-page PDF and no reading yet), stepModel (the fixture model's turn for that PDF: four reading_write sections, then one reading_step on section 2 with its answer on page 3),
 *           stepChecks (one pass of the half-step task's browser acceptance: the slip beside its block, under it in a narrow view and in the margin outside the 700px measure with both panes folded in an 1800px window (the sprite's padding leaves too little room at 1440),
 *           a screenshot of each; no words on it but the half-step's; slip and × hit-tested; a click opens AskWindow under the block quoting the two program lines and the sent message parses back to the words only;
 *           × hides it and a reload keeps it hidden; a rested scroll to section 3 lands there after a reload (the last section carries five extra blocks so section 3 can reach the top), and a newer half-step on section 1 lands there instead; one open and one first_action, in order, around a selection question)
 *           Its reloads raise `reloading.on`; only then does the main script excuse WebKit's "due to access control checks" page error, which is a poll fetch cut off by the reload
 * [POS]: the half-step suite kept out of the main script so ui-assert-reading.mts stays under 800 lines; it owns its own topic, so the earlier passes' readings and footprints are untouched
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { readingQuestion } from '../../../mastra-service/src/studio/reading-question.ts'
import { pagedPdf } from '../../../mastra-service/tests/studio/library-fixtures.ts'
import { ensureTopic } from '../../../mastra-service/tests/topic-fixture.ts'

export const STEP_TOPIC = '半步读书'
const FIRST_UNKNOWN = '去掉第 2 层的反馈连接后，第 3 层的预测误差会变大还是变小？'
const SECOND_UNKNOWN = '第 1 层的误差信号最先在哪一页被量到？'
const STEP_WORDS = { zh: '我猜会变大', en: 'I guess it grows' } as const
const page = (n: number) => [`Half-step page ${n} on hierarchical prediction`, `Layer ${n} sends its prediction error upward and receives the prediction from above at time ${n}.`]
const TITLES = ['开头', '层级', '误差', '反馈']

export const stepItem = { id: '' }

export async function seedStepTopic(studio: any) {
  ensureTopic({ studio }, 'hs', STEP_TOPIC)
  const added = await studio.library.add({ name: 'half-step.pdf', bytes: pagedPdf([1, 2, 3, 4, 5].map(page)), addedBy: 'you' })
  studio.topics.reference('hs', added.item.id)
  stepItem.id = added.item.id
}

const paragraphs = (n: number) => n < TITLES.length ? opening(n) : [...opening(n), ...[4, 5, 6, 7, 8].map(k => ({ text: `第 ${n} 节第 ${k} 段是推断：这一段只为让最后一节足够长，第 3 节才能滚到视图顶端。`, source: { kind: 'inference' } }))]
const opening = (n: number) => [
  { text: `第 ${n} 节第一段：原文第 ${n} 页说第 ${n} 层把预测误差往上送，同时接收上一层的预测。`, source: { kind: 'paper', page: n, quote: page(n)[1] } },
  { text: `第 ${n} 节第二段是推断：如果反馈断了，这一层就只剩往上送的误差，没有东西去解释它。`, source: { kind: 'inference' } },
  { text: `第 ${n} 节第三段：这一页的标题就是「${page(n)[0]}」，后面几节都从这里接着走。`, source: { kind: 'paper', page: n, quote: page(n)[0] } },
]

/** The fixture model's turn for the half-step PDF; results = tool results so far in this turn */
export function stepModel(studio: any, results: number, call: (name: string, args: unknown) => unknown, done: (text: string) => unknown) {
  if (results < TITLES.length) return call('reading_write', { itemId: stepItem.id, title: TITLES[results], paragraphs: paragraphs(results + 1) })
  if (results === TITLES.length) {
    const blockId = studio.readings.view('hs', stepItem.id).sections[1].paragraphs[0].id
    return call('reading_step', { itemId: stepItem.id, blockId, unknown: FIRST_UNKNOWN, answerAt: { page: 3 } })
  }
  return done('写好了，四节；第 2 节旁边留了一个半步。')
}

const blockOf = (studio: any, section: number) => studio.readings.view('hs', stepItem.id).sections[section].paragraphs[0].id as string

export async function stepChecks(x: any) {
  const { page: p, tag, name, studio, check, visibleAt, dragSelect, userMessages, first, locale, reloading } = x
  const db = studio.db
  const openTopic = async () => {
    await p.waitForSelector('.studio-topics .topic')
    await p.locator('.studio-topics .topic', { hasText: STEP_TOPIC }).click()
  }
  const reload = async () => {
    reloading.on = true
    try { await p.reload() } finally { reloading.on = false }
    await openTopic()
  }
  // ---- The fixture writes once per browser run (the Materials row's request); later passes re-leave the same half-step through the store ----
  await openTopic()
  if (first) {
    await p.locator('.material').filter({ hasText: /Half-step page 1|half-step/i }).locator('.material-reading').click()
    await p.waitForSelector('.reading-step', { timeout: 60000 })
  } else {
    studio.steps.leave('hs', stepItem.id, { blockId: blockOf(studio, 1), unknown: FIRST_UNKNOWN, answerAt: { page: 3 } }, { threadId: null, runId: null })
    await reload()
    await p.waitForSelector('.reading-step', { timeout: 15000 })
  }
  const pinned = blockOf(studio, 1)
  const layout = () => p.evaluate(() => {
    const note = document.querySelector('.reading-step')!.getBoundingClientRect(), wrapper = document.querySelector('.reading-pinned')!
    const block = wrapper.querySelector('[data-block]')!.getBoundingClientRect(), scroller = document.querySelector('.reading-scroll')!.getBoundingClientRect()
    const prose = document.querySelector('.reading-para')!.getBoundingClientRect()
    return { note: { left: note.left, right: note.right, top: note.top, bottom: note.bottom }, blockTop: block.top, blockBottom: Math.max(...[...wrapper.children].filter(child => !child.classList.contains('reading-step')).map(child => child.getBoundingClientRect().bottom)),
      proseLeft: prose.left, proseRight: prose.right, scrollerRight: scroller.right, width: (() => { const element = document.querySelector('.reading-scroll') as HTMLElement, style = getComputedStyle(element); return element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) })(),
      pinned: wrapper.querySelector('[data-block]')!.getAttribute('data-block'), words: (document.querySelector('.reading-step') as HTMLElement).innerText.trim() }
  })
  await p.locator('.reading-step').scrollIntoViewIfNeeded()
  let at = await layout()
  check(`${tag} 半步钉在它那一块旁边`, at.pinned === pinned, `${at.pinned} vs ${pinned}`)
  check(`${tag} 纸条上只有半步的文字和 ×`, at.words === FIRST_UNKNOWN, at.words)
  check(`${tag} 窄窗：纸条在块的下方、正文列之内`, at.width < 1140 ? at.note.top >= at.blockBottom - 1 && at.note.left >= at.proseLeft - 1 && at.note.right <= at.proseRight + 1 : true, JSON.stringify(at))
  check(`${tag} 纸条与 × 可点到`, await visibleAt(p, '.reading-step-open') && await visibleAt(p, '.reading-step-dismiss'))
  await p.screenshot({ path: name('step-narrow') })
  // ---- Both panes folded in a wider window: the content box beside the sprite is wide enough for the margin outside the 700px measure ----
  const panes = async (open: boolean) => {
    for (const side of ['left', 'right']) await p.locator(`.pane-toggle[data-pane="${side}"][aria-expanded="${!open}"]:visible`).first().click()
    await p.waitForTimeout(400)
  }
  const viewport = p.viewportSize()
  await p.setViewportSize({ width: 1800, height: viewport.height })
  await panes(false)
  await p.locator('.reading-step').scrollIntoViewIfNeeded()
  at = await layout()
  check(`${tag} 宽窗：纸条在 700px 正文外侧留白、与块顶对齐、不出视图`, at.width >= 1140 && at.note.left >= at.proseRight + 8 && Math.abs(at.note.top - at.blockTop) <= 4 && at.note.right <= at.scrollerRight, JSON.stringify(at))
  check(`${tag} 宽窗纸条与 × 可点到`, await visibleAt(p, '.reading-step-open') && await visibleAt(p, '.reading-step-dismiss'))
  await p.screenshot({ path: name('step-wide') })
  await panes(true)
  await p.setViewportSize(viewport)
  await p.waitForTimeout(400)
  await p.locator('.reading-step').scrollIntoViewIfNeeded()

  // ---- Click: AskWindow under the block, quoting the two program lines; the sent message carries only the words as the person's ----
  await p.click('.reading-step-open')
  await p.waitForSelector('.reading-ask[data-placed="true"]')
  const ask = await p.evaluate(() => {
    const box = document.querySelector('.reading-ask')!.getBoundingClientRect(), wrapper = document.querySelector('.reading-pinned')!
    const bottom = Math.max(...[...wrapper.children].filter(child => !child.classList.contains('reading-step')).map(child => child.getBoundingClientRect().bottom))
    const quote = document.querySelector('.reading-ask-quote') as HTMLElement
    return { top: box.top, bottom, quote: quote.getAttribute('title') ?? quote.dataset.tip ?? '', lines: Math.round(quote.getBoundingClientRect().height / parseFloat(getComputedStyle(quote).lineHeight)) }
  })
  check(`${tag} 点纸条：小窗在那一块下面打开`, ask.top >= ask.bottom - 1, JSON.stringify(ask))
  check(`${tag} 小窗引文是两行程序文字`, ask.quote === `半步「${FIRST_UNKNOWN}」\n答案在 p.3` && ask.lines === 2, JSON.stringify(ask))
  const words = STEP_WORDS[locale as 'zh' | 'en']
  await p.fill('.reading-ask textarea', words)
  await p.waitForSelector('.reading-ask-send:not([disabled])', { timeout: 30000 })
  await p.press('.reading-ask textarea', 'Enter')
  let sent: string | undefined
  for (let attempt = 0; attempt < 60 && !sent; attempt++) {
    sent = (await userMessages('hs')).reverse().find((text: string) => text.includes(`半步「${FIRST_UNKNOWN}」`) && text.endsWith(words))
    if (!sent) await p.waitForTimeout(250)
  }
  const parsed = sent ? readingQuestion(sent) : null
  check(`${tag} 服务端收到的半步提问能被 reading-question 解析，只取用户的话`, !!parsed && parsed.words === words && parsed.quote === `半步「${FIRST_UNKNOWN}」 答案在 p.3` && parsed.blockId === pinned, JSON.stringify(parsed))
  await p.waitForFunction(() => !!document.querySelector('.reading-ask-reply:not(.is-waiting)'), null, { timeout: 30000 }).catch(() => null)
  await p.keyboard.press('Escape')

  // ---- ×: the slip goes, and stays gone after a reload ----
  await p.click('.reading-step-dismiss')
  await p.waitForFunction(() => !document.querySelector('.reading-step'), null, { timeout: 10000 })
  await reload()
  await p.waitForFunction(() => document.querySelectorAll('.reading-section').length === 4, null, { timeout: 15000 })
  await p.waitForTimeout(600)
  check(`${tag} 点 × 后纸条消失，刷新也不再出现`, !(await p.$('.reading-step')) && studio.steps.of('hs', stepItem.id) === null)

  // ---- Landing: a rested scroll to section 3 lands there; a newer half-step on section 1 lands there instead ----
  const topBlock = () => p.evaluate(() => {
    const top = document.querySelector('.reading-scroll')!.getBoundingClientRect().top
    const first = [...document.querySelectorAll<HTMLElement>('[data-block]')].find(element => element.getBoundingClientRect().bottom > top + 1)
    return first?.closest('.reading-section')?.getAttribute('data-section') ?? null
  })
  const sections = studio.readings.view('hs', stepItem.id).sections.map((section: { id: string }) => section.id)
  await p.evaluate(() => document.querySelectorAll<HTMLElement>('.reading-section')[2]!.querySelector<HTMLElement>('[data-block]')!.scrollIntoView({ block: 'start' }))
  await p.waitForTimeout(1300)
  const rested = await topBlock()
  check(`${tag} 滚到第 3 节停 1 秒：视图顶端是第 3 节`, rested === sections[2], `${rested} vs ${sections[2]}`)
  const mark = Number(db.prepare('SELECT COALESCE(MAX(id), 0) AS n FROM usage_events').get().n)
  await reload()
  await p.waitForFunction(() => document.querySelectorAll('.reading-section').length === 4, null, { timeout: 15000 })
  await p.waitForTimeout(800)
  const landed = await topBlock()
  check(`${tag} 滚到第 3 节停 1 秒后刷新：落在第 3 节`, landed === sections[2], `${landed} vs ${sections[2]}`)

  // ---- The same open: one selection question gives one open and one first_action, in that order ----
  await p.evaluate(() => document.querySelectorAll('.reading-section')[2]!.querySelector('[data-paragraph]')!.scrollIntoView({ block: 'center' }))
  await p.waitForTimeout(300)
  const index = await p.evaluate(section => [...document.querySelectorAll('[data-paragraph]')].indexOf(document.querySelector(`[data-section="${section}"] [data-paragraph]`)!), sections[2])
  await dragSelect(p, index, 2, 12)
  await p.waitForSelector('.reading-ask[data-placed="true"]')
  await p.fill('.reading-ask textarea', locale === 'zh' ? '这一句是什么意思' : 'What does this mean')
  await p.waitForSelector('.reading-ask-send:not([disabled])', { timeout: 30000 })
  await p.press('.reading-ask textarea', 'Enter')
  await p.waitForTimeout(800)
  const events = db.prepare('SELECT kind, topic_id, at FROM usage_events WHERE id > ? ORDER BY id').all(mark)
  check(`${tag} 打开并划选提问一次：一条 open、一条 first_action，先后正确`, events.length === 2 && events[0].kind === 'open' && events[1].kind === 'first_action' && events.every((row: any) => row.topic_id === 'hs') && events[0].at <= events[1].at, JSON.stringify(events))
  await p.keyboard.press('Escape')
  await p.waitForFunction(() => !document.querySelector('.sprite.is-running, .reading-ask'), null, { timeout: 30000 }).catch(() => null)

  studio.steps.leave('hs', stepItem.id, { blockId: blockOf(studio, 0), unknown: SECOND_UNKNOWN, answerAt: { page: 1 } }, { threadId: null, runId: null })
  await reload()
  await p.waitForSelector('.reading-step', { timeout: 15000 })
  await p.waitForTimeout(800)
  check(`${tag} 新半步钉在第 1 节后刷新：落在第 1 节`, await topBlock() === sections[0], `${await topBlock()} vs ${sections[0]}`)
  check(`${tag} 落回后纸条在视图里`, await visibleAt(p, '.reading-step-open'))
  await p.screenshot({ path: name('step-landed') })
}
