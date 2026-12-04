# 饼图组件定义工具

## 工具基本信息

| 字段                         | 值                           |
| ---------------------------- | ---------------------------- |
| 工具名称（模型调用的函数名） | `get_pie_chart_definition`   |
| 显示名称                     | 饼图组件定义                 |
| 分组                         | UI组件                       |
| 状态                         | 启用                         |

## 用途描述

获取平台已注册的 `pie-chart`（PieChart）组件 Manifest：分类占比、环形图、图例与扇区点击事件。契约见 `shared/manifests/componentCatalog.ts` 的 `pie-chart` 条目。

## 参数

本工具无入参（`GET` 请求）。

| 参数名 | 类型 | 默认值 | 说明 | 必填 |
| ------ | ---- | ------ | ---- | ---- |
| （无） | —    | —      | —    | 否   |

## HTTP 请求配置

| 字段         | 值                                                            |
| ------------ | ------------------------------------------------------------- |
| 请求地址     | `http://192.168.52.43:3001/api/harness/components/pie-chart` |
| 请求方法     | `GET`                                                         |
| 超时         | `10` 秒                                                       |
| 最大输出     | `4000` 字符                                                   |
| 响应取值路径 | 留空（整段 JSON 响应）                                        |
| 请求 JSON    | 不适用                                                        |

### 请求参数规则（界面提示）

- GET/DELETE 时参数放到查询串。
- POST/PUT/PATCH 时参数作为 JSON body。
- 地址里的 `{biz_id}` 会被替换并编码，且不再出现在 body 里。

## 返回要点（代码契约摘要）

- **Schema `type`**：`pie-chart`
- **必选 Props**：`title`；`data` 仅经 `bindings` 绑定
- **字段名**：`categoryField` / `valueField` 默认 `category` / `count`
- **样式 Props**：`showLegend`、`showLabel`、`showPercentage`、`innerRadius`（环形）、`height`
- **事件**：`segment-click` → `{ category, value }`；Action 参数仅用 `$event.category`（不可用 `$event.value`）

## 使用场景

类型占比可视化、与 `setSatelliteTypeFilter` 联动筛选时调用。

## 信息边界

`data` 行来自 `satelliteTypeStats.rows` 等业务源，不在本工具返回。