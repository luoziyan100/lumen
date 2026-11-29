/**
 * [INPUT]: 同目录各组件
 * [OUTPUT]: 页面 import { … } from '@lumen/kit' 拿到的全部核心组件：stage、predict、pin、pinned、legend、glyph、fold、params、stepper、
 *           handle、inferred、illustrative、same、data、calc、tip、report、bars、shell、tween、probe；并装上 basis.js（「依据」开关的页面半边）与 shell.js（页面壳子）
 * [POS]: kit 的门面。只汇集不依赖大库的组件；plot（d3）、scene3d（three）、math（katex）各走自己的入口，用到才加载。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import './basis.js'
export { stage } from './stage.js'
export { report, same } from './check.js'
export { predict } from './predict.js'
export { pin, pinned } from './pin.js'
export { legend, glyph, fold } from './legend.js'
export { params } from './params.js'
export { stepper } from './stepper.js'
export { handle } from './handle.js'
export { inferred, illustrative } from './note.js'
export { tip } from './tip.js'
export { bars } from './bars.js'
export { shell, SHELL } from './shell.js'
export { tween, probe } from './motion.js'
export { calc } from './calc.js'
export * as data from './data.js'
