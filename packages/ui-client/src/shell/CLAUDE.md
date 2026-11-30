# shell/ — 桌面能力薄封装

> L2 | 父级: ../../CLAUDE.md

- `desktop.ts`：UI 与桌面壳的唯一接触点。`desktop()` 返回 preload 暴露的 `window.lumen`（浏览器里是 null，调用方保留浏览器分支），`initialConnection()` 桌面从壳取、浏览器开发取 vite 注入的 `__LUMEN_MASTRA__`，`onConnection()` 订阅壳推来的新身份。别的文件不直接读 `window.lumen` 或任何 Electron API。
- `pickSkill.ts`：用户选择技能目录或Markdown后生成完整相对文件清单；桌面经 desktop.ts 拿到字节、保留空目录和脚本执行位，浏览器使用File目录信息。

2026-09-19：旧栏宽 hook 与旧工作区路径拼装退役；文件读取交给 Mastra 服务的权限边界。

[PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
