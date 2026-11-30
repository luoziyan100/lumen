/**
 * [INPUT]: window.lumen, the whitelist electron/preload.cjs exposes in the desktop app; window.__LUMEN_MASTRA__ that vite injects in browser development
 * [OUTPUT]: Desktop, NativeSkillFile, desktop(), initialConnection(), onConnection()
 * [POS]: the UI's single contact with the shell. Every other file asks desktop() and keeps its browser fallback when it returns null;
 *        no other file reads window.lumen or any Electron API
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import type { Connection } from '../mastra/data/client.ts'

export interface NativeSkillFile { path: string; bytes?: Uint8Array; executable: boolean; directory: boolean }

export interface Desktop {
  connection(): Connection | null
  onConnection(listener: (connection: Connection) => void): () => void
  refreshConnection(): Promise<void>
  setWindowTheme(dark: boolean): Promise<void>
  setWindowTitle(title: string): Promise<void>
  setLocale(id: string): Promise<void>
  openExternal(url: string): Promise<void>
  putWidgetScript(code: string): Promise<string>
  visualSnapshot(rect: { x: number; y: number; width: number; height: number }): Promise<string>
  saveDiagnosticFile(name: string, content: string): Promise<string | null>
  saveWorkspaceFile(name: string, bytes: Uint8Array): Promise<string | null>
  pickSkillPackage(directory: boolean): Promise<NativeSkillFile[] | null>
  openWorkspaceFile(identity: { topicId: string; taskId: string; path: string; scope: string }): Promise<void>
  openLibraryItem(itemId: string): Promise<void>
}

type ShellWindow = Window & { lumen?: Desktop; __LUMEN_MASTRA__?: Connection }

export function desktop(): Desktop | null {
  return typeof window === 'undefined' ? null : (window as ShellWindow).lumen ?? null
}

export function initialConnection(): Connection | undefined {
  return desktop()?.connection() ?? (window as ShellWindow).__LUMEN_MASTRA__
}

export function onConnection(listener: (connection: Connection) => void): () => void {
  return desktop()?.onConnection(listener) ?? (() => {})
}
