# 云图风险评估与分析工作区

## 需求概述

在现有 Workflow 上增加风险评估。红方选择之后才可执行。结果保存为 `RISK_ASSESSMENT` Artifact。分析区在中间列内部滚动。

## 文件变更清单

| 文件路径 | 变更类型 | 修改内容 |
| --- | --- | --- |
| `server/cloudmap/workflowModel.ts` | 修改 | 增加 `RISK_ASSESSMENT` 阶段和产物 |
| `server/cloudmap/workflowService.ts` | 修改 | 三个已选候选作为评估入参；成功后 Run 完成；上游变化使旧评估失效 |
| `server/cloudmapWorkflowRoutes.ts` | 修改 | 允许调用 `get_cloudmap_risk_assessment` |
| `src/cloudmap/CloudMapWorkflowPanel.vue` | 修改 | 五段导航、候选卡片、评估结果和内部滚动 |
| `src/cloudmap/CloudMapWorkspace.vue` | 修改 | 地图与分析区上下分栏，分析区不撑高页面 |
| `src/cloudmap/CloudMapMapView.vue` | 修改 | 地图高度改为 220，给分析区留出空间 |
| `src/cloudmap/cloudMapWorkflowClient.ts` | 修改 | Artifact payload 保留评估字段 |
| `tests/cloudMapWorkflow.test.ts` | 修改 | 评估前置、成功、失败、空结果、失效和滚动容器 |

## 测试记录

| 检查项目 | 执行结果 | 说明 |
| --- | --- | --- |
| npm test | 通过 | 278 项，0 失败 |
| npm run build | 通过 | 含 vue-tsc |
| 浏览器 | 已操作 | 跑通到 COMPLETED，评估摘要来自工具 |
| 真实 MCP | 已调用 | `get_cloudmap_risk_assessment` success，`mock` 为 true |
