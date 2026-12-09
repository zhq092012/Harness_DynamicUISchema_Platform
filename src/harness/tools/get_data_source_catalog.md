# DataSource 契约工具（MCP / Demo HTTP）

## 工具基本信息

| 字段                         | 值                         |
| ---------------------------- | -------------------------- |
| 工具名称（模型调用的函数名） | `get_data_source_catalog`  |
| 显示名称                     | DataSource 绑定契约        |
| 分组                         | 平台契约                   |
| 状态                         | 启用                       |

## 用途描述

获取 **bindings.source / path** 权威契约：`sources`、`forbiddenSourceAliases`、`recommendedBindings`、`clientDerivedSources`。**不含**业务实时数值。

调用时机：**用户 goal 已含完整「DataSource 契约」段落时不必调用**；goal 不足且当前 Agent 已注册本工具时再调用（替代已弃用的 `get_ui_data_sources`）。

## 参数

本工具无入参（`GET` 请求）。

| 参数名 | 类型 | 默认值 | 说明 | 必填 |
| ------ | ---- | ------ | ---- | ---- |
| （无） | —    | —      | —    | 否   |

## HTTP 请求配置（Harness 平台配置二选一）

### A. 经 demo 代理（推荐联调）

| 字段         | 值                                                        |
| ------------ | --------------------------------------------------------- |
| 请求地址     | `http://192.168.52.43:3001/api/data/catalog`              |
| 请求方法     | `GET`                                                     |
| 超时         | `15` 秒                                                   |
| 最大输出     | `8000` 字符                                               |
| 响应取值路径 | `catalog`（若需整包含 `catalogOrigin` 则留空）             |

- `DATA_PROVIDER=mcp` 且 MCP 可用时：响应 `catalogOrigin: "mcp"`，body 来自 harness-mcp-server Tool。
- `DATA_PROVIDER=mock` 时：响应 `catalogOrigin: "demo-static"`，与下述 B 契约对齐。

### B. Demo 内置静态契约（不依赖 MCP）

| 字段         | 值                                                                      |
| ------------ | ----------------------------------------------------------------------- |
| 请求地址     | `http://192.168.52.43:3001/api/harness/data-source-catalog`           |
| 请求方法     | `GET`                                                                   |
| 超时         | `10` 秒                                                                 |
| 最大输出     | `8000` 字符                                                             |
| 响应取值路径 | 留空（整段 JSON）                                                       |

实现见 `shared/agent/buildStaticDataSourceCatalog.ts`。

## 返回要点

- **sources**：已注册 DataSource id 与字段 path
- **forbiddenSourceAliases**：如 `satelliteList`、`satelliteTypeDistribution`
- **clientDerivedSources**：`satelliteView`、`simulationMapView`、`uiState` 等
- **recommendedBindings**：组件类型 → 推荐 source/path 摘要

## 使用场景

Agent 在写任意 `bindings` 之前调用；与用户 goal 中的 DataSource 段落不一致时，以本工具返回为准。

## 信息边界

不包含台账、地图、图谱等运行时数据；数值须经 `get_registry_snapshot` / 页面刷新注入。