/**
 * [INPUT]: stage.js 的 kit 登记；check.js 的 report；pin.js 的 pin
 * [OUTPUT]: calc(name, fn, { check, args, expect, tol, pin }) → 包好的函数 f(…)，f.mark(el) 把 el 里的数字记为 calc:name
 * [POS]: 页面内公式（v1 做出来时新补）。拧参数要下游真变，就得在页面里现算；但现算的式子也要有来路：
 *        开页时拿 compute/ 用另一种写法算出的样本逐个核对，差一个就报 error；check 不是数组也报 error，页面照常画完。look 只认核对过、零失败的 calc 作为数字来路（P3）。
 *        pin 给了就把公式出处登记进 __lumenKit.calcs，报告里一并列出。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { kit } from './stage.js'
import { report } from './check.js'

export function calc(name, fn, { check: given = [], args = s => s.args, expect = s => s.expect, tol = 1e-9, pin } = {}) {
  let failed = 0
  const misses = [], check = Array.isArray(given) ? given : []
  if (!Array.isArray(given)) report('error', 'calc', `公式「${name}」的 check 不是数组；写成 run_code 算出的样本 [{ args: [x], expect: y }, …]`)
  for (const s of check) {
    const got = fn(...args(s)), want = expect(s)
    if (!(Math.abs(got - want) <= tol * Math.max(1, Math.abs(want)))) { failed++; misses.push({ got, want }) }
  }
  if (!check.length) report('error', 'calc', `公式「${name}」没有核对样本；让 compute/ 用另一种写法算几组值交给 check`)
  if (failed) report('error', 'calc', `公式「${name}」有 ${failed}/${check.length} 个样本与 compute 不符，如 ${JSON.stringify(misses[0])}`)
  ;(kit.calcs ??= []).push({ name, checked: check.length, failed, pin: pin ?? null })
  const f = (...a) => fn(...a)
  f.mark = el => { el.dataset.src = `calc:${name}`; return el }
  return f
}
