# components/visual/
> L2 | 父级: ../CLAUDE.md

中栏「可视化」视图的宿主半边。页面是 AI 用 visual_write 写的完整 HTML，跑在不透明源的沙箱 iframe 里。kit 半边在 `public/visual-kit/`，服务半边在 `mastra-service/src/studio/visual-*.ts`。宿主是唯一的判题转交者与状态保管者：页面拿不到答案，也存不了东西。

- `frame.ts`：页面运行环境的唯一描述。VENDOR（three 0.187.0、d3、KaTeX 的精确文件）、VENDOR_DIRS（KaTeX 字体目录）、D3_SHELL（构建写出的 d3 ESM 壳）、import map、可视化源（页面不走 http 时，即打包的壳，用 `lumenvisual://v<16 位十六进制>`，每挂载一个 iframe 新抽一个主机，各自独立站点与渲染进程，一个卡住的页面占不住下一份文档；走 http 时用开发服务器）、主题变量（明暗各一套；2026-11-30 补齐 violet、yellow 的 -soft，每个系列色都有 -soft）、`pageDocument()` 给页面装的 head。壳的协议（`electron/visual.ts`）、vite 插件与宿主都读它，三处不会漂开。它不导入任何模块，顶层不碰 DOM：Electron 主进程也加载它，打包时随 builder.json 带进 app。
- `receiver.html`：接收页模板。CSP 只放行可视化源，`connect-src 'none'`，断网。壳与 vite 插件都把 `%ORIGIN%` 换成可视化源再发出。
- `VisualView.tsx`：视图本身。每个 Stage 挂载时定一次可视化源（`useState(visualOrigin)`），iframe 地址与 import map 用同一个主机。没有可视化时只有台灯。有时一条细顶栏（标题、「依据」开关、有上一版时的「回到上一版」）在上，iframe 占满其余。整栏给浮着的精灵让位（2026-11-30）：与解读共用 `mastra/studio/sprite-room.ts`，在精灵所在一侧加内边距，页面最窄 360px；只改样式，页面不重载、状态不丢。页面出错或 15 秒没画完，显示一行失败提示和「请 AI 修正」（发 `MODEL_TEXT.visualFix`）。15 秒只在窗口可见时计：窗口隐藏或被遮挡时 WebView 停 rAF，kit 的 `rendered()` 等不到帧；到点时 `document.hidden` 就不判失败，等可见后重计 15 秒。15 秒没画完也交一次 look，report 带 `failed` 与第一条诊断，visual_look 据此告诉模型页面坏了。每版每台机器自检一次：init 带 `audit`，页面画完交回报告，宿主等 900ms，在桌面壳里且 iframe 完整可见时经 `shell/desktop.ts` 的 `visualSnapshot` 截屏（壳用 `capturePage` 只截 iframe 矩形），连同报告与诊断 POST `/look`。押注经服务判题，揭晓转回页面。页面状态按版本存 localStorage。「原文」走解读的分屏阅读器。服务交来的 html 已插循环护栏：护栏打断循环时（`lumen:diag` 来源 `loop`，原因带原代码行列），宿主立刻交失败 look，画完前后都交，每份文档一次；用户已离开视图就不带截图。保险丝（2026-11-30）：发页面前先 POST `/open`，服务记「正在打开」；页面交回 rendered 或任何 look、或视图卸下时清掉。所有保险丝请求排成一条串行链，重挂载不会打乱先后。app 冻住或被杀时记号留着，下次打开服务答 hung：不运行这一版，原处只显示「这一版卡住了」与「回到上一版」「请 AI 修正」「仍然打开」，发现的那一次交 `{ failed, hung }` 的 look（`MODEL_TEXT.visualHung`）。「仍然打开」只对当前视图强制运行，再卡住照样拦。记号存服务端，不存 WebView：冻在写入落盘之前也拦得住，换壳也不变。服务答 409（显示的一版已不是当前版）时不运行它，先让 useVisuals 重取再打开新的一版：打包 app 实测过，过时的卡住页曾因「出错就运行」再次冻住应用。换明暗不重挂载（2026-11-30）：宿主发 `lumen:theme` 带新变量，页面状态留着，kit 的 `theme` 监听者（scene3d、页面自己的 canvas）原地重画。
- `useVisuals.ts`：视图的数据。主题的可视化清单、当前论文那一件（ETag）、回退。刷新只靠对话里完成的 visual_write 与运行中 5 秒兜底。`latestVisualWrite` 给 StudioApp 跟随本轮刚写的那件。
- `visual.css`：视图样式，只用现有 token。顶栏工具不折行。「这一版卡住了」那一行居中放在页面的位置。材料行的「做可视化」胶囊也在这里，类名 `material-visual` 与 `material-reading` 分开，解读的选择器保持唯一。

[PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
