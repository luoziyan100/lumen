/**
 * [INPUT]: React、StudioApp（白板工作台外壳）、shell/desktop.ts 的服务连接（桌面由壳给，浏览器开发由 vite 注入）、皮肤、i18n (the stored language loads before the first render)
 * [OUTPUT]: 渲染唯一主窗口
 * [POS]: 应用唯一入口；保留原有冷启动与重试行为。桌面精灵已随换壳删除（基于 main@6f4f8df 可从 git 找回）
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { lazy, Suspense, useEffect, useState } from 'react'
import type { Connection } from './mastra/data/client'
import { bootstrapLocale, errorText, useT } from './i18n/index.ts'
import { keepLiveConnection, refreshConnection, retryConnection } from './mastra/data/connection'
import { initialConnection, onConnection } from './shell/desktop.ts'
import { Button } from '@cloudflare/kumo/components/button'
/** Stands for "no service was discovered" until the catalog can say it in the chosen language */
const NO_SERVICE = 'lumen:no-service'
const MastraApp = lazy(() => import('./mastra/studio/StudioApp').then(module => ({ default: module.StudioApp })))
const connection = initialConnection() ?? { baseUrl: '', token: '', error: NO_SERVICE }
import { bootstrapAppearance } from './appearance'
import 'yan-design-system/fonts.css'
import 'yan-design-system/tokens.css'
import 'yan-design-system/base.css'
import './tokens.css'
import './kumo.css'
import 'yan-design-system/icons/motion.css'
import './styles.css'
import './mastra/views/workbench.css'
import './appearance/fonts.css'

function MainAppRoot() {
  const B = useT().boot
  const [current, setCurrent] = useState(connection)
  useEffect(() => {
    const apply = (next: Connection) => setCurrent(previous => keepLiveConnection(previous, next))
    const stop = onConnection(apply)
    const injected = initialConnection()
    if (injected) apply(injected)
    return stop
  }, [])
  useEffect(() => {
    if (current.error || !current.baseUrl || !current.token) return retryConnection()
  }, [Boolean(current.error || !current.baseUrl || !current.token)])
  if (current.error || !current.baseUrl || !current.token) return <main className="mw-empty" role="alert"><h1>{B.noConnection}</h1><p>{current.error === NO_SERVICE ? B.noService : current.error || B.badConnection}</p><Button onClick={() => { void refreshConnection().catch(error => setCurrent(previous => ({ ...previous, error: errorText(error) }))) }}>{B.retry}</Button></main>
  return <Suspense fallback={<main className="mw-empty" role="status">{B.opening}</main>}><MastraApp connection={current} /></Suspense>
}

bootstrapAppearance()

// The stored language (English on first launch) is loaded before the first paint, so nothing flashes in the wrong language
void bootstrapLocale().finally(() => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MainAppRoot />
  </StrictMode>,
))
