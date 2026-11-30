/**
 * [INPUT]: Electron contextBridge and ipcRenderer, inside the sandboxed preload of the main window's top frame
 * [OUTPUT]: window.lumen, the whitelist the UI reaches through src/shell/desktop.ts: connection, onConnection, refreshConnection, setWindowTheme, setWindowTitle,
 *           setLocale, openExternal, putWidgetScript, visualSnapshot, saveDiagnosticFile, saveWorkspaceFile, pickSkillPackage, openWorkspaceFile, openLibraryItem;
 *           data-vibrancy on <html> in macOS, set at the first readystatechange (the preload runs before <html> exists) so it lands before the module scripts render
 * [POS]: the only door between page and shell. CommonJS because sandboxed preloads cannot load modules. Each function checks its arguments before the IPC call,
 *        and ipc.ts checks them again and answers only the trusted top frame; preloads never run in iframes, so widgets and visuals see no window.lumen
 * [PROTOCOL]: Update this header on change, then check CLAUDE.md
 */
const { contextBridge, ipcRenderer } = require('electron')

function markVibrancy() {
  if (process.platform === 'darwin' && document.documentElement) document.documentElement.dataset.vibrancy = 'sidebar'
}
markVibrancy()
document.addEventListener('readystatechange', markVibrancy, { once: true })

const listeners = new Set()
ipcRenderer.on('lumen:connection', (_event, connection) => { for (const listener of listeners) listener(connection) })

async function call(channel, ...args) {
  const reply = await ipcRenderer.invoke(channel, ...args)
  if (reply && typeof reply.error === 'string') throw new Error(reply.error)
  return reply ? reply.value : undefined
}

function text(value, name, limit) {
  if (typeof value !== 'string' || value.length > limit) throw new TypeError(`${name} must be text up to ${limit} characters`)
  return value
}

function rect(value) {
  const { x, y, width, height } = value ?? {}
  if (![x, y, width, height].every(Number.isFinite) || x < 0 || y < 0 || width < 1 || height < 1 || width > 4096 || height > 4096) throw new TypeError('rect must be a finite rectangle up to 4096 per side')
  return { x, y, width, height }
}

function flag(value, name) {
  if (typeof value !== 'boolean') throw new TypeError(`${name} must be a boolean`)
  return value
}

contextBridge.exposeInMainWorld('lumen', {
  connection: () => ipcRenderer.sendSync('lumen:connection'),
  onConnection: listener => {
    if (typeof listener !== 'function') throw new TypeError('listener must be a function')
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  },
  refreshConnection: () => call('lumen:refresh-connection'),
  setWindowTheme: dark => call('lumen:window-theme', flag(dark, 'dark')),
  setWindowTitle: title => call('lumen:window-title', text(title, 'title', 4096)),
  setLocale: id => call('lumen:locale', text(id, 'locale', 16)),
  openExternal: url => call('lumen:open-external', text(url, 'url', 8192)),
  putWidgetScript: code => call('lumen:widget-script', text(code, 'code', 256 * 1024)),
  visualSnapshot: value => call('lumen:visual-snapshot', rect(value)),
  saveDiagnosticFile: (name, content) => call('lumen:save-diagnostic', text(name, 'name', 1024), text(content, 'content', 8 * 1024 * 1024)),
  saveWorkspaceFile: (name, bytes) => {
    if (!(bytes instanceof Uint8Array) || bytes.byteLength > 25 * 1024 * 1024) throw new TypeError('bytes must be at most 25 MiB')
    return call('lumen:save-workspace', text(name, 'name', 1024), bytes)
  },
  pickSkillPackage: directory => call('lumen:pick-skill', flag(directory, 'directory')),
  openWorkspaceFile: identity => {
    const { topicId, taskId, path, scope } = identity ?? {}
    return call('lumen:open-workspace-file', { topicId: text(topicId, 'topicId', 256), taskId: text(taskId, 'taskId', 256), path: text(path, 'path', 4096), scope: text(scope, 'scope', 64) })
  },
  openLibraryItem: itemId => call('lumen:open-library-item', text(itemId, 'itemId', 64)),
})
