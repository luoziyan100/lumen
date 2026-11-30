/**
 * [INPUT]: Electron ipcMain/dialog/shell/nativeTheme; connection.ts (live endpoint), files.ts (location checks and save limits), skills.ts (package reading), locale.ts (native dialog titles), protocols.ts (widget script store), visual.ts (snapshot rectangle)
 * [OUTPUT]: registerBridge(context): one handler per preload function, each answering only the trusted top frame of the main window
 * [POS]: the shell's command surface, the Electron counterpart of Tauri's invoke handlers. Every argument is checked here again even though the preload checks it;
 *        replies are { value } or { error } so the page sees the shell's own message. Iframes, widgets and any other frame get nothing.
 *        visual-snapshot captures the window at the rectangle the page names (its visual iframe, within 4096 per side), 10 s at most, as base64 PNG
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
import { dialog, ipcMain, nativeTheme, shell, type BrowserWindow, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { writeFile } from 'node:fs/promises'
import type { Connection, ServiceConnection } from './connection.ts'
import { diagnosticContent, libraryFile, libraryLocation, readableFile, safeName, validItemId, workspaceBytes, workspaceLocation } from './files.ts'
import { nativeText, setLocale } from './locale.ts'
import { externalUrl, type WidgetScripts } from './protocols.ts'
import { readSkillFile, readSkillFolder } from './skills.ts'
import { snapshotRect } from './visual.ts'

export interface BridgeContext {
  trustedPage(url: string): boolean
  window(): BrowserWindow | undefined
  latest(): Connection
  refresh(): void
  service: ServiceConnection
  widgets: WidgetScripts
}

type Reply = { value: unknown } | { error: string }

const SNAPSHOT_MS = 10_000

export function fromTrustedTop(context: BridgeContext, event: IpcMainEvent | IpcMainInvokeEvent): boolean {
  const window = context.window(), frame = event.senderFrame
  return !!window && event.sender === window.webContents && !!frame && frame.parent === null && frame === window.webContents.mainFrame && context.trustedPage(frame.url)
}

async function save(context: BridgeContext, name: string, bytes: Buffer, json: boolean): Promise<string | null> {
  const window = context.window()
  const options = { title: nativeText('saveFile'), defaultPath: name, ...(json ? { filters: [{ name: 'JSON', extensions: ['json'] }] } : {}) }
  const picked = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options)
  if (picked.canceled || !picked.filePath) return null
  try { await writeFile(picked.filePath, bytes) } catch { throw new Error('无法保存文件，请检查目标目录权限') }
  return picked.filePath
}

async function openDocument(file: string) {
  const failure = await shell.openPath(file)
  if (failure) throw new Error('系统打开失败')
}

export function registerBridge(context: BridgeContext): void {
  const handle = (channel: string, work: (...args: unknown[]) => unknown) => {
    ipcMain.handle(channel, async (event, ...args): Promise<Reply> => {
      if (!fromTrustedTop(context, event)) return { error: 'untrusted frame' }
      try { return { value: await work(...args) } } catch (error) { return { error: error instanceof Error ? error.message : String(error) } }
    })
  }

  ipcMain.on('lumen:connection', event => {
    event.returnValue = fromTrustedTop(context, event) ? context.latest() : null
  })
  handle('lumen:refresh-connection', () => { context.refresh() })
  handle('lumen:window-theme', dark => {
    if (typeof dark !== 'boolean') throw new Error('dark must be a boolean')
    nativeTheme.themeSource = dark ? 'dark' : 'light'
  })
  handle('lumen:window-title', title => {
    if (typeof title !== 'string') throw new Error('title must be text')
    context.window()?.setTitle([...title].slice(0, 120).join(''))
  })
  handle('lumen:locale', id => { setLocale(id) })
  handle('lumen:open-external', async url => { await shell.openExternal(externalUrl(url)) })
  handle('lumen:widget-script', code => context.widgets.put(code))
  handle('lumen:visual-snapshot', async rect => {
    const window = context.window()
    if (!window) throw new Error('no window')
    const image = await Promise.race([
      window.webContents.capturePage(snapshotRect(rect)),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('snapshot timed out')), SNAPSHOT_MS)),
    ])
    if (image.isEmpty()) throw new Error('empty snapshot')
    return image.toPNG().toString('base64')
  })
  handle('lumen:save-diagnostic', async (name, content) => {
    const file = diagnosticContent(name, content)
    return save(context, file.name, file.bytes, true)
  })
  handle('lumen:save-workspace', async (name, content) => save(context, safeName(name, 'lumen-file'), workspaceBytes(content), false))
  handle('lumen:pick-skill', async directory => {
    if (typeof directory !== 'boolean') throw new Error('directory must be a boolean')
    const window = context.window()
    const options = directory
      ? { title: nativeText('pickSkillFolder'), properties: ['openDirectory' as const] }
      : { title: nativeText('pickSkillFile'), properties: ['openFile' as const], filters: [{ name: 'Markdown', extensions: ['md'] }] }
    const picked = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options)
    const selected = picked.filePaths[0]
    if (picked.canceled || !selected) return null
    return directory ? readSkillFolder(selected) : readSkillFile(selected)
  })
  handle('lumen:open-workspace-file', async identity => {
    const location = await workspaceLocation(await context.service.endpoint(), identity)
    await openDocument(readableFile(location))
  })
  handle('lumen:open-library-item', async itemId => {
    if (!validItemId(itemId)) throw new Error('资料条目无效')
    const location = await libraryLocation(await context.service.endpoint(), itemId)
    await openDocument(libraryFile(itemId, location))
  })
}
