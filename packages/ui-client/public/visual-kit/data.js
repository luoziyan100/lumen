/**
 * [INPUT]: 宿主在 lumen:init 里交来的数据文件（kit.files：路径 → { content, prov }，prov 是 run_code 的运行记录）；stage.js 的 kit 登记；tip.js；check.js 的 report
 * [OUTPUT]: load(path) → { data, prov, path }；mark(el, loaded) —— 让 el 里的数字算「来自真实计算」，悬停看产生它的代码与运行记录
 * [POS]: 真数据组件的浏览器半边。没有运行记录的文件不算真数据：load 直接报 error，页面就不能拿它冒充计算结果。
 *        页面是不透明源，不能 fetch；数据随 init 进来。产出它的是服务端 run_code 的运行记录，visual_write 存进库时一并带上。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { kit } from './stage.js'
import { tip } from './tip.js'
import { report } from './check.js'

export async function load(path) {
  const file = kit.files?.[path]
  if (!file) { report('error', 'data', `读不到数据文件 ${path}：visual_write 没有带上它`); throw new Error(`no data ${path}`) }
  if (!file.prov) report('error', 'data', `${path} 没有运行记录。真数据必须由 run_code 跑脚本产出`)
  const data = path.endsWith('.json') ? JSON.parse(file.content) : file.content
  const prov = file.prov ?? null
  kit.data.push({ path, script: prov?.script, ranAt: prov?.ranAt })
  return { data, prov, path }
}

function card(loaded) {
  const p = loaded.prov ?? {}
  const div = document.createElement('div')
  div.innerHTML = '<div class="lm-tip-k">真实计算</div><pre class="lm-tip-pre"></pre>'
  div.querySelector('pre').textContent = [
    `文件　${loaded.path}`,
    `代码　${p.script ?? '（缺运行记录）'}`,
    `命令　${p.command ?? ''}`,
    `运行　${p.ranAt ?? ''}　用时 ${p.durationMs ?? '?'} ms　退出码 ${p.exitCode ?? '?'}`,
    `日志　${p.log ?? ''}`,
    `sha256　${(p.sha256 ?? '').slice(0, 16)}…`,
  ].join('\n')
  return div
}

export function mark(el, loaded) {
  el.dataset.src = 'data'
  el.dataset.file = loaded.path
  el.classList.add('lm-data')
  tip(el, () => card(loaded))
  return el
}
