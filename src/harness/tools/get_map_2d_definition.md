# 二维地图组件定义工具

## 工具基本信息

| 字段                         | 值                         |
| ---------------------------- | -------------------------- |
| 工具名称（模型调用的函数名） | `get_map_2d_definition`    |
| 显示名称                     | 二维地图组件定义           |
| 分组                         | UI组件                     |
| 状态                         | 启用                       |

## 用途描述

获取平台已注册的 `map-2d`（Map2D）组件 Manifest：离线底图、业务点位、静态/动态轨迹、监视区域与世界国界图层。契约见 `shared/manifests/componentCatalog.ts` 的 `map-2d` 条目（含场景 A–D 示例）。

## 参数

本工具无入参（`GET` 请求）。

| 参数名 | 类型 | 默认值 | 说明 | 必填 |
| ------ | ---- | ------ | ---- | ---- |
| （无） | —    | —      | —    | 否   |

## HTTP 请求配置

| 字段         | 值                                                          |
| ------------ | ----------------------------------------------------------- |
| 请求地址     | `http://192.168.52.43:3001/api/harness/components/map-2d` |
| 请求方法     | `GET`                                                       |
| 超时         | `10` 秒                                                     |
| 最大输出     | `6000` 字符                                                 |
| 响应取值路径 | 留空（整段 JSON 响应）                                      |
| 请求 JSON    | 不适用                                                      |

### 请求参数规则（界面提示）

- GET/DELETE 时参数放到查询串。
- POST/PUT/PATCH 时参数作为 JSON body。
- 地址里的 `{biz_id}` 会被替换并编码，且不再出现在 body 里。

## 返回要点（代码契约摘要）

- **Schema `type`**：`map-2d`
- **业务绑定**：`geojson` → `satelliteMapData.featureCollection` 或动态场景 `simulationMapView.featureCollection`
- **轨迹**：`tracks` → `trackCollection`；`showSatelliteTracks: true` 才绑定；无轨迹需求时必须 `false` 且不绑 `tracks`
- **区域**：`regions` → `regionCollection`；`showRegions` / `showRegionLabels`；`selectedRegionId` → `uiState.selectedRegionId`
- **选中卫星**：`selectedFeatureId` → `uiState.selectedSatelliteId`
- **事件**：`feature-click`（`$event.id`）；`region-click`（`$event.regionId`）
- **禁止**：在 Schema 内联大块 GeoJSON；世界底图数据由运行时路由提供，不经 Props 内联

## 使用场景

卫星态势地图、静态轨迹、动态仿真地图、监视区域高亮。

## 信息边界

GeoJSON 由 MCP `get_registry_snapshot` / `get_satellite_map_bundle` 写入 `satelliteMapData` 或仿真引擎写入 `simulationMapView`。