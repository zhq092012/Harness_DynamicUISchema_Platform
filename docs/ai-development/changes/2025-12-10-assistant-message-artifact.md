# assistant-message 产物与失败回退

## 需求概述

新增 `assistant-chat` 业务模式与 `assistant-message` 产物类型；集中式 `resolveHarnessTurnArtifact` 统一优先级与回退；前端 `AssistantMessageRenderer` 展示 Markdown/文本。

## 文件变更清单

| 文件 | 变更 |
|------|------|
| `shared/agent/generationMode.ts` | `assistant-chat` 模式 |
| `src/agent/artifacts.ts` | `assistant-message`、fallback 类型 |
| `src/agent/resolveHarnessTurnArtifact.ts` | 集中解析器（新增） |
| `src/agent/extractAssistantMessage.ts` | final/final_answer 正文提取（新增） |
| `server/agentProxy.ts` | 使用解析器；UI 失败不再盲目合并历史 Schema |
| `server/composeAgentGoal.ts` | 普通对话 goal 约束 |
| `src/agent/httpAgentAdapter.ts` | 代理响应映射 |
| `src/agent/types.ts` | `HarnessAgentResponse` 扩展 |
| `src/components/AssistantMessageRenderer.vue` | 预览组件（新增） |
| `src/App.vue` | 三态渲染与会话字段 |
| `tests/resolveHarnessTurnArtifact.test.ts` | 解析器测试（新增） |

## 测试

```bash
npm test
npm run build
```

已执行：`npm test` 244 项通过（本轮）、`npm run build` 通过。