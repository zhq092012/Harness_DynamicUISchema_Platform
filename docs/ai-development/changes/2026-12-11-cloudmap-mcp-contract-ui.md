# 按云图 MCP 对接说明调整展示

## 需求概述

`cloudmapMock.json` 已经符合契约 0.1.0 的 11 条异常、UAF311 四条意图、蓝方参谋中间结果和三条评估链。这次没有改夹具。界面改为按对接说明展示这些字段。

## 文件变更清单

| 文件路径 | 变更类型 | 修改内容 |
| --- | --- | --- |
| src/cloudmap/cloudMapCandidateView.ts | 新增 | 读取候选卡，按 candidateId 排序 |
| src/cloudmap/CloudMapWorkflowPanel.vue | 修改 | 展示参谋中间结果、剪枝、推荐和空结果 |
| src/cloudmap/CloudMapAnomalyList.vue | 修改 | 显示威胁分、机型、单点或轨迹线 |
| src/cloudmap/CloudMapQueryPanel.vue | 修改 | 说明关键字和机型过滤的实际效果 |
| src/cloudmap/cloudMapAdapter.ts | 修改 | 一次最多确认 100 条异常 |
| tests/cloudMapAssessmentReport.test.ts | 修改 | 排序、剪枝和推荐 |
| tests/cloudMapPreparation.test.ts | 修改 | 超过 100 条不能确认 |

## 原有逻辑变化

候选顺序改为 `candidateId` 字典序。`pruned: true` 仍显示，全文默认收起。`isRecommended` 显示为推荐或未推荐，不当作当前选择。蓝方、红方的 `priorStep` 标成中间结果，不能点选。没有候选时提示这是正常空结果。选择链不匹配或没有评估时，保留 MCP 原文并补一句原因。

## 测试记录

| 检查项目 | 执行结果 | 说明 |
| --- | --- | --- |
| TypeScript | 通过 | vue-tsc -b |
| 候选与确认测试 | 通过 | 9 项 |
| 浏览器 | 未执行 | 这次没有打开页面 |

## 已知问题

正在运行的 MCP 进程如果还是旧会话，页面仍会拿到旧夹具。需要重新连接 `5182` 上的服务。
