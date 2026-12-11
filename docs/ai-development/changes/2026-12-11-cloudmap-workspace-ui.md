# 云图工作区样式与报告页

## 需求概述

准备态地图固定 220 像素，查询条件挤在一起。分析页的「创建流程」在地图页也显示。风险评估只在侧栏里显示一段文字。

这次让地图占满所在栏的高度；查询条件按事件、轨迹、时间、区域、机型和威胁分重新排版；「创建流程」只在流程页出现；评估生成后增加报告页，用业务报告渲染器展示。

## 文件变更清单

| 文件路径 | 变更类型 | 修改内容 |
| --- | --- | --- |
| src/components/Map2D.vue | 修改 | 增加 fill，地图可占满父容器 |
| src/cloudmap/CloudMapMapView.vue | 修改 | 云图地图改为撑满高度 |
| src/cloudmap/CloudMapWorkspace.vue | 修改 | 去掉地图 240 像素固定高度 |
| src/cloudmap/CloudMapQueryPanel.vue | 修改 | 重排查询条件 |
| src/cloudmap/CloudMapAnomalyList.vue | 修改 | 事件黄色、轨迹红色标记 |
| src/cloudmap/CloudMapWorkflowPanel.vue | 修改 | 流程页才显示创建流程；增加报告页 |
| src/cloudmap/cloudMapAssessmentReport.ts | 新增 | 把评估产物投影成 ReportDocument |
| tests/cloudMapAssessmentReport.test.ts | 新增 | 结构化字段、纯文本、空产物 |
| package.json | 修改 | 测试脚本纳入新测试 |

## 函数变更清单

| 函数名称 | 所属文件 | 变更类型 | 作用 |
| --- | --- | --- | --- |
| buildCloudMapAssessmentReport | src/cloudmap/cloudMapAssessmentReport.ts | 新增 | 读取评估 payload 的摘要、分数、检查、风险项和原文，生成报告。structuredAssessmentAvailable 为 false 时不读取嵌套风险项。 |

参数是 CloudMapWorkflowArtifact。返回 `{ ok: true, document }` 或 `{ ok: false, message }`。由 CloudMapWorkflowPanel 的 reportResult 调用。不改 Run 状态。

## 类型变更清单

| 类型名称 | 文件路径 | 变更类型 | 业务含义 |
| --- | --- | --- | --- |
| CloudMapAssessmentReportResult | src/cloudmap/cloudMapAssessmentReport.ts | 新增 | 报告能否渲染，以及文档或失败原因 |

## 变量变更清单

| 变量名称 | 类型 | 文件路径 | 作用 | 更新时机 |
| --- | --- | --- | --- | --- |
| view | ref | CloudMapWorkflowPanel.vue | 流程、地图、报告 | 用户切换页签；没有评估时离开报告页 |
| assessmentArtifact | computed | CloudMapWorkflowPanel.vue | 当前有效评估产物 | Run 的 artifacts 变化 |
| reportResult | computed | CloudMapWorkflowPanel.vue | 报告文档或失败原因 | assessmentArtifact 变化 |

## 业务流程

用户在准备态查询并选择异常，进入分析工作区。

流程页可以创建 Run。地图页不显示创建流程。

风险评估产物写入后，页签出现「报告」。报告内容来自该产物已有字段，并用 ReportRenderer 渲染。

## 函数调用链

页签「报告」
↓
assessmentArtifact
↓
buildCloudMapAssessmentReport
↓
ReportRenderer

## 数据流

来源是 Workflow Artifact 的 payload。使用 summary、confidence、details、createdAt、flags、assessment。assessment.structuredAssessmentAvailable 为 false 时忽略其中的风险项和分数。不从 details 正文拆出新的风险项。

## 原有逻辑变化

地图高度从 220 像素改为占满栏目。创建流程从分析页顶栏常驻改为只在流程页显示。评估侧栏卡片仍保留原文，报告页是额外视图。

## 测试记录

| 检查项目 | 执行结果 | 说明 |
| --- | --- | --- |
| TypeScript | 通过 | vue-tsc -b |
| 报告投影测试 | 通过 | 3 项，另跑了准备态 5 项 |
| 浏览器 | 已查看准备态、报告页 | 1600×1000 下地图画布高 583。完成的 Run 出现报告页。未在这次浏览器里点到分析页的地图页签 |

## 已知问题

已保存的旧 Run 仍是当时 MCP 返回的评估内容。新的 UAF311 文案要等 MCP 进程加载新夹具并重新执行评估后才会出现在报告里。
