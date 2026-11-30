# src-tauri/ — Mastra 桌面薄壳
> L2 | 父级: ../CLAUDE.md

原生层只提供窗口、受信连接和用户文件动作。Agent、运行状态与存储由 Mastra 服务管理，壳不持有服务进程。

```text
src-tauri/
├── src/
│   ├── main.rs
│   ├── mastra.rs
│   ├── files.rs
│   ├── skills.rs
│   ├── sprite.rs / sprite_model.rs / sprite_macos.rs
│   └── CLAUDE.md
├── tauri.conf.json
├── Cargo.toml / Cargo.lock
├── build.rs
└── icons/
```

- `src/main.rs`：1160×800 原生窗口(macOS 透明窗口 + 系统侧栏毛玻璃，注入 `data-vibrancy`；只有主题声明透明的区域才透出)、外观明暗同步、窗口标题跟当前主题（`set_window_title`，截 120 字）、文件夹选择、系统浏览器外链、widget 脚本注册与 URI 协议；macOS 关窗隐藏、Dock 重开显示，Cmd+Q 只退出窗口进程。
- `src/mastra.rs`：默认 `~/.lumen-studio`（只唤醒 `com.lumen.studio`），参数 `--mastra-data-root` 优先于 `LUMEN_MASTRA_HOME`；私有发现验证后只向可信顶层页面注入 HTTP 身份，失败显示重试入口。
- `src/files.rs`：系统文档打开先向受信服务验证主题工作区文件归属（topicId/taskId），二次确认实际路径，禁止页面传入任意宿主路径；资料库原件（`open_library_item`）页面只传条目 id，服务按 id 给真实路径，原生层再核对根是 `library/`、路径正好是 `library/<id>/<文件>`、无 `..`、非符号链接的普通文件。
- `src/visual.rs`（2026-11-29）：`lumenvisual://localhost` 协议只发打包的接收页、kit 与三个库（ACAO 为 null，因为页面是不透明源）；lumenvisual:// 下只有接收页能被框架加载（main.rs 的 on_navigation 过滤）；`visual_snapshot` 用 WKWebView takeSnapshot 截可视区域里 iframe 那一块，回 PNG base64。
- `src/skills.rs`：原生选择完整技能包，保留脚本、资源和空目录相对结构，32 MiB/4096项/32层限制且拒绝符号链接。
- `src/sprite*.rs`：纯模型判定唯一形态，动作层执行透明置顶窗口、位置记忆与单订阅投影，macOS 通知适配只报告生命周期事实。
- `src/CLAUDE.md`：原生职责与依赖地图。
- `tauri.conf.json`：应用身份与最小 CSP；`macOSPrivateApi` 开启以允许窗口透明(私有 API，不可上架 App Store)；脚本仅 self/lumenwidget，无 unsafe-inline/eval；frame-src 放行 lumenvisual:（可视化页面）；服务连接仅本机 HTTP。
- `Cargo.toml` / `Cargo.lock`：Tauri、rfd、serde、base64 0.22、reqwest 0.13，以及沿用锁定版本的 objc2 通知桥；可视化截图直接声明 objc2-web-kit 与 block2，版本钉在 Cargo.lock 已解析的版本，不引入新 crate；二进制名Lumen，reqwest只连私有发现的本机服务，不跟随重定向或系统代理。
- `build.rs`：Tauri 构建元数据。
- `icons/`：用户提供的飞鸟/星芒水彩图标，全幅1024母版派生桌面各尺寸与ICNS/ICO，详见局部地图。

正式入口发现失败时只对已注册的 `com.lumen.studio` 执行不带 `-k` 的 kickstart，不安装服务、不杀活实例。显式隔离根不会唤醒正式服务。启动、聚焦和重开共用后台发现节流，UI 重试始终读取当前私有令牌。

`save_diagnostic_file` 保存有界诊断 JSON（8 MiB）；`save_workspace_file` 先校验 base64 编码长度，再解码并限制 25 MiB。二者共用原生对话框，只写用户选择位置、取消不落盘，不接受目标绝对路径。HTML/widget 沿用网页沙箱与 lumenwidget 脚本通道。

2026-09-19：默认入口切换 Mastra，退役旧 WS、sidecar、launchd 安装/交接及旧工作区路径解析。删除前源码备份及摘要位于 `~/.lumen-mastra-preview/deployment/retired-source/desktop-default-20260919T041409Z/`。

[PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md

2026-09-20：应用图标替换为用户提供的水彩飞鸟与金色星芒，去除展示稿外围白底；系统合成验证后改为不透明全幅母版，避免重复圆角底板与内缩。应用身份保持com.lumen.research。2026-11-12（studio S5）：新形态独立应用 `Lumen Studio.app`，bundle id `com.lumen.studio`、窗口标题 Lumen Studio，与旧 `Lumen.app`（com.lumen.research）并存，WebKit 存储互不相干。2026-11-12 合入 main 后显示名改回 `Lumen.app`、窗口标题 Lumen，bundle id 仍为 com.lumen.studio；旧 com.lumen.research 包已移出 /Applications。

2026-11-12：应用内 60×92 全身精灵与 156×238 桌面精灵共享显示层；原生判定关窗/最小化/恢复与 ⌘H，退出不阻止系统终止。隔离数据根使用独立 WebKit 存储，避免正式外观、锚点和开关进入测试或被测试覆盖。仅调试构建引入 scripts/sprite/trace 的取证命令与初始化脚本。

桌面形态当前隐藏：src/sprite.rs 的 DESKTOP_ENABLED=false 使setup在创建窗口和注册通知之前返回，transition不执行桌面生命周期；主窗口关窗隐藏、Dock重开与⌘Q保留。恢复须同时开启前端preference.ts常量并重建。
