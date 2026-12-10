# 报告模式 enriched 正文 fallback 与 Harness 提示词

## 需求概述

修复报告生成失败时：Harness POST `/chat` 体缺少 `final_answer` 但会话详情有完整拒答文时，代理 422 且错误文案误称 UI Schema；并强化 Agent 必须输出 ReportDocument 而非纯文字拒答。

## 文件变更

| 文件 | 变更 |
| --- | --- |
| `src/agent/resolveHarnessTurnArtifact.ts` | `enrichedBodyForExtract` 用于 structured 重试与 `extractHarnessAssistantFinalText` |
| `server/agentProxy.ts` | 重命名并传入 `enrichedBodyForExtract` |
| `src/agent/schemaText.ts` | `isolateSchemaJson` 支持 `ReportDocument` 失败文案 |
| `src/agent/resolveHarnessArtifactText.ts` | 报告模式传入 `ReportDocument` |
| `src/agent/tryExtractReportFromMessage.ts` | 同上 |
| `server/composeAgentGoal.ts` | 报告 goal：禁纯拒答、禁无关 MCP 工具 |
| `src/App.vue` | 报告模式 HTTP 失败专用提示 |
| `src/harness/agents/prompts/UI Schema Generator(v1.1).md` | 报告输出纪律与卫星报告工具约束 |
| `src/harness/skills/prompts/business-report-design.md` | 数据不足仍输出 JSON |
| `src/harness/skills/prompts/satellite-situation-design.md` | 卫星报告 DataSource 与工具边界 |
| `tests/resolveHarnessTurnArtifact.test.ts` | enriched fallback 用例 |
| `tests/harnessChatExtract.test.ts` | ReportDocument 错误文案 |

## 测试

- `npm test`：246 pass