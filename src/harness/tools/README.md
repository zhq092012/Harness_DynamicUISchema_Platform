# Harness Agent HTTP 工具说明

本目录为在 **Harness 平台** 配置 HTTP 工具时的说明稿。请求基址默认为 demo API：`http://<主机>:3001`（`HARNESS_API_PORT`），与 `npm run server` 一致。

## 组件定义（GET，无参数）

| 工具名 | 文档 | API 路径 |
| ------ | ---- | -------- |
| `get_metric_card_definition` | [get_metric_card_definition.md](./get_metric_card_definition.md) | `/api/harness/components/metric-card` |
| `get_bar_chart_definition` | [get_bar_chart_definition.md](./get_bar_chart_definition.md) | `/api/harness/components/bar-chart` |
| `get_pie_chart_definition` | [get_pie_chart_definition.md](./get_pie_chart_definition.md) | `/api/harness/components/pie-chart` |
| `get_line_chart_definition` | [get_line_chart_definition.md](./get_line_chart_definition.md) | `/api/harness/components/line-chart` |
| `get_data_table_definition` | [get_data_table_definition.md](./get_data_table_definition.md) | `/api/harness/components/data-table` |
| `get_map_2d_definition` | [get_map_2d_definition.md](./get_map_2d_definition.md) | `/api/harness/components/map-2d` |
| `get_graph_view_definition` | [get_graph_view_definition.md](./get_graph_view_definition.md) | `/api/harness/components/graph-view` |
| `get_simulation_timeline_definition` | [get_simulation_timeline_definition.md](./get_simulation_timeline_definition.md) | `/api/harness/components/simulation-timeline` |
| `get_time_slider_definition` | [get_time_slider_definition.md](./get_time_slider_definition.md) | `/api/harness/components/time-slider` |

## 平台契约（GET，无参数）

| 工具名 | 文档 | API 路径 |
| ------ | ---- | -------- |
| `get_data_source_catalog` | [get_data_source_catalog.md](./get_data_source_catalog.md) | `/api/data/catalog` 或 `/api/harness/data-source-catalog` |
| `get_ui_data_sources` | [get_ui_data_sources.md](./get_ui_data_sources.md) | `/api/harness/data-sources`（**弃用**，请用 catalog） |
| `get_ui_actions` | [get_ui_actions.md](./get_ui_actions.md) | `/api/harness/actions` |
| `get_business_report_definition` | [get_business_report_definition.md](./get_business_report_definition.md) | `/api/harness/business-report-definition` |

## MCP 业务数据（stdio，非本目录 HTTP 工具）

由 demo 服务端 `McpDataProvider` 调用，浏览器经 `/api/data/registry` 刷新：

- `get_registry_snapshot`、`get_satellite_list`、`get_satellite_metrics` 等见项目根 [README.md](../../../README.md)。

## 代码单一事实来源

- 组件：`shared/manifests/componentCatalog.ts` → `GET /api/harness/components/*`
- DataSource 字段：`server/dataSourceManifest.ts`
- DataSource 契约（含禁止别名）：`shared/agent/buildStaticDataSourceCatalog.ts`