# components/visual/
> L2 | 父级: ../CLAUDE.md

中栏「可视化」视图的宿主半边。页面是 AI 用 visual_write 写的完整 HTML，跑在不透明源的沙箱 iframe 里。kit 半边在 `public/visual-kit/`，服务半边在 `mastra-service/src/studio/visual-*.ts`。宿主是唯一的判题转交者与状态保管者：页面拿不到答案，也存不了东西。

- `frame.ts`：页面运行环境的唯一描述。VENDOR（three 0.187.0、d3、KaTeX 的精确文件）、import map、可视化源（桌面 `lumenvisual://localhost`，浏览器为开发服务器）、主题变量、`pageDocument()` 给页面装的 head。Tauri 协议、vite 插件与宿主都读它，三处不会漂开。
- `receiver.html`：接收页模板。CSP 只放行可视化源，`connect-src 'none'`，断网。
- `VisualView.tsx`：视图本身。没有可视化时只有台灯。有时一条细顶栏（标题、「依据」开关、有上一版时的「回到上一版」）在上，iframe 占满其余。页面出错或 15 秒没画完，显示一行失败提示和「请 AI 修正」（发 `MODEL_TEXT.visualFix`）。15 秒没画完也交一次 look，report 带 `failed` 与第一条诊断，visual_look 据此告诉模型页面坏了。每版每台机器自检一次：init 带 `audit`，页面画完交回报告，宿主等 900ms，在 Tauri 里且 iframe 完整可见时调 `visual_snapshot` 截屏，连同报告与诊断 POST `/look`。押注经服务判题，揭晓转回页面。页面状态按版本存 localStorage。「原文」走解读的分屏阅读器。
- `useVisuals.ts`：视图的数据。主题的可视化清单、当前论文那一件（ETag）、回退。刷新只靠对话里完成的 visual_write 与运行中 5 秒兜底。`latestVisualWrite` 给 StudioApp 跟随本轮刚写的那件。
- `visual.css`：视图样式，只用现有 token。顶栏工具不折行。材料行的「做可视化」胶囊也在这里，类名 `material-visual` 与 `material-reading` 分开，解读的选择器保持唯一。

[PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
