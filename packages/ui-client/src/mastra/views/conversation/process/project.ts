/**
 * [INPUT]: 原生Mastra持久/流式消息parts、当前DisplayState与轮次摘要投影
 * [OUTPUT]: processTimeline 与 createConversationProjection：思考、工具叙事、白板卡片（R6）、报价卡（sediment_quote，带 offerId 与递回的字）、正文和轮次导航的有序投影；流式更新复用稳定历史
 * [POS]: 纯呈现投影，不保存第二份消息；失败的卡片认 Mastra 存下的 output-error 与 errorText（工具抛错时没有 result）、运行中 activeTools 的错误结果，也认旧形态的 result.error；报价卡照白板卡片的先例从工具调用投影，卡片的「待确认/已留下/不要了」不在这里定，由渲染方按 offerId 读服务的沉淀状态；只采用服务公开reasoning；正文按位置分：同一消息里最后一次工具调用之前是旁白（进 Thought），之后是回答（1.85 把整轮存成一条消息）；工具按callId去重，工具名在渲染时经 i18n 取（toolLabel），投影缓存不存文案；计时只采用本轮真实用户消息时间
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import type { MastraDBMessage } from '@mastra/client-js'
import type { DisplayState } from '../../../data/client'
import { messageRole } from '../../../data/feed'
import { turnItems } from '../transcript/content'
import { t } from '../../../../i18n/index.ts'
export interface Step { id: string; name: string; chip?: string; status: 'running' | 'completed' | 'failed' | 'stopped'; error?: string }
/** 白板写入在对话里只留一张卡片（R6）：画了/改了/取代了哪一块，点它跳到那块。 */
/** blockId: the draw's first element (old blocks in history carry their block id; the board says when it is gone). supersede only appears in history before the canvas. */
export interface BoardCard { kind: 'board'; id: string; action: 'draw' | 'update' | 'erase' | 'supersede'; title: string; blockId?: string; running: boolean; status: Step['status']; error?: string }
export interface QuoteCard { kind: 'quote'; id: string; offerId?: string; text: string; running: boolean; status: Step['status']; error?: string }
export type Row = { kind: 'message'; id: string; message: MastraDBMessage } | { kind: 'thought'; id: string; text: string; running: boolean; startedAt: Date | null } | { kind: 'process'; id: string; steps: Step[]; running: boolean; startedAt: Date | null } | BoardCard | QuoteCard
const BOARD_ACTIONS: Record<string, BoardCard['action']> = { board_draw: 'draw', board_update: 'update', board_erase: 'erase', board_supersede: 'supersede' }
const QUOTE = 'sediment_quote'
function boardCard(id: string, name: string, args: Record<string, unknown>, result: Record<string, unknown>, status: Step['status'], error?: string): BoardCard {
  const title = typeof result.title === 'string' ? result.title : typeof args.title === 'string' ? args.title : ''
  const blockId = typeof result.blockId === 'string' ? result.blockId : typeof args.blockId === 'string' ? args.blockId : undefined
  return { kind: 'board', id, action: BOARD_ACTIONS[name]!, title, blockId, running: status === 'running', status, error }
}
function quoteCard(id: string, args: Record<string, unknown>, result: Record<string, unknown>, status: Step['status'], error?: string): QuoteCard {
  const text = typeof result.offered === 'string' ? result.offered : typeof args.text === 'string' ? args.text : ''
  return { kind: 'quote', id, offerId: typeof result.offerId === 'string' ? result.offerId : undefined, text, running: status === 'running', status, error }
}
/** Read at render time, not at projection time: cached history rows must follow a language switch. */
export function toolLabel(name: string): string {
  const copy = t().process
  if (!name.startsWith('agent-')) return copy.toolNames[name] ?? copy.otherTool
  const role = name.slice(6)
  return copy.delegate(copy.roles[role] ?? role.slice(0, 20))
}
export function turnStartedAt(messages: MastraDBMessage[]): Date | null {
  const message = [...messages].reverse().find(item => messageRole(item) === 'user')
  if (!message) return null
  const date = new Date(message.createdAt)
  return Number.isFinite(date.getTime()) ? date : null
}
function record(value: unknown): Record<string, unknown> { return value && typeof value === 'object' ? value as Record<string, unknown> : {} }
function failureOf(call: unknown, result: Record<string, unknown>, live?: { result?: unknown }): string | undefined {
  const stored = record(call), shown = record(live?.result)
  const text = typeof stored.errorText === 'string' ? stored.errorText : typeof result.error === 'string' ? result.error : typeof result.message === 'string' ? result.message
    : typeof live?.result === 'string' ? live.result : typeof shown.message === 'string' ? shown.message : typeof shown.error === 'string' ? shown.error : undefined
  return text?.slice(0, 180)
}
export function processTimeline(messages: MastraDBMessage[], display: DisplayState | null): Row[] {
  const rows: Row[] = [], finished = new Set<string>()
  const activeTurn = [...messages].reverse().find(message => messageRole(message) === 'user')?.id ?? 'history'
  let turn = 'history', startedAt: Date | null = null, process: Extract<Row, { kind: 'process' }> | undefined, thought: Extract<Row, { kind: 'thought' }> | undefined
  for (const message of messages) {
    const role = messageRole(message)
    if (role === 'user') { turn = message.id; startedAt = turnStartedAt([message]); process = undefined; thought = undefined; rows.push({ kind: 'message', id: message.id, message }); continue }
    if (role !== 'assistant' && role !== 'tool') continue
    let textIndex = 0
    const lastTool = message.content.parts.map(part => part.type).lastIndexOf('tool-invocation')
    const answered = message.content.parts.some((part, index) => index > lastTool && part.type === 'text' && part.text.trim())
    if (lastTool >= 0 && !answered) finished.delete(`${turn}:process`)
    else if (answered && (!display?.isRunning || turn !== activeTurn)) finished.add(`${turn}:process`)
    for (const [index, part] of message.content.parts.entries()) {
      if (part.type === 'reasoning') {
        const value = record(part)
        const text = typeof value.reasoning === 'string' ? value.reasoning : Array.isArray(value.details) ? value.details.flatMap(detail => { const item = record(detail); return item.type === 'text' && typeof item.text === 'string' ? [item.text] : [] }).join('') : ''
        if (!text.trim()) continue
        if (!thought) { thought = { kind: 'thought', id: `${turn}:thought`, text: '', running: false, startedAt }; rows.push(thought) }
        thought.text += `${thought.text ? '\n\n' : ''}${text}`
        thought.running = display?.isRunning === true && display.currentMessage?.id === message.id && !message.content.parts.some(item => item.type === 'text' && item.text.trim() || item.type === 'tool-invocation')
      } else if (part.type === 'tool-invocation' && (BOARD_ACTIONS[part.toolInvocation.toolName] || part.toolInvocation.toolName === QUOTE)) {
        const call = part.toolInvocation, result = record('result' in call ? call.result : undefined), live = display?.activeTools[call.toolCallId]
        const failed = live?.status === 'error' || record(call).state === 'output-error' || result.isError === true || !!result.error, complete = 'result' in call || live?.status === 'completed'
        const status: Step['status'] = failed ? 'failed' : complete ? 'completed' : turn === activeTurn && display?.isRunning === true ? 'running' : 'stopped'
        const error = failed ? failureOf(call, result, live) : undefined
        const card = call.toolName === QUOTE ? quoteCard(call.toolCallId, record(call.args), result, status, error) : boardCard(call.toolCallId, call.toolName, record(call.args), result, status, error)
        const existing = rows.findIndex(row => (row.kind === 'board' || row.kind === 'quote') && row.id === card.id)
        if (existing < 0) rows.push(card); else rows[existing] = card
      } else if (part.type === 'tool-invocation') {
        if (!process) { process = { kind: 'process', id: `${turn}:process`, steps: [], running: false, startedAt }; rows.push(process) }
        const call = part.toolInvocation, args = record(call.args), result = record('result' in call ? call.result : undefined)
        const live = display?.activeTools[call.toolCallId], failed = live?.status === 'error' || result.isError === true || !!result.error
        const complete = 'result' in call || live?.status === 'completed'
        const active = turn === activeTurn && display?.isRunning === true && !complete && !failed
        const path = typeof args.path === 'string' ? args.path : typeof args.query === 'string' ? args.query : undefined
        const step: Step = { id: call.toolCallId, name: call.toolName, chip: path?.split('/').pop(), status: failed ? 'failed' : complete ? 'completed' : active ? 'running' : 'stopped', error: failed && typeof result.error === 'string' ? result.error.slice(0, 180) : undefined }
        const existing = process.steps.findIndex(item => item.id === step.id)
        if (existing < 0) process.steps.push(step); else process.steps[existing] = step
        process.running = process.steps.some(item => item.status === 'running')
      } else if (part.type === 'text' && part.text.trim() && role === 'assistant') {
        if (index < lastTool) {
          if (!thought) { thought = { kind: 'thought', id: `${turn}:thought`, text: '', running: false, startedAt }; rows.push(thought) }
          thought.text += `${thought.text ? '\n\n' : ''}${part.text}`
          continue
        }
        const previous = rows[rows.length - 1]
        if (previous?.kind === 'message' && previous.message.id === message.id) previous.message.content.parts.push(part)
        else rows.push({ kind: 'message', id: `${message.id}:text:${textIndex++}`, message: { ...message, content: { ...message.content, parts: [part] } } })
      }
    }
  }
  if (display?.isRunning) {
    for (const [id, tool] of Object.entries(display.activeTools)) {
      if (tool.status !== 'running' && tool.status !== 'streaming_input') continue
      if (rows.some(row => (row.kind === 'process' && row.steps.some(step => step.id === id)) || ((row.kind === 'board' || row.kind === 'quote') && row.id === id))) continue
      if (BOARD_ACTIONS[tool.name]) { rows.push(boardCard(id, tool.name, record(tool.args), {}, 'running')); continue }
      if (tool.name === QUOTE) { rows.push(quoteCard(id, record(tool.args), {}, 'running')); continue }
      if (!process) { process = { kind: 'process', id: `${activeTurn}:process`, steps: [], running: true, startedAt: turnStartedAt(messages) }; rows.push(process) }
      const args = record(tool.args)
      process.steps.push({ id, name: tool.name, chip: typeof args.path === 'string' ? args.path.split('/').pop() : undefined, status: 'running' })
      process.running = true
      finished.delete(process.id)
    }
  }
  return rows.filter(row => row.kind !== 'process' || !finished.has(row.id) || row.steps.some(step => step.status === 'failed' || step.status === 'stopped'))
}

// ===== 稳定历史复用；原生消息始终是唯一真源 =====
export function createConversationProjection() {
  let history: MastraDBMessage[] = [], historyRows: Row[] = [], historyTurns: ReturnType<typeof turnItems> = []
  let active: MastraDBMessage[] = [], activeRows: Row[] = [], activeTurns: ReturnType<typeof turnItems> = []
  let previousDisplay: DisplayState | null | undefined
  return (messages: MastraDBMessage[], display: DisplayState | null) => {
    let start = -1
    for (let index = messages.length - 1; index >= 0; index--) if (messageRole(messages[index]!) === 'user') { start = index; break }
    start = Math.max(0, start)
    if (history.length !== start || !history.every((message, index) => message === messages[index])) {
      history = messages.slice(0, start)
      historyRows = processTimeline(history, null); historyTurns = turnItems(history)
    }
    const next = messages.slice(start)
    if (display !== previousDisplay || next.length !== active.length || next.some((message, index) => message !== active[index])) {
      active = next; previousDisplay = display
      activeRows = processTimeline(active, display); activeTurns = turnItems(active)
    }
    return { timeline: [...historyRows, ...activeRows], turns: [...historyTurns, ...activeTurns] }
  }
}
