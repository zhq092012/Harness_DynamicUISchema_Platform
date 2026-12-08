# 双 Agent MCP 模式（code / harness）

## 概述

新增服务端环境变量 `AGENT_MCP_MODE`（`code` | `harness`，默认 `code`），与现有 `DATA_PROVIDER`（Runtime）解耦。

## 关键文件

| 文件 | 作用 |
|------|------|
| `server/agentMcpMode.ts` | 解析 `AGENT_MCP_MODE` |
| `server/agentMcpGoalContext.ts` | code 模式预取 DataSource Catalog 并写入 goal 数据块 |
| `server/agentProxy.ts` | chat 前合并 goal、诊断字段与日志 |
| `server/composeAgentGoal.ts` | 接收 `agentMcpMode` 调整静态 DataSource 契约文案 |
| `shared/agent/dataSourceGoalHints.ts` | harness/code catalog 说明分支 |

## 行为

- **code**：`buildAgentMcpGoalContext` 在 mock 下嵌入静态 catalog；在 `DATA_PROVIDER=mcp` 下调用 `McpDataProvider.loadDataSourceCatalog()`（仅 catalog，非 registry 全量）。
- **harness**：跳过上述预取；Harness Chat 仍为 `{ goal }`，不附带 MCP 凭据。

## 测试

`tests/agentMcpMode.test.ts`、`tests/agentMcpGoalContext.test.ts`（含四种组合矩阵，mock 分支验证 Registry）。