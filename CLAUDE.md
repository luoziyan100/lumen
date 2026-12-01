# Lumen — 本机论文研究工作台

Mastra 1.85.0 + Memory 1.41.2 + LibSQL 1.31.1 + Hono + React 19 + Vite + Electron 45.5.0 + Excalidraw 0.18.0-9fbeaed

产物是可审阅的文件。Mastra 管执行、消息和恢复；Lumen 管主题、资料库、白板、研究工具、材料边界与桌面交互。

```text
packages/
├── mastra-service/  # 唯一服务：原生 Controller/Agent/Memory 与研究领域
└── ui-client/       # 官方 HTTP/SSE 客户端与 Electron 薄壳
doc/                 # 架构与设计决策，mastra/ 为当前运行架构
briefs/              # 实施记录与历史工作线
scripts/             # 开发进程组合；旧测试矩阵脚本只保留历史核查
```

- `package.json`：两个 workspace 与统一开发、类型、行为验证命令，Node 24 起。
- `package-lock.json`：精确依赖解析；框架升级须验证 Controller 与 processor 的实际行为。
- `AGENTS.md`：协作与分形文档约束。

## 运行边界

- 正式数据根 `~/.lumen-studio`、LaunchAgent `com.lumen.studio`（运行本仓库 main 源码）、开发根 `~/.lumen-studio-dev`。旧形态的 `~/.lumen-mastra` 原样保留，`com.lumen.mastra` 已于 2026-11-12 停止并注销（旧形态源码在 git `63f9707`，需要时可检出后重新安装）；更早的 `~/.lumen` 同样保留。新服务与部署拒绝打开或接管旧根和旧 label。
- 桌面默认发现新服务；缺服务可重试，任何失败都不回旧 WS。显式 `--mastra-data-root` 只选择独立根。
- 会话身份固定 `topicId:taskId`；同主题的对话共用一个主题工作区。原生 Memory 是消息真源，SSE 断线后补取持久历史。
- 主题、资料库、引用、白板、解读和阅读游标在 `catalog.sqlite`；模型只经主题引用读资料库（R15）。游标不改框架 thread 时间。设置/凭证只存私有文件，HTTP 只返回掩码。
- 一个主题同一时刻只跑一段对话（R1，含等用户回应）；白板是人与 AI 共画的 Excalidraw 画布；AI 只经 board_* 工具写（擦用户的笔画可一键恢复，用户的字擦不了），每次运行留一个快照。
- 主任务写主题工作区；只读角色不能写；可写专家各有独立 `workers/` 子目录；专家与技能全局一组（内置 > 用户 > 插件）。箱内代码、合法专家委派和工作区技能安装默认自动执行；显式权限保留，Seatbelt 和网络白名单始终生效。
- 角色、资料与完整模型配置变更串行且与执行互斥；纯模型选择可在运行中保存，只对新对话生效，当前会话沿用启动时模型。停止先取消父子运行，再等待实际输出落盘，最后关闭存储。
- 主运行默认最多 100 步、1200 秒活动时间，问答/审批等待暂停计时。输入裁剪不删历史，模型可用 `read_history` 找回原文。

## 开发与交付

提交默认只落到本地，**不推送**；何时推 `origin/main` 由负责人逐次决定（先提交后推送是常态，不是异常）。

```sh
npm install
npm run dev          # 默认 ~/.lumen-studio-dev；浏览器 localhost:5180
npm run typecheck
npm test
npm run verify       # 当前两包行为验证 + 主题合同
npm run desktop:build -w packages/ui-client
```

服务安装使用显式 Node/工程/数据根，见 `packages/mastra-service/scripts/CLAUDE.md`。正式常驻使用 launchd，禁止 nohup。

桌面交付流程（改 UI 后必做，不要问，默认做）：`pkill -x Lumen` → `npm run desktop:build -w packages/ui-client` → 产物 `packages/ui-client/target/desktop/mac-arm64/Lumen.app`（以 electron-builder 日志里 signing 行的 file= 为准）→ `rm -rf /Applications/Lumen.app && ditto <该路径> /Applications/Lumen.app` → `shasum -a 256` 比对两处 `Contents/Resources/app.asar` 一致（UI 与壳代码都在 asar 里；`Contents/MacOS/Lumen` 是 Electron 本体，换版本才变）→ `open /Applications/Lumen.app`。只改服务逻辑不必重装壳，重启 launchd 即可。旧形态 com.lumen.research 包已删除。2026-11-30 起壳是 Electron（Tauri 源码基于 main@6f4f8df 可找回）：首次装 Electron 版前先重启正式服务，服务白名单才认 `lumen://app`；Electron 的 localStorage 在 `~/Library/Application Support/Lumen`，不继承 Tauri 的 WebKit 存储。测试副本必须换身份（`LumenEl` / `com.lumen.studio.eltest`），见 `packages/ui-client/electron/CLAUDE.md`。

## 维护法则

- 源文件保留 INPUT/OUTPUT/POS；结构变化同步所在目录和父级 `CLAUDE.md`。
- UI 使用现有 Kumo 与 tokens，明暗基线与玻璃/纸面皮肤共用 appearance 管道；控件和文档岛保留实色表面。PDF 固定 4.10.38（浏览器版仍可能跑在 WebKit）。
- Node 直接运行 TypeScript，只使用可擦除语法；不引入 enum 或构造器参数属性。
- 应用内全身精灵是唯一形态；桌面精灵已随 Tauri 壳删除（基于 main@6f4f8df 可从 git 找回）。关窗留后台、Dock 重开，⌘Q 与系统退出结束壳进程。解读 widget 与可视化页面各用一次性主机（`lumenwidget://w…`、`lumenvisual://v…`），一页一个渲染进程：一个卡死只坏它自己，不冻主界面，也不拖住别的页。
- 不建立第二套调度、消息库或执行事件协议。领域算法可以独立，原生生命周期差异用有证据的窄适配修正。
- 测试经过实际 Controller、存储、文件和 HTTP；可控模型网络用来验证机制，不能冒充真实模型研究验收。
- 旧 WS/core/runtime 与旧测试已退役，原用户基线的删除前文件有逐项 SHA256 备份；S2 起项目模型、旧导入/legacy 诊断与旧工作台外壳也已退场（备份见 `~/Workspace/tmp/studio-retired/2026-11-12-S2/`）。历史设计文档不作为当前执行合同。

新形态（主题 + 白板学习工作台）：产品宪法 `doc/studio/`；P0 已验收并于 2026-11-12 合入 main，执行合同与验收记录归档于 `briefs/archive/studio-p0/`。

当前架构：`doc/mastra/architecture.md`；迁移状态与切换证据：`briefs/archive/mastra/plan.md`。正式切换和真实专家停止/继续/重启/修订证据见计划第9节；2026-09-20用户复核发现的输入菜单与工作目录恢复缺口单列第10节，不能以此前验收替代本次修正。

[PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
