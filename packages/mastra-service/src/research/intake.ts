/**
 * [INPUT]: 原生工具执行上下文
 * [OUTPUT]: LibraryIntake：研究工具把抓到的原件收进资料库并引用到当前主题的回调类型；返回可带 studio 给的一句 note（B1），研究工具原样转交
 * [POS]: research 与 studio 之间的窄接口；研究工具不知道主题与数据库，主题由应用从受信身份推出
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import type { ToolExecutionContext } from '@mastra/core/tools'

export interface IntakeInput { name: string; bytes: Uint8Array; sourceUrl: string; kind: 'pdf' | 'web'; title?: string; mediaType?: string }
/** note: a sentence the studio wants the model to see at this moment (B1: a PDF with no reading in the topic yet); the research tool passes it through without knowing why */
export type LibraryIntake = (context: ToolExecutionContext | undefined, input: IntakeInput) => Promise<{ itemId: string; title: string; created: boolean; note?: string }>
