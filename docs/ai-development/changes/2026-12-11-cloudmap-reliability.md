# 云图 Workflow 一致性收尾

## 需求概述

不新增业务阶段。修复跨 Run 保存互相覆盖、重复选择清掉下游，以及过期工具结果写回已取消 Step 的问题。

## 文件变更清单

| 文件路径 | 变更类型 | 修改内容 |
| --- | --- | --- |
| `server/cloudmap/workflowService.ts` | 修改 | 串行提交、重复选择原样返回、只写回仍在 RUNNING 的尝试 |
| `src/cloudmap/CloudMapWorkflowPanel.vue` | 修改 | 旧 Run 的请求结果不再覆盖当前界面 |
| `tests/cloudMapWorkflow.test.ts` | 修改 | 双 Run、重复选择、过期结果和损坏文件 |

## 测试记录

| 检查项目 | 执行结果 | 说明 |
| --- | --- | --- |
| npm test | 通过 | 280 项，0 失败 |
| npm run build | 通过 | 含 vue-tsc |
| 浏览器 | 已操作 | 两个已保存 Run 切换后标题中的 runId 不同 |
| 真实 MCP | 未在本轮调用 | 工具行为沿用已有注入测试 |
