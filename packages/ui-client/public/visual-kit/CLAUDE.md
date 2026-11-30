# public/visual-kit/
> L2 | 父级: ../../CLAUDE.md

可视化页面的 kit，舞台 v0.6 kit 的 Lumen 版。页面在断网沙箱里，以 `@lumen/kit` 引入它。开发时由 vite 插件发出，桌面里由 `lumenvisual://` 发出。依赖方向：组件 → stage.js → 宿主（`src/components/visual/VisualView.tsx`）。组件之间只经 `window.__lumenKit` 登记相见。

- `receiver.js`：接收页的唯一脚本。收到宿主的一份完整文档，就用 document.write 换掉自己。CSP 留在文档上，页面在它之下运行。
- `stage.js`：kit 与宿主之间的唯一通道：hello、init、theme、state、goto、bet、revealed、rendered 都经它收发。`stage.color(名)` 取当前主题的实际颜色，给 canvas 与 three.js 用；宿主换明暗时发 theme，它换掉变量，主题真的变了才通知 `on('theme')` 重画。持有 `kit` 根对象与 `kit.setBasis`。init 带 `audit: true` 时，rendered() 先跑 audit.js，报告随 lumen:rendered 交出。
- `audit.js`：页内自检，即舞台 look.mjs 的检查搬进页面。每版只跑一次，跑时用 clip-path 让页面隐身，动过的都复原。不用 visibility：它会继承给每个元素，底线与依据的可见性判断就全判成看不见。报告含档位、错误、数字来路、读法、同量、半步动态、押注同屏（narrow 以贴底的题目卡为准）、字号底线（小于 11px 记 warning）、底线、依据，以及每个参数、控件、相机改的是 data 还是 view。没有一处改 data 记 error（W1）。
- `check.js`：自检中心。report、runChecks、数字来路、读法覆盖、重叠、主画面占比、同量。
- `shell.js`：页面壳子，按容器切 wide / mid / narrow / tiny 四档。scale 填法只在 wide / mid 整体缩放，放得下时垂直居中；narrow 与 tiny 原尺寸滚动，不缩放（2026-11-30，字号底线 11px），narrow 与 tiny 的题目槽贴在视口底边。tiny 档的结果条排在主画面下方，不压标题。
- `predict.js`：三种押法（choice / value / curve），松手即押，揭晓后走到题目的那一刻。
- `moment.js`：「那一刻」的调度点。step、params、camera 三类驱动在这里登记。
- `params.js`：参数控件，驱动带校验过的 specs。`handle.js`：画面元素做控件，合成指针事件也能走通。
- `scene3d.js`：3D 场景，灯、地面、材质由主题定。没有存过的视角时，首帧按全部可见形体的包围球取景。画布登记成 camera 柄，3D 拾取带 hold()。
- `motion.js`：补间时钟与探针。`stepper.js`：步进条。`plot.js`：d3 曲线。`bars.js`：对比条。`math.js`：KaTeX 公式。
- `data.js`：读 visual_write 交来的文件，带运行记录。`calc.js`：页内现算，有核对；check 不是样本数组时报 error，页面照常画完。`pin.js`：出处钉，点它经宿主落回原文。
- `note.js`：「推断」「示意」常显上标。`basis.js`：「依据」开关的页面半边与两种审计。`legend.js`：读法栏。`tip.js`：唯一悬停层。
- `index.js`：`@lumen/kit` 的门面。plot、scene3d、math 各走自己的入口。
- `kit.css`：kit 的全部样式，颜色只用宿主注入的 `--lm-*`。

[PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
