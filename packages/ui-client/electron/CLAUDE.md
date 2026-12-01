# electron/ — Electron 桌面薄壳
> L2 | 父级: ../CLAUDE.md

壳只做三件事：开窗、找到 launchd 常驻的 Mastra 服务并把身份交给受信页面、替页面做用户明确要求的本机文件动作。壳不持有服务进程，不跑 agent。2026-11-30 由 Tauri 换来（Tauri 源码基于 main@6f4f8df，可从 git 找回）；Electron 45.5.0 与 electron-builder 26.18.0 钉死，都是 devDependencies。

```text
electron/
├── main.ts         # 进程入口：窗口、生命周期、导航守卫、协议挂到会话
├── ipc.ts          # 桥接命令：每个 preload 函数一个处理器，只答受信顶层页
├── preload.cjs     # 页面与壳之间唯一的门：contextBridge 白名单
├── connection.ts   # 服务发现（mastra.rs 对等）
├── files.ts        # 工作区/资料库打开、保存限额（files.rs + mastra.rs 保存部分对等）
├── skills.ts       # 技能包读取（skills.rs 对等）
├── locale.ts       # 原生对话框文字的语言表（locale.rs 对等，另加主渲染进程崩溃提示）
├── crash.ts        # 主渲染进程死掉的对策：隔多久算「又一次」，纯函数
├── protocols.ts    # lumen://app 与 lumenwidget://（localhost 登记脚本、w<16 位十六进制> 接收页）两个协议、CSP、三个特权协议登记
├── visual.ts       # lumenvisual://v<16 位十六进制> 可视化源与截图矩形（visual.rs 对等）
├── dev.ts          # npm run desktop:dev：先起 vite 5180，再起 Electron
├── builder.json    # electron-builder 配置
├── tsconfig.json   # 主进程类型检查（Node 类型，可擦除语法）
└── icons/          # 应用图标母版
```

