# src/
> L2 | 父级: ../CLAUDE.md

- `main.rs`：主窗口与独立桌面精灵、文件夹选择、外链和 widget 脚本协议；set_window_theme 只同步本窗口明暗，不修改系统偏好；set_window_title 只改本窗口标题（跟当前主题）；不创建或持有服务进程，关闭窗口不会停止研究服务；debug_assertions 下额外注册 scripts/sprite/trace 验收模块，release 完全不编译。 另注册 lumenvisual:// 协议与 `visual_snapshot` 命令（visual.rs）。
- `files.rs`：使用私有发现认证读取服务授权的文件位置，二次核对根内普通文档后交系统应用打开，保留同目录相对资源。
- `visual.rs`：可视化源。`serve` 只发接收页、kit 与 vendor 下的精确文件（ACAO null）；`receiver()` 是导航过滤：lumenvisual:// 下只有接收页能被框架加载；`visual_snapshot` 命令按 iframe 在窗口里的矩形调用 WKWebView takeSnapshot，只截屏上可见的部分。
- `skills.rs`：原生选择完整技能目录或Markdown，有限递归读取并保留空目录、相对目录及执行位，拒绝链接与特殊文件。
- `mastra.rs`：默认正式数据根、显式隔离根、私有 discovery 校验及可信页面注入；正式模式只唤醒已注册的 com.lumen.studio，隔离根仅发现；诊断 JSON（8 MiB）和工作区二进制（25 MiB）经原生保存框写到用户选择位置。

- `locale.rs`: the shell's only language state, set by the UI through `set_locale` at startup and on every change; an en/zh table for what macOS draws natively (folder/skill pickers, the save dialog, the desktop sprite's window title and menu); unknown ids are English.

- `sprite_model.rs`：原生事件到唯一形态的纯模型、菜单动作与逻辑坐标夹取；应用隐藏优先于桌面显示。
- `sprite.rs`：DESKTOP_ENABLED默认false，不创建桌面窗、不注册观察者，主窗关窗隐藏/Dock重开；保留窗口切换、菜单、位置存储与投影实现；只缓存主窗口四态字符串，不创建服务订阅；隔离根同时分离 WebKit 的 localStorage，防止测试偏好与正式数据交叉。
- `sprite_macos.rs`：保留生命周期通知观察者；只接主窗口最小化/恢复、应用隐藏/恢复与屏幕变化，不读焦点或遮挡。

依赖方向：main 注册窗口与命令 → mastra 解析根与发现身份 → 唯一 Mastra HTTP/SSE。唤醒在后台线程合并并节流，不运行安装脚本、不重启活实例。旧 WS、sidecar、handover 和旧工作区路径解析已移除。

[PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
