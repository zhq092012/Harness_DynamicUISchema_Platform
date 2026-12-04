# 业务报告定义工具

## 工具基本信息

| 字段                         | 值                                 |
| ---------------------------- | ---------------------------------- |
| 工具名称（模型调用的函数名） | `get_business_report_definition` |
| 显示名称                     | 业务报告定义                       |
| 分组                         | UI组件 / 报告                      |
| 状态                         | 启用                               |

## 用途描述

获取 **ReportDocument** 根协议与 block 规则（非 UI Schema 页面）。输出 `type: business-report` 的 JSON，由 `ReportRenderer` 渲染。契约见 `server/businessReportManifest.ts`，与 `GET /api/harness/business-report-definition` 一致。

## 参数

本工具无入参（`GET` 请求）。

| 参数名 | 类型 | 默认值 | 说明 | 必填 |
| ------ | ---- | ------ | ---- | ---- |
| （无） | —    | —      | —    | 否   |

## HTTP 请求配置

| 字段         | 值                                                                        |
| ------------ | ------------------------------------------------------------------------- |
| 请求地址     | `http://192.168.52.43:3001/api/harness/business-report-definition`      |
| 请求方法     | `GET`                                                                     |
| 超时         | `15` 秒                                                                   |
| 最大输出     | `8000` 字符                                                               |
| 响应取值路径 | 留空（整段 JSON 响应）                                                    |
| 请求 JSON    | 不适用                                                                    |

### 请求参数规则（界面提示）

- GET/DELETE 时参数放到查询串。
- POST/PUT/PATCH 时参数作为 JSON body。
- 地址里的 `{biz_id}` 会被替换并编码，且不再出现在 body 里。

## 返回要点（代码契约摘要）

- **根对象**：`version: "1.0"`、`type: "business-report"`、`metadata`（必填 `id`、`title`）、`sections[]`
- **block 类型**：`paragraph`、`list`、`callout`、`metric-group`、`component`、`divider`
- **`component` block**：内嵌完整 `UISchemaComponent`；表格须 `type: data-table`
- **metric-group**：无真实数值时 `value: null`；禁止编造统计
- **配套组件工具**：响应内 `companionTools` 列出需调用的 `get_*_definition`
- **数据纪律**：勿调用 `get_ui_data_sources`；契约以 goal 或 MCP `get_data_source_catalog` 为准
- **示例**：响应含 `example`（`SATELLITE_OPERATIONS_REPORT`）

## 使用场景

生成运维报告、方案比选报告、带嵌入图表的业务文档。

## 信息边界

本工具定义结构与校验规则，不返回 MCP 实时业务数值。