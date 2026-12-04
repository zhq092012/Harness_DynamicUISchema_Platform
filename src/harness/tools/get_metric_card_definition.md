# 指标卡片组件定义工具

## 工具基本信息

| 字段                         | 值                            |
| ---------------------------- | ----------------------------- |
| 工具名称（模型调用的函数名） | `get_metric_card_definition`  |
| 显示名称                     | 指标卡片组件定义              |
| 分组                         | UI组件                        |
| 状态                         | 启用                          |

## 用途描述

获取平台已注册的 `metric-card`（MetricCard）组件 Manifest：Props、`bindings`、状态样式与示例。用于态势总览数字卡片（总数、正常、异常、覆盖率等）。契约见 `shared/manifests/componentCatalog.ts` 的 `metric-card` 条目。

## 参数

本工具无入参（`GET` 请求）。

| 参数名 | 类型 | 默认值 | 说明 | 必填 |
| ------ | ---- | ------ | ---- | ---- |
| （无） | —    | —      | —    | 否   |

## HTTP 请求配置

| 字段         | 值                                                              |
| ------------ | --------------------------------------------------------------- |
| 请求地址     | `http://192.168.52.43:3001/api/harness/components/metric-card` |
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

- **Schema `type`**：`metric-card`
- **必选 Props**：`title`；`value` 支持 `bindings`（`number|string`）
- **可选 Props**：`unit`（静态文案）、`status` 枚举 `normal|success|warning|danger`
- **常用绑定**：`value` → `satelliteOverview.total` / `normal` / `abnormal` / `coverage`
- **事件**：无

## 使用场景

生成态势顶栏多卡片、报告 `component` 块嵌入指标卡时，先调用本工具再写 `bindings`。

## 信息边界

不含实时指标数值；数值来自 Registry 中的 `satelliteOverview`。