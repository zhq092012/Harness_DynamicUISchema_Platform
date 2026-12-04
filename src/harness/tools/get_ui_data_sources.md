# UI DataSource 清单工具（兼容）

## 工具基本信息

| 字段                         | 值                    |
| ---------------------------- | --------------------- |
| 工具名称（模型调用的函数名） | `get_ui_data_sources` |
| 显示名称                     | UI DataSource 清单    |
| 分组                         | 平台契约              |
| 状态                         | 兼容 / 不推荐新用     |

## 用途描述

返回 demo 服务端 **DataSource Manifest**（字段 path 与说明），对应 `server/dataSourceManifest.ts` 与 `GET /api/harness/data-sources`。

> **生成 UI Schema 时请勿再依赖本工具。** 优先使用用户 goal 中的 DataSource 契约段落；若挂载 **harness-mcp-server**，须调用 MCP **`get_data_source_catalog`**（权威 JSON，含 `forbiddenSourceAliases`、`recommendedBindings`、`clientDerivedSources`）。业务数值一律由 `/api/data/registry`（MCP `get_registry_snapshot`）注入，本工具不含实时数据。

## 参数

本工具无入参（`GET` 请求）。

| 参数名 | 类型 | 默认值 | 说明 | 必填 |
| ------ | ---- | ------ | ---- | ---- |
| （无） | —    | —      | —    | 否   |

## HTTP 请求配置

| 字段         | 值                                                     |
| ------------ | ------------------------------------------------------ |
| 请求地址     | `http://192.168.52.43:3001/api/harness/data-sources` |
| 请求方法     | `GET`                                                  |
| 超时         | `10` 秒                                                |
| 最大输出     | `5000` 字符                                            |
| 响应取值路径 | 留空（整段 JSON 响应）                                 |
| 请求 JSON    | 不适用                                                 |

### 请求参数规则（界面提示）

- GET/DELETE 时参数放到查询串。
- POST/PUT/PATCH 时参数作为 JSON body。
- 地址里的 `{biz_id}` 会被替换并编码，且不再出现在 body 里。

## 返回要点（代码契约摘要）

已注册 `source.id` 包括（节选）：

- `satelliteOverview`、`satelliteTypeStats`、`satelliteTrend`、`satelliteInventory`
- `satelliteView`（`filteredSatellites`）
- `satelliteMapData`（`featureCollection` / `trackCollection` / `regionCollection`）
- `satelliteTopologyGraph`（推荐 `graph` 或 `nodes`/`edges`）
- `simulationState`、`simulationMapView`（动态仿真）
- `uiState`、`mapLayerState`

**禁止别名**（勿作 `bindings.source`）：`satelliteList`、`satelliteTypeDistribution` 等（详见 MCP catalog / `shared/agent/dataSourceGoalHints.ts`）。

**勿绑 MCP 拉取**：`uiState`、`satelliteView`、`simulationMapView` 为客户端派生或交互状态。

## 使用场景

旧版 Agent 兼容、本地核对接口；新任务请改 MCP catalog 或 goal 契约。

## 信息边界

Manifest 只描述字段类型与 path，不等于已加载业务数值。