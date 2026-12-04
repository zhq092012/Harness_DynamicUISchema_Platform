# 数据表格组件定义工具

## 工具基本信息

| 字段                         | 值                            |
| ---------------------------- | ----------------------------- |
| 工具名称（模型调用的函数名） | `get_data_table_definition`   |
| 显示名称                     | 数据表格组件定义              |
| 分组                         | UI组件                        |
| 状态                         | 启用                          |

## 用途描述

获取平台已注册的 `data-table`（DataTable）组件 Manifest：列配置、行键、高亮与行点击/清除筛选事件。**报告与页面中表格的 Schema `type` 必须为 `data-table`，禁止使用未注册的 `table`。** 契约见 `shared/manifests/componentCatalog.ts` 的 `data-table` 条目。

## 参数

本工具无入参（`GET` 请求）。

| 参数名 | 类型 | 默认值 | 说明 | 必填 |
| ------ | ---- | ------ | ---- | ---- |
| （无） | —    | —      | —    | 否   |

## HTTP 请求配置

| 字段         | 值                                                              |
| ------------ | --------------------------------------------------------------- |
| 请求地址     | `http://192.168.52.43:3001/api/harness/components/data-table` |
| 请求方法     | `GET`                                                           |
| 超时         | `10` 秒                                                         |
| 最大输出     | `4000` 字符                                                     |
| 响应取值路径 | 留空（整段 JSON 响应）                                          |
| 请求 JSON    | 不适用                                                          |

### 请求参数规则（界面提示）

- GET/DELETE 时参数放到查询串。
- POST/PUT/PATCH 时参数作为 JSON body。
- 地址里的 `{biz_id}` 会被替换并编码，且不再出现在 body 里。

## 返回要点（代码契约摘要）

- **Schema `type`**：`data-table`
- **必选 Props**：`title`、`columns`（`{ field, label }[]`）；`data` 经 `bindings`
- **高亮**：`bindings.selectedRowId`（字段名是 **selectedRowId**，不是 `selectedRow`）；`rowKey` 默认 `id`
- **推荐数据源**：`satelliteView.filteredSatellites`（受 `uiState.selectedType` 筛选）
- **事件**：`row-click`（载荷含行字段，Action 可用 `$event.id`）；`clear-filter` → `clearSatelliteFilter`

## 使用场景

卫星台账列表、柱图/饼图筛选后的联动表格、报告嵌入表格。

## 信息边界

行数据来自 Registry / 客户端派生视图，本工具不返回列表内容。