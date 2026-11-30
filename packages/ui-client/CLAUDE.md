# ui-client — Mastra 研究工作台与 Electron 薄壳

> L2 | 父级: ../../CLAUDE.md

React 19 + TypeScript 5.9 + Vite 7 + Electron 45.5.0（electron-builder 26.18.0 打包）。思考/过程视觉使用原generative-loaders 0.1.1与thinking-orbs 0.2.0，输入卡光边使用原border-beam 1.3.0。恢复迁移前 titlebar/sidebar/chat/composer/reader 与外观交互，输入卡左上角添加菜单和双卡工作目录复用旧结构，唯一应用入口连接 Mastra HTTP/SSE；消息、运行状态与子任务来自服务原生接口，界面不维护另一套 agent 循环。

```text
src/
├── main.tsx                 # 唯一入口：经 shell/desktop.ts 取服务连接并装配 StudioApp
├── mastra/                  # 连接、studio 外壳（主题/白板/材料/精灵）、对话、阅读器、技能、角色与诊断
├── assets/                  # A04 masters, compact 2x/3x body WebP, Retina desktop layers and matching heads
├── components/              # Markdown、PDF、HTML、图表、外链与共享卷帘交互
├── appearance/              # 外观偏好解析、持久化与整窗应用
├── i18n/                    # UI language: en/zh catalogs, Intl formatting, useT/t, service error codes → text
├── mermaid/                 # 图表语法、主题颜色、测量与缩放
├── scroll/                  # 阅读器与图表共享的滚动诊断
├── shell/                   # 与桌面壳的唯一接触点（desktop.ts）与技能包选择
├── sourceCite.ts            # 引用 URL 解析与站点归并
├── openExternal.ts          # 确认后的外链交给系统浏览器
├── trustedHosts.ts          # 用户允许跳过确认的域名
└── *.css                    # 设计 token、控件映射与全局样式
electron/                   # 桌面薄壳：窗口、服务发现、受信页面桥接、文件动作、三个自定义协议（lumen://app、lumenwidget://、lumenvisual://）
scripts/                    # 主题合同、浏览器验收与打包壳验收（desktop/）
tests/                      # 原生 HTTP/SSE 客户端与保留渲染算法回归
```

## 边界与配置

