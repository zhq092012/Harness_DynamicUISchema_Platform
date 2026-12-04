# 折线图组件定义工具

## 工具基本信息

| 字段                         | 值                            |
| ---------------------------- | ----------------------------- |
| 工具名称（模型调用的函数名） | `get_line_chart_definition`   |
| 显示名称                     | 折线图组件定义                |
| 分组                         | UI组件                        |
| 状态                         | 启用                          |

## 用途描述

获取平台已注册的 `line-chart`（LineChart）组件 Manifest：多系列趋势、`series` 配置、`xField` 与示例。契约见 `shared/manifests/componentCatalog.ts` 的 `line-chart` 条目。

## 参数

本工具无入参（`GET` 请求）。

| 参数名 | 类型 | 默认值 | 说明 | 必填 |
| ------ | ---- | ------ | ---- | ---- |
| （无） | —    | —      | —    | 否   |

## HTTP 请求配置

| 字段         | 值                                                             |
| ------------ | -------------------------------------------------------------- |
| 请求地址     | `http://192.168.52.43:3001/api/harness/components/line-chart` |
| 请求方法     | `GET`                                                          |
| 超时         | `10` 秒                                                        |
| 最大输出     | `4000` 字符                                                    |
| 响应取值路径 | 留空（整段 JSON 响应）                                         |
| 请求 JSON    | 不适用                                                         |

### 请求参数规则（界面提示）

- GET/DELETE 时参数放到查询串。
- POST/PUT/PATCH 时参数作为 JSON body。
- 地址里的 `{biz_id}` 会被替换并编码，且不再出现在 body 里。

## 返回要点（代码契约摘要）

- **Schema `type`**：`line-chart`
- **必选 Props**：`title`、`series`（`{ field, name }[]`）；`data` 经 `bindings`
- **可选 Props**：`xField`（默认 `time`）、`smooth`、`showLegend`、`showTooltip`、`showSymbol`、`height`、`xAxisName`、`yAxisName`
- **常用绑定**：`data` → `satelliteTrend.rows`；系列字段如 `normal`、`abnormal`
- **事件**：无

## 使用场景

卫星数量随时间变化、正常/异常双系列趋势图。

## 信息边界

趋势行数据由 Registry 注入，本工具不返回时序数值。