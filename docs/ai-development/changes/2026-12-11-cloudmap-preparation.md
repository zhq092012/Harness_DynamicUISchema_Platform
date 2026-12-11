# 云图场景入口与异常准备态

## 需求概述

在现有 Harness 工作区增加独立的 `cloudmap` 模式。用户填写契约 0.1.0 的查询条件，经本地代理调用 `query_cloudmap_anomalies`，在地图和列表中多选异常，确认后冻结选择。不执行意图、蓝方、红方和风险评估。

## 文件变更清单

| 文件路径 | 变更类型 | 修改内容 |
| --- | --- | --- |
| `shared/agent/generationMode.ts` | 修改 | 增加 `cloudmap`，且不从自然语言推断 |
| `shared/agent/uiSchemaGoalMode.ts` | 修改 | 云图模式不使用页面 Schema 基线 |
| `server/composeAgentGoal.ts` | 修改 | 云图 goal 不走态势大屏或报告 |
| `server/agentProxy.ts` | 修改 | 非法模式提示包含 `cloudmap` |
| `server/cloudmapProxy.ts` | 新增 | `/api/cloudmap/scenario` 与 `/api/cloudmap/anomalies` |
| `server/index.ts` | 修改 | 注册云图路由 |
| `vite.config.ts` | 修改 | 代理 `/api/cloudmap` |
| `src/cloudmap/cloudMapTypes.ts` | 新增 | 准备态类型 |
| `src/cloudmap/cloudMapQuerySchema.ts` | 新增 | 工具入参 Zod |
| `src/cloudmap/cloudMapAdapter.ts` | 新增 | 查询、解析、选图、确认 |
| `src/cloudmap/useCloudMapPreparation.ts` | 新增 | 准备态状态 |
| `src/cloudmap/CloudMapWorkspace.vue` | 新增 | 工作区 |
| `src/cloudmap/CloudMapQueryPanel.vue` | 新增 | 查询条件 |
| `src/cloudmap/CloudMapAnomalyList.vue` | 新增 | 异常列表 |
| `src/cloudmap/CloudMapMapView.vue` | 新增 | 地图 |
| `src/components/Map2D.vue` | 修改 | 多选高亮和业务要素点击 |
| `src/services/mapBusinessPointLayers.ts` | 修改 | 高亮支持一组 id |
| `src/services/mapBusinessTrackLayers.ts` | 修改 | 轨迹高亮支持一组 id |
| `src/App.vue` | 修改 | 云图模式切换到工作区 |
| `tests/cloudMapPreparation.test.ts` | 新增 | 准备态测试 |
| `tests/generationMode.test.ts` | 修改 | 云图模式回归 |
| `package.json` | 修改 | 测试入口 |

## 函数变更清单

| 函数名称 | 所属文件 | 变更类型 | 作用 |
| --- | --- | --- | --- |
| `parseGenerationMode` | `shared/agent/generationMode.ts` | 修改 | 接受 `cloudmap` |
| `buildCloudMapAnomalyQuery` | `src/cloudmap/cloudMapAdapter.ts` | 新增 | 表单转工具入参 |
| `parseCloudMapScenario` | 同上 | 新增 | 读取场景 envelope |
| `parseCloudMapQueryResult` | 同上 | 新增 | 读取成功、空结果和错误 |
| `anomaliesToMapCollections` | 同上 | 新增 | 只输出有坐标的点和线 |
| `syncSelectionFromMapClick` | 同上 | 新增 | 地图点击切换选择 |
| `syncSelectionFromList` | 同上 | 新增 | 列表点击切换选择 |
| `confirmCloudMapAnalysis` | 同上 | 新增 | 冻结选择或拒绝 |
| `useCloudMapPreparation` | `src/cloudmap/useCloudMapPreparation.ts` | 新增 | 保存场景、查询、选择和 handoff |
| `registerCloudMapRoutes` | `server/cloudmapProxy.ts` | 新增 | 服务端调用 MCP，失败不回退夹具 |

`confirmCloudMapAnalysis` 参数为当前场景、查询状态、异常列表和已选 ID。成功返回 `CloudMapAnalysisHandoff`。调用者是 `startAnalysis`。它不调用下一阶段工具。