- `main.ts`：1160×800 窗口（最小 720×480），macOS 用 `vibrancy: 'sidebar'` 加透明底色，不设 `transparent`：它会去掉标题栏和三个窗口按钮（原生截图实测）；关窗隐藏，Dock 重开（`activate`）显示并聚焦，⌘Q 与系统退出走 `before-quit` 不被拦。启动、聚焦（2 s）、重开（0.5 s）共用后台发现节流。`trustedPage` 只认 `lumen://app`，未打包且 `LUMEN_DEV_URL` 指向 5180 时才认开发源。所有 webContents 都挂导航守卫：顶层导航与 `window.open` 只放行受信页，http(s) 交系统浏览器，其余丢弃；子帧只能导航到 about:blank、about:srcdoc、可视化接收页（`lumenvisual://v<16 位十六进制>/visual-receiver.html`）与 widget 接收页（`lumenwidget://w<16 位十六进制>/widget-receiver.html`），都不带查询串；开发模式另放行 5180 源。打包后没有任何子帧要进 `lumen://app`（2026-11-30 Q1，assert-shell 走遍各视图、设置、对话 widget 与 HTML 预览，守卫一次未拦）；拒绝 `<webview>`；页面标题不改窗口标题。显式数据根用独立持久分区（`persist:root-<sha256 前 16 位>`），对等 Tauri 每根一份 WebKit 存储。钉住 `IsolateSandboxedIframes`：不透明源的 widget 进独立渲染进程，`while (true) {}` 不冻主界面（E6 实测）。每个可视化页有自己的 `lumenvisual://v<16 位十六进制>` 主机，每个 widget 有自己的 `lumenwidget://w<16 位十六进制>` 主机，与主页面、彼此都不同站，各进各的渲染进程。权限只放行受信顶层页的剪贴板写入与全屏。主渲染进程死掉（`render-process-gone`，干净退出除外）时窗口会一直白屏：`crash.ts` 判定——间隔 ≥10 秒的第一次死自动 `loadURL` 重载一次，10 秒内再死则 `dialog.showMessageBox` 让人选「重试 / 退出」（文字在 `locale.ts`，防死循环；子帧的 widget/可视化死掉不走这里，2026-11-30 补丁单）。
- `ipc.ts`：`fromTrustedTop` 要求发送方是主窗 webContents 的主帧且 URL 受信，iframe 与其他窗口一律得到 `untrusted frame`。回复是 `{ value }` 或 `{ error }`，页面看到壳自己的中文错误。主题明暗用 `nativeTheme.themeSource`（只影响本应用）；标题截 120 字；`visual-snapshot` 用 `capturePage` 只截页面给的矩形（它自己的 iframe，每边 ≤ 4096），10 s 超时，回 base64 PNG，空图报错；保存只经系统对话框，取消不落盘；打开文件用 `shell.openPath`，路径只来自受信服务并经 files.ts 二次核对。
- `preload.cjs`：沙箱 preload 只能是 CommonJS。暴露 14 个函数，参数先在这里校验类型与长度，再由 ipc.ts 校验一次；身份只经 `connection()`（同步）与 `onConnection()` 给顶层页。preload 不进子帧，widget 与可视化里没有 `window.lumen`。首个 `readystatechange` 给 `<html>` 标 `data-vibrancy`。
- `connection.ts`：默认 `~/.lumen-studio` 只唤醒已注册的 `com.lumen.studio`（`launchctl print` 后 `kickstart`，不带 `-k`，不安装、不杀活实例）；`--mastra-data-root` 优先于 `LUMEN_MASTRA_HOME`，显式根只发现不唤醒。私有发现：根是普通目录且他人不可写，文件 0600、非链接、读前读后 inode 一致、≤ 8 KiB；地址只认 `http://127.0.0.1:<port>`，令牌 64 位十六进制。任何错误都不回退到 `~/.lumen-mastra` 或旧 label。
- `files.ts`：工作区文件先向受信服务问 `/lumen/files/location`（topicId/taskId/path/scope），再 realpath 核对在根内、是普通文件、扩展名在可打开表里；资料库原件页面只给条目 id，服务给路径，再核对根叫 `library`、路径正好 `library/<id>/<文件>`、无 `..`、非符号链接。HTTP 用 node:http：不走系统代理、不跟随重定向、5 s 超时、响应 ≤ 16 KiB。诊断 JSON ≤ 8 MiB 且必须能解析；工作区文件经 IPC 直接收字节，≤ 25 MiB，先校验再开对话框。
- `skills.ts`：选中的目录或 Markdown 才读；32 MiB、4096 项、32 层；拒绝链接与特殊文件；保留空目录、相对结构与执行位。
- `locale.ts`：只有七条原生文字（技能目录/技能 Markdown 选择框、保存框标题，以及主渲染进程接连崩溃时的提示：标题、带 `{reason}`/`{code}` 的正文、重试、退出），未知语言用英文。
- `protocols.ts`：`lumen://app` 是标准、安全、支持 fetch 与 CORS 的特权协议，从 app.asar 里的 `dist/` 读文件（asar 没有 realpath，按 resolve 后前缀判断；路径百分号编码坏了 `decodeURIComponent` 会抛 URIError，与 `visual.ts` 一样答 404，2026-11-30），只给 HTML 加 CSP 响应头。CSP 与原 `tauri.conf.json` 逐字相同，每个 HTML 只追加自己内联脚本的 sha256（同 Tauri），所以 widget 接收页自己的脚本能跑，运行时插入的内联脚本与 eval 仍被拦。`lumenwidget:` 是标准、安全、支持 CORS 的特权协议（标准才让主机成为站点）：`localhost` 主机只回登记过的脚本（每段 ≤ 256 KiB，最多留 64 段，满了丢最旧的），带 `Access-Control-Allow-Origin: *` 以便接收页用 crossOrigin 加载拿到真实报错；`w<16 位十六进制>` 主机只回 `/widget-receiver.html`（不带查询串），字节是 dist 里同一份，响应头 CSP 是 `cspFor` 同一结果；其他主机与路径 404，`lumen://app/widget-receiver.html` 也 404。主机名形状来自 `src/components/widget/origin.ts`，宿主每挂一个 widget 抽一个。Node 的 URL 对自定义协议给出 origin "null"，所以比较协议与主机。`readInside` 是 dist 内取文件的唯一实现（拒 `..`、越界与非普通文件），visual.ts 共用。
- `visual.ts`：`lumenvisual:` 是标准、安全、支持 fetch 与 CORS 的特权协议。主机名只认 `v` 加 16 位小写十六进制（`VISUAL_HOST`），宿主每挂载一个 iframe 用 crypto 新抽一个；localhost 与其他主机一律 404。每份文档因此是独立站点、独立渲染进程：打包副本实测，所有页面共用 `localhost` 时，一个卡在长同步计算里的页面会占住同站进程，同一视图里「回到上一版」或 AI 修正后的新版都画不出来（2026-11-30，Q8）。只答接收页（模板来自 `src/components/visual/receiver.html`，`%ORIGIN%` 换成请求自己的主机）与 `dist/visual-kit/` 下的三类文件：kit 自己的 .js/.mjs/.css 单层文件名（来自 `public/visual-kit/`）、frame.ts 里 VENDOR 的精确文件与 D3_SHELL、VENDOR_DIRS 前缀下的单层字体文件名（.woff2/.woff/.ttf，KaTeX 字体）。其余一律 404。每个回答都带 `Access-Control-Allow-Origin: null`：只有不透明源的页面要以模块方式读 kit。比 Tauri 的 visual.rs 严：后者放行 `/visual-kit/` 下全部文件。
- `dev.ts`：开发联调，不加新包；`desktop:dev` 结束任一方都会停掉另一方。
- `builder.json`：appId `com.lumen.studio`、产品名 Lumen、本机 ad hoc 签名（`identity: "-"`）、只出 `.app`（`--mac dir`）、产物在 `target/desktop/`（已被 .gitignore 的 `target/` 覆盖）。包里只有 `dist/`、`electron/*.ts`（除 dev.ts）、`preload.cjs`、`src/components/visual/` 的 frame.ts 与 receiver.html、`src/components/widget/origin.ts`（主进程读它们）与 package.json，不带 node_modules。测试副本用 `-c.appId=com.lumen.studio.eltest -c.productName=LumenEl -c.extraMetadata.productName=LumenEl`，userData 落在 `~/Library/Application Support/LumenEl`。
- `icons/`：`icon.png` 是 1024 全幅不透明母版（2026-09-20 用户提供的飞鸟星芒水彩），`icon.icns` 由它派生；系统负责裁圆角，母版不留透明边、不预加底板。

依赖方向：main → connection / protocols / visual / ipc；ipc → files / skills / locale / protocols / visual；protocols → `src/components/widget/origin.ts`，protocols、visual → `src/components/visual/frame.ts`（只取常量）。除 main.ts 与 ipc.ts 外都不导入 electron，tests/electron-shell.test.ts 在纯 Node 里测它们；打包后的行为由 scripts/desktop/ 验证。

[PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
