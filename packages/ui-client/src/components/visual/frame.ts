/**
 * [INPUT]: the page html a visual stores; the light/dark choice; whether the window is the Tauri shell
 * [OUTPUT]: VISUAL_SCHEME, VENDOR (served url → node_modules file), IMPORT_MAP, visualOrigin(), receiverUrl(), visualThemeCss(), pageDocument()
 * [POS]: the one description of what a visual page runs on. The Tauri scheme handler, the vite plugin and the host component all read it, so the
 *        import map, the vendored libraries and the head the page gets cannot drift apart. The page is an opaque-origin document: everything it
 *        loads comes from the visual origin (lumenvisual://localhost in the shell, the dev server in a browser) and nothing else
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

export const VISUAL_SCHEME = 'lumenvisual'
export const RECEIVER_PATH = '/visual-receiver.html'
export const KIT_PATH = '/visual-kit/'

export const VENDOR: Record<string, string> = {
  'vendor/three/three.module.js': 'three/build/three.module.js',
  'vendor/three/three.core.js': 'three/build/three.core.js',
  'vendor/three/addons/controls/OrbitControls.js': 'three/examples/jsm/controls/OrbitControls.js',
  'vendor/d3/d3.min.js': 'd3/dist/d3.min.js',
  'vendor/katex/katex.mjs': 'katex/dist/katex.mjs',
  'vendor/katex/katex.min.css': 'katex/dist/katex.min.css',
}
export const VENDOR_DIRS: Record<string, string> = { 'vendor/katex/fonts/': 'katex/dist/fonts/' }

export const IMPORT_MAP = {
  imports: {
    three: `${KIT_PATH}vendor/three/three.module.js`,
    'three/addons/': `${KIT_PATH}vendor/three/addons/`,
    d3: `${KIT_PATH}vendor/d3.mjs`,
    katex: `${KIT_PATH}vendor/katex/katex.mjs`,
    '@lumen/kit': `${KIT_PATH}index.js`,
    '@lumen/kit/': KIT_PATH,
  },
}

export function visualOrigin(): string {
  return '__TAURI_INTERNALS__' in window ? `${VISUAL_SCHEME}://localhost` : window.location.origin
}

export function receiverUrl(origin = visualOrigin()): string {
  return `${origin}${RECEIVER_PATH}`
}

const THEMES = {
  light: {
    'color-scheme': 'light', '--lm-paper': '#f7f4ee', '--lm-panel': '#fffdf8', '--lm-sunk': '#efebe3', '--lm-ink': '#2b2a27', '--lm-ink-2': '#6b675f',
    '--lm-ink-3': '#a19c92', '--lm-line': '#d9d2c4', '--lm-line-2': '#ebe6dc', '--lm-accent': '#c8682a', '--lm-accent-soft': '#f3dcc8', '--lm-blue': '#3d6fd6',
    '--lm-blue-soft': '#d9e3f8', '--lm-green': '#2f8a57', '--lm-green-soft': '#d6eddf', '--lm-red': '#c23b33', '--lm-red-soft': '#f6d9d6', '--lm-violet': '#7a4fc0',
    '--lm-yellow': '#b58a12', '--lm-shadow': '0 1px 2px rgba(40,30,10,.08), 0 4px 16px rgba(40,30,10,.06)',
  },
  dark: {
    'color-scheme': 'dark', '--lm-paper': '#1c1b19', '--lm-panel': '#252421', '--lm-sunk': '#151412', '--lm-ink': '#ece8e0', '--lm-ink-2': '#aaa49a',
    '--lm-ink-3': '#6f6a62', '--lm-line': '#45423c', '--lm-line-2': '#2f2d29', '--lm-accent': '#e08a4c', '--lm-accent-soft': '#4a3221', '--lm-blue': '#7aa2f0',
    '--lm-blue-soft': '#22304d', '--lm-green': '#5cc08a', '--lm-green-soft': '#1f3a2b', '--lm-red': '#ef6b5f', '--lm-red-soft': '#4a2420', '--lm-violet': '#b08cf0',
    '--lm-yellow': '#e0b84a', '--lm-shadow': '0 1px 2px rgba(0,0,0,.4), 0 4px 16px rgba(0,0,0,.3)',
  },
}
const FONTS = {
  '--lm-sans': '-apple-system, BlinkMacSystemFont, "PingFang SC", "Helvetica Neue", system-ui, sans-serif',
  '--lm-mono': '"SF Mono", ui-monospace, Menlo, monospace',
}

export type VisualTheme = keyof typeof THEMES

export function visualThemeCss(theme: VisualTheme): string {
  return ':root{' + Object.entries({ ...THEMES[theme], ...FONTS }).map(([k, v]) => `${k}:${v}`).join(';') + '}'
}

const DIAG = `(function(){var p=function(o){try{parent.postMessage(Object.assign({type:'lumen:diag'},o),'*')}catch(e){}};
addEventListener('error',function(e){p({kind:'error',message:String(e.message||e.type)+(e.error&&e.error.stack?' '+String(e.error.stack).slice(0,600):''),source:String(e.filename||(e.target&&e.target.src)||'')+(e.lineno?':'+e.lineno+':'+e.colno:'')})},true);
addEventListener('unhandledrejection',function(e){p({kind:'error',message:String(e.reason&&e.reason.message||e.reason)})});
addEventListener('securitypolicyviolation',function(e){p({kind:'csp',message:e.violatedDirective,source:String(e.blockedURI||'')})});
var ce=console.error;console.error=function(){p({kind:'console',message:Array.prototype.map.call(arguments,String).join(' ')});return ce.apply(console,arguments)};
try{new PerformanceObserver(function(l){l.getEntries().forEach(function(x){p({kind:'request',source:x.name})})}).observe({type:'resource',buffered:true})}catch(e){}})();`

function escapeScript(json: string): string {
  return json.replace(/</g, '\\u003c')
}

/** The complete document the receiver writes: diagnostics first, then the import map, the theme and the kit stylesheet, then the page. */
export function pageDocument(html: string, { origin, theme, dev = false }: { origin: string; theme: VisualTheme; dev?: boolean }): string {
  const map = { imports: Object.fromEntries(Object.entries(IMPORT_MAP.imports).map(([k, v]) => [k, origin + v])) }
  const head = [
    `<script>${DIAG}</script>`,
    `<script type="importmap">${escapeScript(JSON.stringify(map))}</script>`,
    `<style id="lumen-theme">${visualThemeCss(theme)}</style>`,
    `<link rel="stylesheet" href="${origin}${KIT_PATH}kit.css">`,
    `<script>document.documentElement.dataset.theme=${JSON.stringify(theme)};window.__lumenDev=${dev ? 'true' : 'false'};window.__lumenKitBase=${JSON.stringify(origin + KIT_PATH)};</script>`,
  ].join('')
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, m => m + head)
  if (/<html[^>]*>/i.test(html)) return html.replace(/<html[^>]*>/i, m => m + '<head>' + head + '</head>')
  return '<!doctype html><head>' + head + '</head>' + html
}
