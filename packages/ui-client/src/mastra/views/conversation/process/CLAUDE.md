# process/
> L2 | 父级: ../CLAUDE.md

- `project.ts`：原生parts按用户轮次投影工具卡和思考轨迹，callId去重，不展示redacted reasoning数据，不保存第二消息状态；正文按位置分：同一消息里最后一次工具调用之前的是旁白，折进 Thought；之后的是回答（1.85 起整轮存成一条消息，按「消息含工具」判断会把回答藏进 Thought），最终答案落定移除成功过程卡，失败/未完成保留；当前activeTools补齐尚未进入消息的调用；工具中文沿旧VERB，白板卡片的动作含 draw/update/erase，`sediment_quote` 投影成报价卡（2026-12-03：offerId 与递回的字；待确认/已留下/不要了由渲染方按 offerId 读服务，这里不定），卡片失败认 Mastra 存下的 `output-error`/`errorText` 与运行中 activeTools 的错误结果，历史里的 board_supersede 照样成卡（旧对话不报错），board_view 与 board_look 是过程步骤，agent-*呈现委派专家与短角色，计时起点只认当前轮用户消息；`createConversationProjection` 复用稳定历史，仅重算当前轮。
- `Rows.tsx`：思考默认折叠/结束收口，工具运行首次展开且尊重用户选择；Thought/Process共用16px旋转ChevronIcon和共享CurtainFold（Thought无错峰、Process逐步错峰），轨迹默认最近六步，不将JSON作为产品正文；工具保留ThinkingOrb动画并消费统一20px尺寸，首token等待使用InlineLoader aperture 32px；等待/思考共用真实起点，恢复0.1秒和分秒格式，无起点或完成态不显示耗时；read_url按原weaving球态。
- `process.css`：复用原thought/proc视觉，只补当前对话间距和错误强调。

[PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
