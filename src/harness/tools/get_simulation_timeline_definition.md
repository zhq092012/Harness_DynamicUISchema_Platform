# 仿真时间轴组件定义工具

## 工具基本信息

| 字段                         | 值                                    |
| ---------------------------- | ------------------------------------- |
| 工具名称（模型调用的函数名） | `get_simulation_timeline_definition`  |
| 显示名称                     | 仿真时间轴组件定义                    |
| 分组                         | UI组件                                |
| 状态                         | 启用                                  |

## 用途描述

获取平台已注册的 `simulation-timeline` 组件 Manifest。与 `time-slider` 等价 UI，绑定字段命名使用 `startTime` / `endTime` / `currentTime`。仅当用户明确要求**动态展示卫星轨迹**时使用。契约见 `shared/manifests/componentCatalog.ts` 的 `simulation-timeline` 条目。

## 参数

本工具无入参（`GET` 请求）。

| 参数名 | 类型 | 默认值 | 说明 | 必填 |
| ------ | ---- | ------ | ---- | ---- |
| （无） | —    | —      | —    | 否   |

## HTTP 请求配置

| 字段         | 值                                                                       |
| ------------ | ------------------------------------------------------------------------ |
| 请求地址     | `http://192.168.52.43:3001/api/harness/components/simulation-timeline` |
| 请求方法     | `GET`                                                                    |
| 超时         | `10` 秒                                                                  |
| 最大输出     | `4000` 字符                                                              |
| 响应取值路径 | 留空（整段 JSON 响应）                                                   |
| 请求 JSON    | 不适用                                                                   |

### 请求参数规则（界面提示）

- GET/DELETE 时参数放到查询串。
- POST/PUT/PATCH 时参数作为 JSON body。
- 地址里的 `{biz_id}` 会被替换并编码，且不再出现在 body 里。

## 返回要点（代码契约摘要）

- **Schema `type`**：`simulation-timeline`
- **bindings**：`startTime`、`endTime`、`currentTime`、`isPlaying`、`playbackSpeed` 均绑定 `simulationState` 同名字段（毫秒）
- **禁止**：无动态轨迹需求时生成该组件；不要把 `min`/`max` 写入 props（那是 `time-slider` 的键名）
- **事件**：与 `time-slider` 相同（`seek`、`play`、`pause`、`speed-change`、`reset`）
- **地图**：配套 Map2D 绑定 `simulationMapView`

## 使用场景

场景 C 动态仿真页：时间轴 + 地图轨迹联动。

## 信息边界

与 `get_time_slider_definition` 二选一即可；两者 Manifest 字段名不同，不可混用绑定键名。