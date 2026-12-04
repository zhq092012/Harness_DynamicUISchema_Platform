# 时间滑块组件定义工具

## 工具基本信息

| 字段                         | 值                            |
| ---------------------------- | ----------------------------- |
| 工具名称（模型调用的函数名） | `get_time_slider_definition`  |
| 显示名称                     | 时间滑块组件定义              |
| 分组                         | UI组件                        |
| 状态                         | 启用                          |

## 用途描述

获取平台已注册的 `time-slider` 组件 Manifest。与 `simulation-timeline` 同义实现，用于**动态轨迹**场景的播放控制。契约见 `shared/manifests/componentCatalog.ts` 的 `time-slider` 条目。

## 参数

本工具无入参（`GET` 请求）。

| 参数名 | 类型 | 默认值 | 说明 | 必填 |
| ------ | ---- | ------ | ---- | ---- |
| （无） | —    | —      | —    | 否   |

## HTTP 请求配置

| 字段         | 值                                                              |
| ------------ | --------------------------------------------------------------- |
| 请求地址     | `http://192.168.52.43:3001/api/harness/components/time-slider` |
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

- **Schema `type`**：`time-slider`
- **动态字段只可 bindings**：`min` / `max` / `value` / `isPlaying` / `playbackSpeed` → `simulationState.*`（毫秒时间戳）；**禁止**同时写入 `props`
- **绑定键名**：`min`→`startTime`，`max`→`endTime`，`value`→`currentTime`
- **事件与 Action**：`seek`→`setSimulationTime`；`play`/`pause`；`speed-change`→`setPlaybackSpeed`；`reset`→`resetSimulation`
- **联动**：Map2D 动态场景使用 `simulationMapView` 作为 geojson/tracks 源

## 使用场景

用户明确要求时间轴、播放、倍速、拖动仿真时刻且地图为动态轨迹时。

## 信息边界

仿真初值可由 MCP `get_simulation_scenario_defaults` 写入 `simulationState`；本工具不返回时间序列数据。