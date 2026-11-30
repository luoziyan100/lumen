# scripts/desktop/ — 打包壳的验收
> L2 | 父级: ../CLAUDE.md

只针对打包后的测试副本（`LumenEl.app`，bundle id `com.lumen.studio.eltest`），不启动正式身份的包。数据根只用 `/tmp/lumen-el-*`。Playwright 从 `/tmp/lumen-s0-pw` 导入，与其他浏览器断言相同。

- `desktop-fixture.ts`：在给定隔离根上起真实服务（只替换模型网络），白名单是服务的 `DESKTOP_ORIGINS` 加 5180。种一个主题，让每个视图都有内容：两节解读（其中一个带内联脚本的 widget）、8 个概念与 5 条线、AI 画的一张白板、两条沉淀。打印 `ready <port>`，收到 SIGTERM 时退出并删掉发现文件。
- `assert-shell.mts`：打包副本的安全与对等断言（36 条）。存储落点（userData 必须是 LumenEl，否则拒跑；显式根用独立分区）；顶层页有 `window.lumen` 且只有 14 个白名单函数，身份等于私有发现；沙箱 widget 帧里没有 `window.lumen` 与身份，碰不到 parent/top，`self.origin` 是 null；坏参数（`..`、斜杠、未知 id、宿主路径、超限字节、非 JSON、非 http 链接、超长脚本、类型不对）全被拒，且没有触达对话框、系统打开或浏览器；真实条目只打开 `library/<id>/<文件>`；可视化源 `lumenvisual://v<16 位十六进制>` 的接收页、kit、所列 vendor 文件、d3 壳与 KaTeX 字体答 200 且带 `Access-Control-Allow-Origin: null`，未列文件、`..`、别的路径、localhost 与别的主机答 404，帧只能加载这种主机上的接收页，`visualSnapshot` 回的 PNG 正好是所给矩形（坏矩形在拒绝清单里）；顶层导航与 `window.open` 留在 `lumen://app`，http(s) 交系统浏览器，file: 不处理；CSP 响应头与原 Tauri CSP 逐字相同，顶层页插入的内联脚本与 eval 被拦，widget 里 lumenwidget: 脚本能跑、它运行时插入的内联脚本与 eval 被拦；窗口标题、标题栏三个按钮（经 System Events 读）、明暗、120 字截断、原生对话框语言；生命周期：关窗隐藏、`open` 触发 Dock 重开显示、quit Apple 事件结束进程、服务不随壳退出；服务停时显示错误与重试按钮，服务换了令牌后点重试能进工作台。主进程里只替换 `shell.openExternal`、`shell.openPath`、`dialog.showSaveDialog` 做记录。
- `visual-fixture.ts`：assert-visual 的数据。隔离根上起真实服务（只替换模型网络），种主题「圆上的点」、圆的论文与一节解读；模型收到「PAGE:<名>」就 run_code 再 visual_write（ok* 写圆的页面，stuck* 写 fib(60) 深递归页），所以应用自己对话里写的一版会像真模型那样跟到视图。stdin 一次一条：`PAGE <名>` 从服务端会话写一版，答 `wrote <版本>`。
- `assert-visual.mts`：可视化在打包副本里的恢复断言（7 条，Q8）。fib(60) 卡住时应用照常应答、约 15 s 出失败行；不离开视图点「回到上一版」，好的一版 3 s 内画完且换了渲染进程；对话里写的修正版同样 3 s 内画完；卡住的进程在帧卸下后被回收（记秒数，实测 1–10 s）；连开 10 版各自一个进程，15 s 后只剩一个可视化进程、渲染进程数回到起点。证明每份文档一个 `lumenvisual://v<16 位十六进制>` 主机后，一个卡住的页面占不住下一份文档。
- `isolation.mts`：E6 实验。每种开关各跑一次（默认、禁用、启用 `IsolateSandboxedIframes`），按产品路径（沙箱接收页 + lumenwidget 脚本）放一个 `while (true) {}`，记录主帧与 widget 帧的 OS pid、渲染进程数、内存，以及主页面 evaluate 往返、定时器、切视图的耗时。

用法（在 packages/ui-client 下）：先 `npm run build`，再用 builder.json 加测试副本参数打包到 `/tmp/lumen-el-app`；`ROOT=/tmp/lumen-el-assert node --import <playwright 重定向> --experimental-strip-types scripts/desktop/assert-shell.mts`。

[PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
