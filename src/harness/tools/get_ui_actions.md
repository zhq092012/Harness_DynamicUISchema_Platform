# UI Action 清单工具

## 工具基本信息

| 字段                         | 值                 |
| ---------------------------- | ------------------ |
| 工具名称（模型调用的函数名） | `get_ui_actions`   |
| 显示名称                     | UI Action 清单     |
| 分组                         | 平台契约           |
| 状态                         | 启用               |

## 用途描述

获取平台已注册的事件 Action 名称、说明与参数 schema，与 `src/runtime/ActionRegistry.ts` 一致。配置 Schema `events` 时必须调用，禁止自造 Action 名。

## 参数

本工具无入参（`GET` 请求）。

| 参数名 | 类型 | 默认值 | 说明 | 必填 |
| ------ | ---- | ------ | ---- | ---- |
| （无） | —    | —      | —    | 否   |

## HTTP 请求配置

| 字段         | 值                                                |
| ------------ | ------------------------------------------------- |
| 请求地址     | `http://192.168.52.43:3001/api/harness/actions` |
| 请求方法     | `GET`                                             |
| 超时         | `10` 秒                                           |
| 最大输出     | `4000` 字符                                       |
| 响应取值路径 | 留空（整段 JSON 响应）                            |
| 请求 JSON    | 不适用                                            |

### 请求参数规则（界面提示）

- GET/DELETE 时参数放到查询串。
- POST/PUT/PATCH 时参数作为 JSON body。
- 地址里的 `{biz_id}` 会被替换并编码，且不再出现在 body 里。

## 返回要点（代码契约摘要）

响应形如 `{ version, actions: [{ name, description, params }] }`。已注册 Action 包括：

| Action | 用途 |
| ------ | ---- |
| `setSatelliteTypeFilter` | 设置 `uiState.selectedType` |
| `selectSatellite` | 设置 `uiState.selectedSatelliteId`（参数 `id`） |
| `clearSatelliteFilter` | 清除类型与卫星选中 |
| `clearSatelliteSelection` | 仅清除卫星选中 |
| `selectRegion` | 设置 `uiState.selectedRegionId` |
| `clearRegionSelection` | 清除区域选中 |
| `selectGraphNode` | 设置 `uiState.selectedGraphNodeId` |
| `clearGraphNodeSelection` | 清除图谱节点选中 |
| `playSimulation` / `pauseSimulation` / `setSimulationTime` / `setPlaybackSpeed` / `resetSimulation` | 仿真时间轴控制 |

事件 `args` 可使用 `$event.*` 引用组件事件载荷（见各 `get_*_definition`）。

## 使用场景

编写 `events` 映射、报告嵌入组件联动、图谱/地图/表格点击高亮。

## 信息边界

只返回 Action 契约，不执行副作用。