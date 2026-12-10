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

- `npm test`：246 pass（本次提示词收紧后，`composeAgentGoal` / `harnessChatExtract` 相关 44 项通过）

## 后续：final 字段与正文丢失（2025-12-10）

根因：结构化提取只读 `final_answer`；`error: {}` 或非 `done` 状态会在读取 `final` 前失败并返回 422。会话详情合并体还会在 `final` 已存在时盖住本轮正文。现由 `resolveHarnessFinalAnswer` 统一读取 `final` → `final_answer` → 当前轮 assistant。`final` 有正文时不再用历史报告冒充本轮结果。代理对 assistant-message fallback 仍返回 HTTP 200，`generationSucceeded=false`。

## 后续：报告拒答硬规则（2025-12-10）

模型把「禁止编造数值」理解成不能输出报告。已在 goal 与提示词中写明：无模板、无内联数字时仍须输出四章节 ReportDocument；拒答文字不算完成，并附最小骨架。

| 文件 | 内容 |
| --- | --- |
| `server/composeAgentGoal.ts` | 硬规则 + 最小 JSON 骨架（随每次报告 goal 下发） |
| `src/harness/agents/prompts/UI Schema Generator(v1.1).md` | 第十节骨架；硬规则高于禁止编造 |
| `src/harness/skills/prompts/business-report-design.md` | 同步硬规则 |
| `src/harness/skills/prompts/satellite-situation-design.md` | 四章必须输出 JSON |