- 入口：`mastra/studio/StudioApp.tsx` 是桌面唯一工作台——照原型 v7 骨架的圆角面板（8px 外边距与间距、50px 同线头部、14px 同一左缘、四级字阶）：左栏主题与状态灯、中栏头部只有居中分段视图（主题名进窗口标题）（P1-2 起「解读」排第一且为默认：居中衬线一栏、每段带出处签、段内选句开小窗问 AI 并留足迹，素材行「写解读/打开解读」；P1-1 起白板与沉淀可用——沉淀视图 S8：条目新在前、虚线框待验证、原话可展开原文、证据 chip 跳到那块所在的白板或报已删、行内改字与删除问一次；写满行/块上入口/视图按钮三个入口共用一个单行输入，报价单在输入上方逐段删除线可放回再删；2026-11-29 起概念图开放：物料清单/供应链/全部三种画法同一份全局数据，elkjs 0.9.3 分层布局，右栏可改名、删除、落回解读块或打开对话；可视化/全部仍如实占位）与同行头部的原件分屏（可拖分隔条，白板 ≥360、阅读器 ≥420，先压阅读器）或铺满中栏（Esc 还原）、右栏「素材」、对话精灵（头像可拖到整个窗口任意位置并记住，浮窗从头像柔和展开/缩回，也可停靠成面板）；左右栏可收起到宽 0（⌘B / ⌘⌥B，记在 localStorage）。白板对人只读（当前块带「从这块写一条沉淀」入口，settled 块带已留标记）；沉淀是用户自己的话（R13），写入只经用户 HTTP；刷新靠对话里白板/解读工具完成信号 + 运行中 ETag 兜底；会话订阅归 StudioApp，精灵与解读视图共用一条。设置里新增「说话习惯」页（S14：只看与逐条删，AI 只读）。`shell/pickFolder.ts` 与原生命令 `pick_folder` 已在 P1-1（S13）删除：自 S2 起无调用方；`pickSkill.ts` 与 skills.rs 的对话框保留。S2 过渡入口 TopicsEntry、Files 目录轨与 workspace/ 已在 S4 退场（备份 `~/Workspace/tmp/studio-retired/2026-11-12-S4/`，含 SHA256SUMS）；旧 WorkspaceApp 等在 S2 退场（`…/2026-11-12-S2/`）。
- `mastra/data/` 消费服务接口（会话身份 `topicId:taskId`；附件上传进 `/lumen/library` 并引用到主题）；工作区文件和历史都从服务读取，不拼装旧目录或重放旧 WS 事件。
- `components/` 保留与运行时无关的阅读能力；HTML 走隔离 widget iframe，Markdown 外链走统一确认出口。
- `public/visual-kit/` 是可视化页面的 kit（舞台 v0.6 的 Lumen 版），`components/visual/` 是它的宿主；页面只从可视化源加载（桌面 `lumenvisual://`，开发时 vite 插件 `scripts/vite-visual-kit.ts`），three 0.187.0 与已有 d3、KaTeX 按精确版本随应用打包。
- `components/icons.tsx` 是业务图标唯一入口，几何与动效来自 `yan-design-system`(icons/glyphs.ts、icons/motion.css)：自绘纯线条、currentColor、悬停做物件动作(doc/ui-design.md §3.1)，16/18/20三档覆盖行内、按钮和主导航；管理三点与折叠箭头分工，文件类别用轮廓表达，禁止字符和 CSS 尺寸例外。
- `main.tsx` / `vite.config.ts` / `electron/connection.ts` 负责发现服务。冷启动失败展示错误并进行有界退避发现；工作台已经打开后，短暂探测失败保留当前连接，不卸载界面。成功换端口/令牌时替换连接并补取历史，不启动另一个运行时。
- `package.json` 声明浏览器与桌面命令；`tsconfig.json` 检查现役源码；`vite.config.ts` 提供本机开发发现，自托管 Excalidraw 字体，构建时删掉它的 esm.sh 回退源（#12609）；`index.html` 是网页宿主。
- 服务发现：浏览器开发（vite）与桌面 `electron/connection.ts` 都默认 `~/.lumen-studio`，桌面只唤醒 `com.lumen.studio`，不连旧形态 `~/.lumen-mastra`；桌面应用为 `Lumen.app`（bundle id `com.lumen.studio`；S5 时叫 Lumen Studio.app，2026-11-12 合入 main 后改回 Lumen）；参数或 `LUMEN_MASTRA_HOME` 保留隔离预览；旧入口和 WS 回退已删除。2026-11-30 桌面壳由 Tauri 换成 Electron：生产页从 `lumen://app` 加载，服务白名单 `DESKTOP_ORIGINS` 收它；Tauri 的 WebKit localStorage 不迁移（键表见任务报告）。
- 通用语义变量(表面、墨色、强调、材质、字体、字阶、间距、圆角、阴影、动效)来自 `yan-design-system`(`~/Workspace/Projects/yan-design-system`，`file:` 依赖)，main.tsx 依次引入 fonts/tokens/base 与图标动效；本包 `tokens.css` 只放皮肤背景槽、炫光/aurora 装饰与布局尺寸；`theme-celadon.css` 让 Kumo 实色控件同源换肤并对齐内置 Select 图标，`kumo.css` 加载控件，`styles.css` 消费语义变量定义布局与图标对齐，不重缩放图标。
- `styles.css` 只保留现役布局、卷帘、消息、输入卡、阅读器、Mermaid/widget 与全局提示层（`.lumen-tip`，见 components/Tips.tsx）样式，新外壳样式在 `mastra/studio/studio.css`；退役侧栏、附件抽屉、Todo/来源/诊断/HUD 规则已清除。
- 默认外观「清透」：侧栏/标题栏为半透明窗框、正文与工作区为实色内容面，细线分隔不浮卡；桌面端 `data-vibrancy` 下整窗透明，窗框透出 macOS 系统毛玻璃。
- 玻璃反光、边缘和背景饱和度统一随材质 token；纸面关闭面板模糊、按钮扫光及输入卡彩边，面板与浮动跳转按钮使用实色，保留静态表面层次。背景模糊仅处理画布伪层，不模糊正文；浅色遮罩提亮，深色遮罩压暗。
- i18n (2026-11-14): every user-facing string comes from `src/i18n/locales/{en,zh}.ts` (en defines the `Messages` type); components read `useT()`, other code `t()`. Default English, choice in `lumen:locale.v1`, switched in Settings › Appearance › Language without reload; `<html lang>` and the Rust `set_locale` table follow. Service errors are mapped by `code`, never by their Chinese `error` text. Text sent to models stays Chinese in `i18n/locales/model.ts`. `npm run check:i18n` (part of root `verify`) fails on any CJK string literal or JSX text outside `src/i18n/locales/`. See `src/i18n/CLAUDE.md`.
- `components/disclosure/` 共用原卷帘时序与三层容器；`styles.css` 的开合/错峰只命中当前层，父级展开不得覆盖已收起的子会话。

## 开发纪律

执行 `npm run typecheck -w @lumen/ui-client`（含 `electron/` 的类型检查）、`npm test -w @lumen/ui-client`、`npm run check:i18n -w @lumen/ui-client`、`npm run build -w @lumen/ui-client`；桌面构建 `npm run desktop:build -w @lumen/ui-client`，开发联调 `npm run desktop:dev -w @lumen/ui-client`。打包壳的安全与生命周期用 `scripts/desktop/` 在测试副本上验证。Node 回归不证明桌面交互通过。

界面颜色、阴影与字体消费 token，控件沿用 Kumo；PDF 渲染保持 pdfjs-dist 4.10.38（当初为避开 WebKit ESM 回归钉住；桌面已是 Chromium，浏览器版仍可能跑在 WebKit，升级另行验证）。修改界面后同步文案、局部地图与文件契约。 New UI text goes into both catalogs (en first; zh is type-checked against it), never as a literal in a component.

## 迁移记录

2026-09-19：旧 WS 客户端、ChatItem reducer、旧项目/会话编排与旧组件退役。退役原文件按相对路径保存在部署备份中并逐项校验 SHA-256；历史测试矩阵保留历史含义，不宣称迁移后自动覆盖。

依赖收口：移除无现役引用的 shaders-react；Mermaid 固定 11.16.1。2026-09-20按原源码恢复思考/工具过程展示，重新接入 generative-loaders 0.1.1 与 thinking-orbs 0.2.0，分别负责等待光圈和工具状态球。

[PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md

桌面精灵已随 Tauri 壳删除（2026-11-30，基于 main@6f4f8df 可从 git 找回）；应用内全身精灵是唯一形态，不调用任何原生命令。SpriteFigure 仍是可独立替换的绘制边界。浏览器与打包壳的验收入口见 scripts/CLAUDE.md。
