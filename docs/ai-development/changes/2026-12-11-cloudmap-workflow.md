# 云图 Workflow 业务对象

## 需求概述

Task A 只保存确认快照。master 上没有 WorkflowRun。本次在服务端建立 Run、Step、Artifact、Selection，并由页面调用 API 推进意图、蓝方和红方。不实现风险评估。

## 文件变更清单

| 文件路径 | 变更类型 | 修改内容 |
| --- | --- | --- |
| `server/cloudmap/workflowModel.ts` | 新增 | 业务对象和阶段工具名 |
| `server/cloudmap/workflowRepository.ts` | 新增 | 内存库和开发 JSON 文件库 |
| `server/cloudmap/workflowService.ts` | 新增 | 创建、执行、选择、失效和重试 |
| `server/cloudmapWorkflowRoutes.ts` | 新增 | `/api/cloudmap/workflow/*` |
| `server/index.ts` | 修改 | 注册 Workflow 路由 |
| `src/cloudmap/cloudMapWorkflowClient.ts` | 新增 | 浏览器只访问本地 API |
| `src/cloudmap/CloudMapWorkflowPanel.vue` | 新增 | 阶段展示、执行、选择和恢复 |
| `src/cloudmap/CloudMapWorkspace.vue` | 修改 | 挂接流程面板 |
| `tests/cloudMapWorkflow.test.ts` | 新增 | 状态、隔离、失败、恢复和 HTTP |
| `.gitignore` | 修改 | 忽略开发库文件 |

## 持久化

开发阶段把整库写到 `data/cloudmap-workflow.json`。这不是生产数据库，也不是浏览器 localStorage。测试使用内存库。刷新页面后通过 `GET /api/cloudmap/workflow/runs/:runId` 读回同一文件。

## 状态

Step：`PENDING` 在本实现中未单独停留，执行开始即 `RUNNING`，然后 `SUCCEEDED`、`FAILED` 或因上游变化变为 `CANCELLED`。取消前的状态留在 `priorStatus`。

Run：`ACTIVE`、`WAITING_SELECTION`、`FAILED`、`COMPLETED`。红方选择后为 `COMPLETED`。

## 测试记录

| 检查项目 | 执行结果 | 说明 |
| --- | --- | --- |
| npm test | 通过 | 275 项，0 失败 |
| npm run build | 通过 | vue-tsc 与 vite build |
| 浏览器 | 已操作 | 查询、确认、创建 Run、三段执行和选择、刷新后恢复 |
| 真实 MCP | 已调用 | intent、blue、red 均 success，mock 为 true |
