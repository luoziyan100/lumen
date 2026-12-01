# widget/ — 对话网页沙箱

> [PROTOCOL] 成员或职责变更时:先更新本文档,再动代码;完成后自检上级 CLAUDE.md。

职责:把模型输出的 ` ```show-widget ` 围栏渲染为沙箱 iframe 内的交互 HTML/SVG/JS。威胁模型与验收见 `briefs/archive/web-sandbox-widget.md`。

## 成员

- `sanitize.ts` — 流式剥脚本 / 终态轻清理 / CDN 白名单 / 未闭合 script 截断
- `origin.ts` — 壳与页面共用的地址约定，无依赖(主进程在纯 Node 里读它，打包进 asar):`WIDGET_HOST`(w + 16 位小写十六进制)、`widgetHost()`、`receiverUrl()`、`widgetScriptUrl(id)`。壳里每次挂载用 crypto 新抽一个主机，接收页是 `lumenwidget://w<16 位十六进制>/widget-receiver.html`:每个 widget 一个站点、一个渲染进程，一个卡在深递归里的 widget 不拖累同视图里别的与新开的(打包副本实测，2026-11-30)。登记脚本固定在 `lumenwidget://localhost/<id>.js`。http 页面(浏览器开发)仍用同源 `/widget-receiver.html`
- `hoistScripts.ts` — finalize 前把内联 script 登记成 `lumenwidget://localhost/<id>.js` src(地址形状来自 origin.ts)(桌面壳给每个 HTML 的 CSP 只含自身内联脚本哈希,拦动态 textContent/eval);登记经 `shell/desktop.ts`
- `receiver.ts` — receiver HTML 模板(CSP + postMessage + 高度/链接桥);`__widgetSendMessage` 只在岛内最近一次可信 pointerdown/keydown 后 `SEND_WINDOW_MS`(5s)内放行，加载时、定时器和伪造事件发出的一律丢弃;`keydown` 捕获阶段遇 `Escape` 转发 `WIDGET_ESCAPE` 给宿主;`THEME.fillHeight` 切岛内滚动，退出 `fillHeight` 时重置 `_lastH` 并主动重报自然高度;走查仪表 `WIDGET_DIAG`;finalize 吃 CDN + lumenwidget src，按内容与世代幂等，拒绝旧异步脚本回写;lumenwidget: 脚本带 `crossOrigin=anonymous`(scheme 回 ACAO:*)使运行期错误带原文，CORS 加载失败去掉 crossOrigin 重载一次;`WIDGET_PARAMS` 参数单向进页:finalize 带初值，执行脚本前设成只读冻结的 `window.lumenParams`，之后每条消息替换它并派发 `lumen:params`(detail=全部当前值);error 诊断带 `column`,`unhandledrejection` 也报成 error(消息前缀 `Unhandled rejection: `,行列为 0)
- `themeVars.ts` — `collectThemeVars` / `hostChromeIsDark`;暗壳注固定浅档文档色，浅壳镜像深墨与不透明 `surface-*`，内容岛不继承玻璃透明度；receiver 钉 `color-scheme: only light`(防系统暗色自适应抹掉 inline 颜色)
- `../../scripts/vite-widget-receiver.ts` — Vite 插件产出 `/widget-receiver.html`(dev 中间件 + build asset);壳从 dist 读同一份字节，只在一次性主机下供给,`lumen://app/widget-receiver.html` 答 404
- `parseShowWidget.ts` — 围栏分段解析与 partial JSON 提取
- `height.ts` — `nextWidgetHeight`:流式 ratchet、终态可收缩
- `generation.ts` — `widgetGeneration`:终态 html 的内容摘要(FNV-1a + 长度)。终态 html 会原地变的宿主(解读块经 reading_patch 保留 id)拿它做 WidgetFrame 的 key:换代即换新 iframe,同一个 receiver 绝不执行两次脚本;只改参数不换代
- `WidgetFrame.tsx` — 回发消息一律包成 `MODEL_TEXT.widgetSend`(首行 `— 小实验`)，服务端据此不把它算作用户原话(R13);可选 `onEscape` 按 `e.source` 校验后响应 `WIDGET_ESCAPE`;可选 `params`(宿主已按声明校验的值)随 finalize 送入、变化时发 `WIDGET_PARAMS`，从不回读;可选 `onRuntimeError`:每次 finalize 之后的第一个 error 诊断,只报一次、不分早晚(点击或拖动后才出的错也报;2026-11-30 前只看 3s 内),换代重新计——来源是 `lumenwidget://localhost/` 的登记脚本、接收页自身地址或没有来源(无壳退回时接收页自插的内联脚本,Chromium 不给 filename;跨域的 Script error. 行号 0 仍排除)且行号 > 0 的,交 `../codeFrame.ts` 的 `pageErrorText`(位置 + 代码片段,截自对齐前、清理后的 HTML),CDN 库内部、`Script error.`、Promise 拒绝只交消息;iframe.src=origin.ts 的 `receiverUrl()`(禁 srcdoc);finalize 先 `alignInlineScripts` 再 hoistInlineScripts(登记脚本从自己的第一行起报错,补的空行让行列等于模型写的页面),无壳时退回对齐后的 HTML;同代同内容只推送一次并携带世代 token;阅读器 `fillHeight`;白板区块 `light` 固定浅档(不随系统暗色变黑);WIDGET_DIAG 常挂 `data-widget-diag`,可见条默认隐藏(走查开 `localStorage lumen:widgetDiag=1`)
- `AssistantContent.tsx` — 文本 Markdown(含 mermaid)+ widget 交错;流式 `deferMath`;气泡入口;终稿把失败图的修正请求经 onSendMessage 发回会话;memo 包一层
- `../HtmlViewer.tsx` — 工作区 HTML 预览入口(`fillHeight`);同样按 `widgetGeneration(html)` 做 key,文件原地变化即换新 iframe

WidgetFrame 的使用处：解读 `mastra/studio/ReadingWidget.tsx`、对话 `AssistantContent.tsx`(`mastra/views/Conversation.tsx`)、工作区 HTML 预览 `../HtmlViewer.tsx`(`mastra/views/reader/DocumentReader.tsx`)。都经 `receiverUrl()`，每个一个主机

测试:`tests/widget-parse.test.ts`(解析 + sanitize + HT-c + hoist + receiver 仪表 + 终态幂等);`tests/widget-theme.test.ts`(暗壳主题对比度 + fillHeight 滚动契约)。

## 换代规则

- WidgetFrame 对同一个 iframe 只 finalize 一次终态代码；终态代码会变的宿主必须用 `widgetGeneration` 做 key 重挂。对话流式是 update → 一次 finalize，不受影响

## 安全硬规则

- `sandbox="allow-scripts"`，禁止 `allow-same-origin`;帧源始终是 null,一次性主机只决定进程归属
- CSP 在 **receiver 文档自身**(meta);壳另给接收页响应头 CSP(壳 CSP + 接收页自身脚本哈希),两层取交集，只剩 lumenwidget: 与自身脚本;父页无 `unsafe-inline`/`unsafe-eval`(仅 `'self' lumenwidget:`),`frame-src 'self' lumenvisual: lumenwidget:`
- 小部件不能替用户说话：回发须紧跟用户在岛内的真实操作，且带小实验标记；浏览器证据 `scripts/widget/ui-assert-widget-send.mts`(Chromium + WebKit)
- 流式不执行 script；finalize 才执行。内联由宿主 hoist 成 `lumenwidget:` src(scheme 只吐 invoke 登记过的字节)

[PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
