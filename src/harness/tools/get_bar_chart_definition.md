# 柱状图组件定义工具

## 工具基本信息

| 字段                         | 值                         |
| ---------------------------- | -------------------------- |
| 工具名称（模型调用的函数名） | `get_bar_chart_definition` |
| 显示名称                     | 柱状图组件定义             |
| 分组                         | UI组件                     |
| 状态                         | 启用                       |

## 用途描述

获取平台已注册的 `bar-chart`（BarChart）组件 Manifest，包括 Props、`bindings` 规则、事件名与载荷、以及官方示例。用户需要分类统计柱状图、类型分布筛选联动时调用。返回内容与仓库 `shared/manifests/componentCatalog.ts` 中 `bar-chart` 条目及 `GET /api/harness/components/bar-chart` 一致。

## 参数

本工具无入参（`GET` 请求）。

| 参数名 | 类型 | 默认值 | 说明 | 必填 |
| ------ | ---- | ------ | ---- | ---- |
| （无） | —    | —      | —    | 否   |

## HTTP 请求配置

| 字段         | 值                                                           |
| ------------ | ------------------------------------------------------------ |
| 请求地址     | `http://192.168.52.43:3001/api/harness/components/bar-chart` |
| 请求方法     | `GET`                                                        |
| 超时         | `10` 秒                                                      |
| 最大输出     | `4000` 字符                                                  |
| 响应取值路径 | 留空（整段 JSON 响应）                                       |
| 请求 JSON    | 不适用                                                       |

### 请求参数规则（界面提示）

- GET/DELETE 时参数放到查询串。
- POST/PUT/PATCH 时参数作为 JSON body。
- 地址里的 `{biz_id}` 会被替换并编码，且不再出现在 body 里。

## 返回要点（代码契约摘要）

- **Schema `type`**：`bar-chart`
- **必选 Props**：`title`、`categoryField`、`valueField`；`data` 经 `bindings` 绑定（勿内联大数组）
- **常用绑定**：`data` → `satelliteTypeStats.rows`；`selectedCategory` → `uiState.selectedType`
- **Props**：`orientation` 仅 `vertical` \| `horizontal`（默认 `vertical`），写在 `props` 中，不可 `bindings`
- **事件**：`category-click` → 载荷 `{ category, value }`；典型 Action `setSatelliteTypeFilter`，参数 `$event.category`

## 使用场景

展示卫星类型分布、按柱点击筛选表格、横向/纵向柱状图切换前必须先调用本工具核对 `orientation` 枚举。

## 信息边界

本工具只返回组件定义，不含业务数值；台账与统计行由 `/api/data/registry`（MCP `get_registry_snapshot`）注入 DataSource。