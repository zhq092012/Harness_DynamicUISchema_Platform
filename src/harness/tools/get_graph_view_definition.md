# 关系图谱组件定义工具

## 工具基本信息

| 字段                         | 值                            |
| ---------------------------- | ----------------------------- |
| 工具名称（模型调用的函数名） | `get_graph_view_definition`   |
| 显示名称                     | 关系图谱组件定义              |
| 分组                         | UI组件                        |
| 状态                         | 启用                          |

## 用途描述

获取平台已注册的 `graph-view`（GraphView）组件 Manifest：G6 节点/边协议、`layout` 枚举、工具栏与点击事件。契约见 `shared/manifests/componentCatalog.ts` 的 `graph-view` 条目。

## 参数

本工具无入参（`GET` 请求）。

| 参数名 | 类型 | 默认值 | 说明 | 必填 |
| ------ | ---- | ------ | ---- | ---- |
| （无） | —    | —      | —    | 否   |

## HTTP 请求配置

| 字段         | 值                                                             |
| ------------ | -------------------------------------------------------------- |
| 请求地址     | `http://192.168.52.43:3001/api/harness/components/graph-view` |
| 请求方法     | `GET`                                                          |
| 超时         | `10` 秒                                                        |
| 最大输出     | `5000` 字符                                                    |
| 响应取值路径 | 留空（整段 JSON 响应）                                         |
| 请求 JSON    | 不适用                                                         |

### 请求参数规则（界面提示）

- GET/DELETE 时参数放到查询串。
- POST/PUT/PATCH 时参数作为 JSON body。
- 地址里的 `{biz_id}` 会被替换并编码，且不再出现在 body 里。

## 返回要点（代码契约摘要）

- **Schema `type`**：`graph-view`
- **`data` 绑定**：推荐 `satelliteTopologyGraph.graph`（`{ nodes, edges }`），勿内联大段 nodes/edges
- **`layout`**：`force` \| `hierarchy` \| `grid` \| `circular`（默认 `force`）
- **选中**：`selectedNodeId` → `uiState.selectedGraphNodeId`
- **事件**：`node-click`（Action 参数用 `$event.nodeId` → `selectGraphNode`）；`edge-click`

## 使用场景

卫星—地面站—数据中心拓扑、通信关系图。

## 信息边界

图谱数据由 Registry / MCP `get_satellite_topology_graph` 注入，本工具仅返回组件协议。