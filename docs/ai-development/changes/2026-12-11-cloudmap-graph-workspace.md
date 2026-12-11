# 云图 Graph 分析工作台

## 需求概述

准备查询和分析分开。分析台用当前 Run 的 Step、Artifact、Selection 画阶段图。用户选择候选成功后，调用现有服务执行下一阶段。地图改为可切换视图。全屏作用在整个工作台。

## 文件变更清单

| 文件路径 | 变更类型 | 修改内容 |
| --- | --- | --- |
| `src/cloudmap/cloudMapWorkflowGraph.ts` | 新增 | Run 到节点和边的投影，以及是否自动推进 |
| `src/cloudmap/CloudMapWorkflowPanel.vue` | 修改 | 上下文栏、阶段图、Inspector、地图切换、全屏 |
| `src/cloudmap/CloudMapWorkspace.vue` | 修改 | 准备模式与分析模式切换 |
| `src/cloudmap/cloudMapWorkflowClient.ts` | 修改 | Artifact payload 保留原始字段 |
| `tests/cloudMapWorkflowGraph.test.ts` | 新增 | 图状态和重复选择不推进 |

## 测试记录

| 检查项目 | 执行结果 | 说明 |
| --- | --- | --- |
| npm test | 通过 | 282 项，0 失败 |
| npm run build | 通过 | 含 vue-tsc |
| 浏览器 | 已操作到蓝方等待选择 | 选择意图后自动执行蓝方；切换地图后阶段仍是 BLUE_PLAN |
| 全屏 | 未通过 | 自动化浏览器拒绝 Fullscreen API |
| 真实 MCP | 本轮浏览器执行走到了蓝方候选 | 候选文案标明模拟数据 |