## 类型变更清单

| 类型名称 | 文件路径 | 变更类型 | 业务含义 |
| --- | --- | --- | --- |
| `GenerationMode` | `shared/agent/generationMode.ts` | 修改 | 增加云图场景 |
| `CloudMapAnomalyView` | `src/cloudmap/cloudMapTypes.ts` | 新增 | 一条事件或轨迹异常 |
| `CloudMapAnomalyQuery` | 同上 | 新增 | `query_cloudmap_anomalies` 入参 |
| `CloudMapAnalysisHandoff` | 同上 | 新增 | 确认后冻结的准备快照 |
| `BusinessFeatureSelection` | `src/services/mapBusinessPointLayers.ts` | 新增 | 单个或一组地图高亮 id |

## 变量变更清单

| 变量名称 | 类型 | 文件路径 | 作用 | 更新时机 |
| --- | --- | --- | --- | --- |
| `generationMode` | `Ref<GenerationMode>` | `src/App.vue` | 现有模式下拉 | 用户切换，含云图 |
| `queryForm` | `reactive` | `useCloudMapPreparation.ts` | 查询条件 | 用户编辑；场景默认时间只在时间为空时填入 |
| `anomalies` | `Ref` | 同上 | 当前页异常 | 查询成功、空结果或失败 |
| `selectedAnomalyIds` | `Ref<string[]>` | 同上 | 当前勾选 | 地图或列表点击；新查询时清空 |
| `handoff` | `Ref` | 同上 | 已冻结快照 | 开始分析成功；解除确认时清空 |
| `confirmPending` | `Ref<boolean>` | 同上 | 防重复确认 | 确认函数执行期间 |

这些状态不属于 UI Schema，也不写入卫星 Registry。

## 业务流程

用户把生成模式改为云图分析。中间预览换成云图工作区，原会话和 Schema 历史保留。

工作区读取 `get_cloudmap_scenario`，把默认时间窗填入表单。用户点击查询后，浏览器 POST `/api/cloudmap/anomalies`。服务端校验入参并调用 MCP `query_cloudmap_anomalies`。成功结果进入列表；有坐标的事件画点，至少两个点的轨迹画线。

用户在列表或地图上切换 `anomalyId`。未选择时不能开始分析。确认后生成 handoff，其中 `nextTool` 为 `get_cloudmap_intent_candidates`，本阶段不发送。

## 数据流

工具响应 envelope 的 `data.items[]` 按契约读成 `CloudMapAnomalyView`。`location` 为 Point 时坐标是 `[经度, 纬度]`。`trackPoints` 使用具名 `latitude` / `longitude`。地名不会被当成坐标。`meta.mock` 原样写入 handoff。

## 原有逻辑变化

原来的四种生成模式仍由下拉显式选择。云图不会因为句子里出现“云图”或“轨迹”被自动选中。卫星地图仍使用单个 `selectedFeatureId`；只有传入 `selectedFeatureIds` 时才按一组 id 高亮。

## 测试记录

| 检查项目 | 执行结果 | 说明 |
| --- | --- | --- |
| TypeScript | 通过 | `vue-tsc -b` 包含在 `npm run build` |
| ESLint | 未执行 | 项目没有 ESLint 脚本 |
| Vitest | 未执行 | 测试运行器是 `node:test` |
| npm test | 通过 | 262 pass，0 fail |
| Vite Build | 通过 | `npm run build` |
| 人工验证 | 未验证 | 未在浏览器点选云图工作区；运行中的 API 进程需要重启后才有新路由 |

## 已知问题

- 准备态表单只提交 bbox。circle 和 polygon 在工具 schema 中，界面没有这两种输入。
- 离开云图模式会卸载工作区，当前查询和选择不保留。会话、Schema 历史和报告不受影响。
- 本阶段没有创建 WorkflowRun，只留下 handoff。
- 契约草案第 9 节不冻结工具名。当前名字来自 `harness-mcp-server` 的注册：`get_cloudmap_scenario`、`query_cloudmap_anomalies`。意图、蓝方、红方、风险评估工具已在 MCP Server 注册，准备态不调用。
