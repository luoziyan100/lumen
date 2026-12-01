/**
 * [INPUT]: none (no imports, so the Electron main process reads it in plain Node, as it reads components/visual/frame.ts)
 * [OUTPUT]: WIDGET_SCHEME, WIDGET_SCRIPT_HOST, WIDGET_HOST (w + 16 lowercase hex), RECEIVER_PATH, widgetHost(), receiverUrl() (a fresh host on every call in the shell), widgetScriptUrl(id)
 * [POS]: the one place both halves agree on where a widget lives. In the shell every WidgetFrame mount loads the receiver from lumenwidget://w<16 hex>, a host drawn with crypto,
 *        so each widget is its own site and Chromium gives it its own renderer: one stuck widget cannot hold another. Registered scripts stay on lumenwidget://localhost.
 *        A page served over http (browser development) keeps the same-origin /widget-receiver.html. electron/protocols.ts serves and guards these URLs
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
export const WIDGET_SCHEME = 'lumenwidget'
export const WIDGET_SCRIPT_HOST = 'localhost'
export const WIDGET_HOST = /^w[0-9a-f]{16}$/
export const RECEIVER_PATH = '/widget-receiver.html'

export function widgetHost(): string {
  return 'w' + [...crypto.getRandomValues(new Uint8Array(8))].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

export function receiverUrl(): string {
  return window.location.protocol.startsWith('http') ? `${window.location.origin}${RECEIVER_PATH}` : `${WIDGET_SCHEME}://${widgetHost()}${RECEIVER_PATH}`
}

export function widgetScriptUrl(id: string): string {
  return `${WIDGET_SCHEME}://${WIDGET_SCRIPT_HOST}/${id}.js`
}
