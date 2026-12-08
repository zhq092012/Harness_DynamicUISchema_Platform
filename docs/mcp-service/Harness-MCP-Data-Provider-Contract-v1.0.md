# Harness MCP 数据提供接口与控件数据契约规范

**文档版本：** 1.0.0  
**适用项目：** Harness Dynamic UI Schema Platform  
**数据接入方式：** MCP Server（当前参考实现为 stdio）  
**文档性质：** 数据提供团队与 Harness 平台团队之间的正式接口契约  
**规范语言：** MUST / MUST NOT / SHOULD / MAY 分别表示必须、禁止、应当、可以。

---

## 1. 文档目的与适用范围

本文规定业务数据通过 MCP Server 提供给 Harness Dynamic UI Schema Platform 时，双方必须遵守的工具命名、输入参数、输出结构、字段语义、数据源目录、控件绑定、错误处理、数据刷新和验收要求。

本文适用于以下调用链：

```
MCP Server
  ├── tools/list
  └── tools/call
          │
          ▼
Harness 服务端 MCP Client / McpDataProvider
          │
          ▼
MCP 结果提取与数据标准化
          │
          ▼
DataSource Registry / hydrate
          │
          ▼
BindingEngine
          │
          ▼
SchemaRenderer / ReportRenderer
          │
          ▼
Metric / Chart / Table / Map / Graph / Timeline
```

数据提供团队负责业务数据的查询、计算、字段语义、数据质量、权限和 MCP 工具实现。Harness 平台负责 MCP 接入、数据源注册、Schema 生成与校验、数据绑定、控件渲染和交互状态管理。

**数据提供团队不得返回页面布局、Vue 组件实例、UI Schema 或 CSS 样式作为业务数据接口。** 页面由 Harness 根据 Component Manifest、Data Source Catalog 和用户需求生成。

## 2. 双方职责与边界

| 范围 | 数据提供团队 | Harness 平台 |
|---|---|---|
| MCP Server / Tools | 实现并维护 | 作为 MCP Client 发现和调用 |
| 业务数据查询 | 负责 | 传递查询参数 |
| 数据聚合与统计口径 | 负责并说明 | 不擅自推导业务口径 |
| 字段名称、类型、单位、枚举 | 负责 | 校验并用于绑定/展示 |
| 数据完整性、准确性、时效性 | 负责 | 展示数据时间和错误状态 |
| Data Source Catalog | 提供服务端数据契约 | 接入、校验、提供给 Agent |
| Component Manifest | 不负责 | 定义控件 props、bindings、events |
| UI Schema / 布局 / 主题 | 不负责 | Agent 生成，平台校验和渲染 |
| 客户端交互状态 | 不负责 | uiState / Actions 管理 |
| 页面刷新后的业务数据加载 | 提供 MCP 查询结果 | McpDataProvider 调用并 hydrate |
| 数据实时推送 | 按双方确定的传输协议实现 | 接入并更新 Registry |

### 2.1 数据与控件的关系

数据团队提供领域数据，例如：

```json
{
  "satelliteOverview": {
    "total": 128,
    "normal": 115,
    "abnormal": 13,
    "coverage": 89.8
  }
}
```

Harness 通过 Schema 将数据绑定至控件：

```json
{
  "type": "metric-card",
  "props": {
    "title": "卫星总数",
    "unit": "颗"
  },
  "bindings": {
    "value": {
      "source": "satelliteOverview",
      "path": "total"
    }
  }
}
```

数据接口不携带控件颜色、宽度、列数、布局、主题等 UI 配置。

---

## 3. MCP 服务接入契约

### 3.1 传输方式

当前自建参考 MCP Server 使用 **stdio** 传输：

- MCP Server 由 Harness 服务端作为子进程启动。
- 标准输入/标准输出用于 MCP JSON-RPC 通信。
- **stdout MUST 仅输出 MCP 协议消息。**
- 日志 MUST 输出到 stderr。
- MCP Server MUST 在收到 initialize 请求后正常完成握手，并响应 tools/list。
- Server 启动失败、配置错误或数据载入错误 MUST 输出 stderr 诊断信息，不能向 stdout 写普通日志。

Harness 平台 Provider 当前支持 stdio 和 Streamable HTTP 两种配置类型，但本项目自建 Server 当前 README 明确说明的运行方式为 stdio。数据团队对接本项目现有部署时，按实际配置采用 stdio；不得将 stdio 子进程误配置为 HTTP URL。

### 3.2 MCP Server 基本要求

1. 服务启动后必须能完成 MCP initialize。
2. tools/list 必须返回完整工具清单。
3. 每个 Tool 必须具备稳定名称、title、description、inputSchema。
4. 每个 Tool MUST 声明 outputSchema；无业务输出的工具除外。
5. 成功结果 MUST 返回结构化数据，并使其符合 outputSchema。
6. 失败结果 MUST 设置 MCP `isError: true`，并返回可识别错误文本；不得将错误伪装成成功数据。
7. 每个 Tool 的输入参数必须做服务端校验，不能只依赖 Agent 或调用端校验。
8. 不得通过 stdout 输出启动提示、调试信息或第三方库日志。

### 3.3 MCP Tool 成功返回格式

本项目 Harness MCP 结果解析器优先读取 MCP `structuredContent`；若没有，则读取 `content[].text` 并将文本整体解析为 JSON。

因此所有数据 Tool MUST 同时满足：

- 优先提供 `structuredContent`，其值为 JSON object，且与该 Tool 的 outputSchema 一致。
- 同时提供一个 `content` 文本块，文本为可读 JSON 字符串。
- `content[].text` 中不得在 JSON 前后追加说明文字、Markdown 围栏或其他非 JSON 内容。
- 不得把业务 JSON 再编码成一个 JSON 字符串字段返回。
- `structuredContent` 与 JSON 文本必须表达同一份结果。

标准实现形式：

```ts
return {
  content: [
    {
      type: "text",
      text: JSON.stringify(payload, null, 2)
    }
  ],
  structuredContent: payload
};
```

如果发生业务失败：

```ts
return {
  content: [
    {
      type: "text",
      text: "get_satellite_detail failed: satellite not found"
    }
  ],
  isError: true
};
```

Harness 当前会在 `isError` 为 true 时抛出错误，不会把错误内容当作业务 JSON 继续绑定。

### 3.4 Tool 命名规则

Tool 名称采用小写 snake_case，使用稳定业务语义：

- `get_satellite_list`
- `get_satellite_detail`
- `get_satellite_metrics`
- `get_satellite_fleet_summary`
- `get_satellite_map_bundle`
- `get_satellite_topology_graph`
- `get_registry_snapshot`
- `get_simulation_scenario_defaults`
- `get_data_source_catalog`

Tool 名称一经发布不得随意更改。重命名按版本兼容流程执行。

### 3.5 Tool Description 规则

每个 Tool 的 description 必须准确说明：

1. 查询对象。
2. 返回的数据内容。
3. 参数筛选含义。
4. 数据是实时、准实时、历史、静态还是示例数据。
5. 返回记录范围。
6. 是否聚合。
7. 与其他 Tool 的区别。

不得使用“获取数据”“查询信息”这类无法帮助 Agent 区分工具的泛化描述。

---

## 4. 统一数据类型与字段规则

### 4.1 JSON 类型

| 类型 | JSON 表示 | 规范 |
|---|---|---|
| string | 字符串 | 标识符、名称、枚举、文本 |
| number | 数字 | 整数或小数，不得以数字字符串代替 |
| integer | 整数 | 计数、序号等 |
| boolean | true / false | 开关、标志 |
| object | JSON 对象 | 结构化业务对象 |
| array | JSON 数组 | 同构数据列表或时间序列 |
| null | null | 仅在字段允许为空时使用 |

不得把数字返回成 `"128"`，不得把布尔值返回成 `"true"`。

### 4.2 字段命名

- 字段统一使用 camelCase。
- ID 统一采用稳定标识符；字段名明确使用 `id`、`satelliteId`、`stationId` 等。
- 时间字段名称使用 `timestamp`、`createdAt`、`updatedAt` 等明确语义。
- 单位写入字段名或字段元数据；禁止依赖团队口头说明。
- 数组字段使用复数或集合语义命名。
- 不得在同一字段中混用数字、字符串和对象。

### 4.3 数值与单位

所有物理量必须明确单位。单位不得仅体现在 UI 展示文本中。

| 业务量 | 数据单位 | 示例 |
|---|---|---|
| 轨道高度 | km | 550.2 |
| 轨道倾角 | deg | 98.2 |
| 经度/纬度 | degree | 116.397 |
| 高度（地图坐标） | m，除非明确声明其他 | 420000 |
| 速度 | km/s 或 m/s，必须注明 | 7.6 |
| 温度 | °C | 22.5 |
| 电量百分比 | % 数值 0–100 | 89.5 |
| 可用率/覆盖率 | 统一使用百分数数值 0–100 | 89.8 |
| 信号强度 | dBm | -75 |
| 数据速率 | Mbps | 12.5 |
| 时间轴毫秒值 | Unix epoch milliseconds | 1796641200000 |

比例字段的值域必须在字段说明中明确。当前 Harness 示例字段 `coverage` 表示 0–100 的百分比数值，不是 0–1 的比例。新接口必须维持此语义，除非双方发布新版本并同步修改 Harness 映射。

### 4.4 日期时间

- 日期时间使用 ISO 8601 / RFC 3339。
- 带时区的时间必须带 `Z` 或明确偏移量。
- 统一将绝对时间以 UTC 输出。
- 仅日期字段使用 `YYYY-MM-DD`。
- 趋势时间点必须提供完整时间戳，不能只提供本地时分，除非该字段被明确定义为展示标签而不是绝对时间。
- 动态轨迹点必须有对应采样时间。
- 时间戳必须表示数据实际采集时间或计算时间，不能用 MCP 调用时间冒充采集时间。

### 4.5 空值与缺失值

- `null` 表示字段存在但当前值未知/不可用。
- 字段缺失表示该字段不在本次返回契约中。
- 空数组 `[]` 表示查询成功但没有记录。
- 空字符串不得作为数值、时间、ID 或枚举字段的空值。
- 不得使用 `-1`、`999999`、`"暂无"` 代替真实数值空值。
- 不可用状态应通过明确状态字段或错误结构表达。

### 4.6 枚举值

枚举必须由服务端定义并保持稳定。当前卫星目录状态为：

- `active`
- `inactive`
- `decommissioned`

业务显示文案由 Harness 映射。服务端不得在同一字段中混用 `active`、`正常`、`ok`、`1` 等值。

---

## 5. 数据来源标识、时间和质量元信息

业务数据必须能区分真实生产数据与静态样例。

### 5.1 数据性质

当前参考 MCP Server 的卫星资料来自本地 JSON 目录；`get_satellite_metrics` 返回确定性静态遥测样例，标记为：

`dataKind = "static_illustrative_sample"`

这不是实时遥测，也不是实时轨道位置。

所有生产数据接口必须明确返回数据性质，统一采用：

| dataKind | 含义 |
|---|---|
| `live` | 实时数据 |
| `near_real_time` | 准实时数据 |
| `historical` | 历史数据 |
| `static_reference` | 静态参考资料 |
| `static_illustrative_sample` | 静态演示/示例数据 |
| `derived` | 由上游数据计算得到的数据 |

如数据团队采用其他值，必须先加入契约枚举并同步 Harness。

### 5.2 数据元信息

对于快照、聚合或具有时效要求的数据，返回：

```json
{
  "dataKind": "near_real_time",
  "generatedAt": "2026-12-07T10:00:00.000Z",
  "dataTimestamp": "2026-12-07T09:59:55.000Z",
  "source": "satellite-operation-service",
  "schemaVersion": "1.0.0"
}
```

字段定义：

| 字段 | 类型 | 含义 |
|---|---|---|
| dataKind | string | 数据真实性质 |
| generatedAt | string | 服务端生成本次结果的时间 |
| dataTimestamp | string | 数据实际采集/统计截止时间 |
| source | string | 业务来源标识，不得包含内部凭据 |
| schemaVersion | string | 本 Tool 输出契约版本 |

对于目录清单，可使用目录自身的 `version`；对于 Registry 快照，必须返回 `generatedAt` 和 `dataKind`。

---

## 6. Data Source Catalog 契约

### 6.1 作用

`get_data_source_catalog` 用于让 Agent 和开发人员了解：

- 可绑定的数据源 ID。
- 数据源业务含义。
- 可绑定字段路径。
- 字段类型。
- 控件推荐绑定。
- 客户端派生数据源。
- 禁止使用的历史别名。
- 已注册 Action 清单。

**Data Source ID 是 Harness 的绑定标识，不等同于 MCP Tool 名称。**

MCP Tool 提供数据；Data Source Catalog 描述数据被加载到 Harness Registry 后的可绑定位置。

### 6.2 当前目录结构

当前参考实现的目录输出结构：

```json
{
  "version": "1.0.0",
  "sources": [
    {
      "id": "satelliteOverview",
      "name": "Satellite overview metrics",
      "description": "Fleet-level counters for metric cards and report metric-group blocks.",
      "fields": [
        {
          "path": "total",
          "type": "number",
          "bindable": true,
          "label": "Total satellites"
        }
      ]
    }
  ],
  "forbiddenSourceAliases": [],
  "clientDerivedSources": [],
  "recommendedBindings": [],
  "registeredActions": []
}
```

### 6.3 source 字段

| 字段 | 类型 | 必须 | 含义 |
|---|---|---:|---|
| id | string | 是 | Harness Registry 中的唯一 source ID |
| name | string | 是 | 人类可读名称 |
| description | string | 是 | 数据源业务含义及使用限制 |
| fields | array | 是 | 可绑定字段目录 |

### 6.4 field 字段

| 字段 | 类型 | 必须 | 含义 |
|---|---|---:|---|
| path | string | 是 | 相对该 source 根对象的数据路径 |
| type | string | 是 | string / number / boolean / object / array |
| bindable | boolean | 是 | 是否允许 Agent 将字段绑定到控件 |
| label | string | 否 | 字段展示名称 |

数组元素使用 `rows[].fieldName` 表示；对象嵌套使用点号，例如 `orbit.altitudeKm`。

字段路径必须与真实 Registry Snapshot 结构一致，不能只存在于文档而实际返回缺失。

### 6.5 recommendedBindings

格式：

```json
[
  {
    "componentRole": "metric-card",
    "sourceId": "satelliteOverview",
    "path": "total"
  },
  {
    "componentRole": "bar-chart",
    "sourceId": "satelliteTypeStats",
    "path": "rows"
  }
]
```

`componentRole` 必须对应 Harness 中实际注册的组件类型或角色。

### 6.6 clientDerivedSources

客户端派生数据源不得作为 MCP Tool 的直接输出目标：

| ID | 所属 | 说明 |
|---|---|---|
| uiState | Harness | 用户选择、筛选、地图高亮等交互状态 |
| satelliteView | Harness | 从卫星台账和 uiState 派生的筛选视图 |
| simulationState | Harness | 播放时钟、播放状态、倍速等运行时状态 |
| simulationMapView | Harness | 根据 simulationState 和静态轨迹插值得到的动态 GeoJSON |
| mapLayerState | Harness | 地图图层展示开关状态 |

MCP Server 不得覆盖这些客户端状态。

### 6.7 source ID 与字段路径稳定性

- 已发布 source ID 不得直接改名。
- 已发布 bindable path 不得直接删除或更改类型。
- 增加字段属于向后兼容变更。
- 删除字段、重命名 source、修改字段类型属于破坏性变更，必须升级契约版本并完成 Harness 适配。
- 不允许同一 source ID 在不同环境代表不同结构。

---

## 7. Registry Snapshot 契约

### 7.1 工具定位

`get_registry_snapshot` 是当前 Harness 首选的批量初始化/刷新 Tool。一次返回用于 hydrate Registry 的业务数据快照。

当前 Harness 解析器支持从该快照中读取：

- `satelliteOverview`
- `satelliteTypeStats`
- `satelliteTrend`
- `satelliteInventory`
- `satelliteMapData`
- `satelliteTopologyGraph`
- `simulationScenarioDefaults`
- `dataKind`
- `generatedAt`

### 7.2 标准结构

```json
{
  "satelliteOverview": {
    "total": 128,
    "normal": 115,
    "abnormal": 13,
    "coverage": 89.8
  },
  "satelliteTypeStats": {
    "rows": [
      { "category": "通信卫星", "count": 40 },
      { "category": "遥感卫星", "count": 55 },
      { "category": "导航卫星", "count": 33 }
    ]
  },
  "satelliteTrend": {
    "rows": [
      {
        "time": "2026-12-07T08:00:00.000Z",
        "normal": 108,
        "abnormal": 20
      },
      {
        "time": "2026-12-07T09:00:00.000Z",
        "normal": 112,
        "abnormal": 16
      },
      {
        "time": "2026-12-07T10:00:00.000Z",
        "normal": 115,
        "abnormal": 13
      }
    ]
  },
  "satelliteInventory": {
    "rows": [
      {
        "id": "SAT-001",
        "name": "卫星A",
        "type": "通信卫星",
        "status": "active",
        "displayStatus": "正常"
      }
    ]
  },
  "satelliteMapData": {
    "featureCollection": {
      "type": "FeatureCollection",
      "features": []
    },
    "trackCollection": {
      "type": "FeatureCollection",
      "features": []
    },
    "regionCollection": {
      "type": "FeatureCollection",
      "features": []
    }
  },
  "satelliteTopologyGraph": {
    "nodes": [],
    "edges": []
  },
  "simulationScenarioDefaults": {
    "scenarioId": "default",
    "startTime": 1796630400000,
    "endTime": 1796644800000,
    "defaultPlaybackSpeed": 1,
    "satelliteIds": [],
    "notes": "默认仿真场景"
  },
  "dataKind": "near_real_time",
  "generatedAt": "2026-12-07T10:00:00.000Z"
}
```

该示例是生产数据契约形状示例；其中记录、数值和时间仅用于说明字段结构。

### 7.3 统计字段定义

#### satelliteOverview

| 字段 | 类型 | 口径 |
|---|---|---|
| total | number | 本次统计范围内卫星总数 |
| normal | number | 按业务状态口径统计的正常卫星数 |
| abnormal | number | 按业务状态口径统计的异常卫星数 |
| coverage | number | 覆盖率百分数，范围 0–100 |

强制约束：

- `total = normal + abnormal`，如业务上存在第三种状态，必须另行定义字段并调整口径，不得悄悄遗漏。
- `coverage` 必须是数值，单位为百分数。
- 数据团队必须提供覆盖率的计算口径、分子、分母和统计范围。
- `normal` / `abnormal` 的业务状态映射必须有书面定义。

#### satelliteTypeStats.rows

| 字段 | 类型 | 含义 |
|---|---|---|
| category | string | 卫星类型 |
| count | number | 该类型数量 |

每条记录代表一种分类。统计范围必须与 overview 中的 total 对齐，除非明确说明过滤范围不同。

#### satelliteTrend.rows

| 字段 | 类型 | 含义 |
|---|---|---|
| time | string | 时间桶或统计时间点，使用 ISO 8601 |
| normal | number | 该时点正常数量 |
| abnormal | number | 该时点异常数量 |

时间序列必须按时间升序返回。每个时间点采用相同统计口径和采样间隔。缺失时间点不得用错误数据补齐。

#### satelliteInventory.rows

| 字段 | 类型 | 必须 | 含义 |
|---|---|---:|---|
| id | string | 是 | 卫星稳定唯一 ID |
| name | string | 是 | 显示名称 |
| type | string | 是 | 类型 |
| status | enum | 是 | active / inactive / decommissioned |
| displayStatus | string | 是 | 状态展示文案 |

`id` 是表格 rowKey 和地图要素关联的首选标识。列表、详情、指标、地图和拓扑中的同一卫星必须使用相同稳定 ID。

---

## 8. 单项 MCP Tool 契约

当前参考 MCP Server 已注册以下业务工具。数据团队提供替代实现时必须维持下列输入/输出语义，或通过 Harness Provider Adapter 显式映射。

### 8.1 get_satellite_list

**用途：** 按条件查询卫星目录，供台账、列表和汇总回退使用。

输入：

| 参数 | 类型 | 必须 | 规则 |
|---|---|---:|---|
| country | string | 否 | 国家/运营方过滤 |
| type | string | 否 | 卫星类型过滤 |
| status | enum | 否 | active / inactive / decommissioned |
| limit | integer | 否 | 默认 20，范围 1–100 |

输出：

```json
{
  "total": 128,
  "returned": 1,
  "items": [
    {
      "id": "SAT-001",
      "name": "卫星A",
      "type": "通信卫星",
      "country": "中国",
      "orbit": "LEO",
      "status": "active",
      "altitudeKm": 550.2,
      "inclinationDeg": 53.0,
      "launchDate": "2024-05-01",
      "description": "业务描述"
    }
  ]
}
```

字段约束：

- `total` 是符合过滤条件的总记录数，不能是截断后的 items 数量。
- `returned` 必须等于本次 items 数量。
- `items` 中每个对象必须符合统一 Satellite Record。
- 当前参考实现只支持单页 limit，不支持完整 cursor 分页；需要分页时按第 13 节的新分页契约扩展并同步 Harness。

Satellite Record 字段：

| 字段 | 类型 | 单位/枚举 |
|---|---|---|
| id | string | 稳定主键 |
| name | string | 名称 |
| type | string | 类型 |
| country | string | 国家/运营方 |
| orbit | string | 轨道类型描述 |
| status | enum | active / inactive / decommissioned |
| altitudeKm | number | km |
| inclinationDeg | number | degree |
| launchDate | string | YYYY-MM-DD |
| description | string | 描述 |

### 8.2 get_satellite_detail

**用途：** 根据卫星 ID 获取单颗卫星详情。

输入：

```json
{
  "id": "SAT-001"
}
```

当前服务端兼容 `id` 或 `satelliteId`，但 Harness Provider 调用时传入 `id`。生产契约统一使用 `id`。

输出为单个 Satellite 对象，至少包含 Satellite Record 全部字段；扩展字段应放入明确的对象，例如：

```json
{
  "id": "SAT-001",
  "name": "卫星A",
  "type": "通信卫星",
  "country": "中国",
  "orbit": "LEO",
  "status": "active",
  "altitudeKm": 550.2,
  "inclinationDeg": 53.0,
  "launchDate": "2024-05-01",
  "description": "业务描述",
  "orbitParameters": {
    "semiMajorAxisKm": 6928.0,
    "eccentricity": 0.001,
    "raanDeg": 120.5,
    "argumentOfPerigeeDeg": 85.2,
    "meanAnomalyDeg": 10.0
  }
}
```

未支持的轨道参数不得返回伪造数值。不可用字段按 null/缺失规则处理，并在字段字典说明。

不存在的 ID MUST 返回 MCP isError，不得返回一条所有字段为“未知”的伪记录。

### 8.3 get_satellite_metrics

**用途：** 查询单颗卫星的遥测或业务指标。

输入：

```json
{
  "id": "SAT-001",
  "metricKeys": [
    "batteryPercent",
    "signalDbm",
    "temperatureCelsius",
    "dataRateMbps"
  ]
}
```

当前 Harness Provider 对该调用传入 `satelliteId` 和 `id`，以兼容现有 MCP Server；服务端当前 schema 接受 `id` 或 `satelliteId`。统一对外契约使用 `id`，在兼容期保留别名。

当前示例输出：

```json
{
  "satelliteId": "SAT-001",
  "name": "卫星A",
  "dataKind": "static_illustrative_sample",
  "catalogReferenceDate": "2025-01-15",
  "metrics": [
    {
      "key": "batteryPercent",
      "value": 89.5,
      "unit": "%",
      "timestamp": "2026-12-07T10:00:00.000Z"
    },
    {
      "key": "signalDbm",
      "value": -75,
      "unit": "dBm",
      "timestamp": "2026-12-07T10:00:00.000Z"
    }
  ]
}
```

字段约束：

| 字段 | 类型 | 说明 |
|---|---|---|
| satelliteId | string | 对应 Satellite.id |
| name | string | 卫星名称 |
| dataKind | string | 数据性质 |
| catalogReferenceDate | string | 静态样例资料参考日期；仅静态样例使用 |
| metrics | array | 指标采样列表 |
| metrics[].key | string | 指标代码 |
| metrics[].value | number | 指标数值 |
| metrics[].unit | string | 数值单位 |
| metrics[].timestamp | string | 采样时间 |

当前参考服务支持的指标 key：

- batteryPercent
- signalDbm
- temperatureCelsius
- dataRateMbps

生产团队新增 metric key 必须提供指标定义、单位、值域、采样频率和适用卫星类型，并同步更新 Tool outputSchema 和 Data Source Catalog。

不得把单星电量、信号或温度样本伪装成舰队统计、覆盖率或长期趋势。当前 Harness 对单星 metrics 存在兼容映射逻辑，但该映射不等于真实业务统计口径。

### 8.4 get_satellite_fleet_summary

**用途：** 返回舰队层的 overview、类型统计和趋势。

输入：

```json
{
  "timeRange": "24h"
}
```

当前参考 Server 的 `timeRange` 被标记为保留参数，在静态 Demo 中不执行过滤。生产服务启用该参数时必须明确支持的格式、默认值、最大时间跨度和采样粒度。

输出：

```json
{
  "overview": {
    "total": 128,
    "normal": 115,
    "abnormal": 13,
    "coverage": 89.8
  },
  "typeStats": {
    "rows": [
      { "category": "通信卫星", "count": 40 }
    ]
  },
  "trend": {
    "rows": [
      {
        "time": "2026-12-07T10:00:00.000Z",
        "normal": 115,
        "abnormal": 13
      }
    ]
  },
  "dataKind": "near_real_time"
}
```

该结构与 Harness 标准化后的 `SatelliteMetrics` 对齐。

### 8.5 get_satellite_map_bundle

**用途：** 返回地图需要的业务点位、卫星轨迹和监视区域。

输入：

```json
{
  "satelliteIds": ["SAT-001", "SAT-002"],
  "includeGroundStations": true,
  "includeTracks": true,
  "includeRegions": true
}
```

输出：

```json
{
  "featureCollection": {
    "type": "FeatureCollection",
    "features": []
  },
  "trackCollection": {
    "type": "FeatureCollection",
    "features": []
  },
  "regionCollection": {
    "type": "FeatureCollection",
    "features": []
  },
  "dataKind": "near_real_time"
}
```

所有集合必须为 GeoJSON FeatureCollection。

#### featureCollection

Point Feature 的 geometry.coordinates 采用：

`[longitude, latitude]`

WGS84 经纬度范围：

- longitude：-180 至 180。
- latitude：-90 至 90。

Feature properties 至少包含：

| 属性 | 类型 | 含义 |
|---|---|---|
| id | string | 业务对象唯一 ID |
| name | string | 名称 |
| kind | string | satellite / ground-station / data-center 等 |
| status | string | 业务状态 |
| type | string | 业务对象类型 |

#### trackCollection

轨迹使用 LineString 或 MultiLineString Feature。每条轨迹 properties 至少包含：

| 属性 | 类型 | 含义 |
|---|---|---|
| id | string | 轨迹 ID |
| satelliteId | string | 对应卫星 ID |
| name | string | 轨迹名称 |
| kind | string | satellite-track |
| startTime | string | 轨迹时间范围起点 |
| endTime | string | 轨迹时间范围终点 |

轨迹坐标顺序与时间采样必须可关联。需要时间动画时，必须提供单独的时间序列样本或清晰定义坐标索引与时间索引的一一对应关系；不能只返回无时间属性的一条静态线并声称可驱动时间仿真。

#### regionCollection

Polygon / MultiPolygon Feature 的 properties 至少包含：

| 属性 | 类型 | 含义 |
|---|---|---|
| id | string | 区域唯一 ID |
| name | string | 区域名称 |
| areaType | string | 区域类型，例如 monitoring / restricted |
| description | string | 区域说明 |

#### GeoJSON 规则

- 采用 RFC 7946 GeoJSON 结构。
- 默认坐标参考系为 WGS84 经纬度坐标。
- 坐标顺序 MUST 为经度、纬度、高度（如有）。
- 高度单位 MUST 在接口文档中声明；本平台地图业务点如使用第三维坐标，统一采用米。
- geometry 不得为字符串化 JSON。
- features 必须为数组。
- 空地图必须返回合法 FeatureCollection，features 为 []。
- properties.id 必须与卫星目录 ID 一致，便于选中联动。
- 大规模轨迹应按查询范围、卫星 ID 和时间窗裁剪，不得无边界返回全量历史点。

### 8.6 get_satellite_topology_graph

**用途：** 返回卫星、地面站、数据中心等节点之间的关系图。

输入：

```json
{
  "satelliteIds": ["SAT-001", "SAT-002"]
}
```

输出：

```json
{
  "nodes": [
    {
      "id": "SAT-001",
      "label": "卫星A",
      "type": "satellite",
      "data": {
        "status": "active"
      }
    },
    {
      "id": "GS-001",
      "label": "地面站A",
      "type": "ground-station"
    }
  ],
  "edges": [
    {
      "id": "LINK-001",
      "source": "SAT-001",
      "target": "GS-001",
      "label": "接收链路",
      "type": "downlink",
      "directed": true
    }
  ],
  "dataKind": "near_real_time"
}
```

节点字段：

| 字段 | 类型 | 必须 |
|---|---|---:|
| id | string | 是 |
| label | string | 是 |
| type | enum | 是 |
| data | object | 否 |

当前节点 type 枚举：

- satellite
- ground-station
- data-center

边字段：

| 字段 | 类型 | 必须 |
|---|---|---:|
| id | string | 是 |
| source | string | 是 |
| target | string | 是 |
| label | string | 否 |
| type | string | 否 |
| directed | boolean | 否 |

约束：

- edge.source 和 edge.target 必须引用 nodes 中存在的 ID。
- 所有 node ID 在同一图内唯一。
- 所有 edge ID 在同一图内唯一。
- 节点/边关系语义必须明确。
- 节点业务属性放在 data，不得把 G6 私有内部对象格式作为业务主契约。
- 当前 Harness graph-view 通过 `{ nodes, edges }` 作为 data 绑定。

### 8.7 get_simulation_scenario_defaults

**用途：** 提供前端仿真初始时间窗和默认播放参数，不负责驱动播放。

输入：

```json
{
  "scenarioId": "default"
}
```

输出：

```json
{
  "scenarioId": "default",
  "startTime": 1796630400000,
  "endTime": 1796644800000,
  "defaultPlaybackSpeed": 1,
  "satelliteIds": ["SAT-001", "SAT-002"],
  "notes": "默认仿真场景",
  "dataKind": "static_reference"
}
```

字段：

| 字段 | 类型 | 单位 | 约束 |
|---|---|---|---|
| scenarioId | string | - | 场景唯一 ID |
| startTime | number | Unix epoch ms | 起始时间 |
| endTime | number | Unix epoch ms | 结束时间，必须大于 startTime |
| defaultPlaybackSpeed | number | 倍 | 必须为正数 |
| satelliteIds | string[] | - | 参与仿真的卫星 ID |
| notes | string | - | 说明 |
| dataKind | string | - | 数据性质 |

仿真当前时间、是否播放和播放倍速属于 Harness 客户端运行状态，由 Actions 和 simulationState 管理。MCP 仅提供初始化默认值和业务数据，不得自行循环修改前端时钟。

### 8.8 get_data_source_catalog

**用途：** 返回 Data Source Catalog。该工具不是业务数据查询工具，不得与 Registry Snapshot 混淆。

输出必须符合第 6 节结构，并准确描述 get_registry_snapshot 实际返回的 Registry 字段与路径。

---

## 9. 控件与 DataSource 绑定契约

以下是当前 Harness Component Manifest 中真实存在的主要数据控件和对应数据形状。控件 props、events 的完整定义以仓库 `shared/manifests/componentCatalog.ts` 为准；本节只规定数据团队必须提供的输入形状。

### 9.1 metric-card

控件数据输入为单个 number 或 string。业务数值必须优先使用 number。

标准绑定：

```json
{
  "componentRole": "metric-card",
  "sourceId": "satelliteOverview",
  "path": "total"
}
```

可绑定字段：

- satelliteOverview.total
- satelliteOverview.normal
- satelliteOverview.abnormal
- satelliteOverview.coverage

控件的 title、unit、status 属于 UI 属性；数据团队提供真实单位定义，Harness 负责展示单位。

### 9.2 bar-chart

控件输入为对象数组，必须通过 categoryField/valueField 指定分类和数值字段。

标准数据：

```json
{
  "rows": [
    { "category": "通信卫星", "count": 40 },
    { "category": "遥感卫星", "count": 55 }
  ]
}
```

绑定：

```json
{
  "data": {
    "source": "satelliteTypeStats",
    "path": "rows"
  }
}
```

Manifest 属性：

- categoryField = category
- valueField = count

数据团队不得直接返回 ECharts option、series 配置或组件 props。

### 9.3 pie-chart

输入与 bar-chart 相同，为对象数组。

```json
{
  "rows": [
    { "category": "通信卫星", "count": 40 },
    { "category": "遥感卫星", "count": 55 }
  ]
}
```

绑定到 `satelliteTypeStats.rows`。分类字段和数值字段必须一致、可计算。

### 9.4 line-chart

输入为按时间排序的对象数组。当前 Manifest 的 xField 默认字段为 time，series 通过 props 声明字段和系列名称。

```json
{
  "rows": [
    {
      "time": "2026-12-07T08:00:00.000Z",
      "normal": 108,
      "abnormal": 20
    },
    {
      "time": "2026-12-07T09:00:00.000Z",
      "normal": 112,
      "abnormal": 16
    }
  ]
}
```

绑定到 `satelliteTrend.rows`。

series 配置示例：

```json
[
  { "field": "normal", "name": "正常卫星" },
  { "field": "abnormal", "name": "异常卫星" }
]
```

数据团队必须保证：

- time 格式统一。
- 时间升序。
- 同一时间桶的各指标口径一致。
- 缺失值规则明确。
- 采样间隔明确。

### 9.5 data-table

输入为行对象数组。

```json
{
  "rows": [
    {
      "id": "SAT-001",
      "name": "卫星A",
      "type": "通信卫星",
      "status": "active",
      "displayStatus": "正常"
    }
  ]
}
```

标准绑定路径为 `satelliteView.filteredSatellites`（客户端筛选后的视图），或在不需要客户端筛选的场景下绑定 `satelliteInventory.rows`。

约束：

- 每一行必须有稳定唯一主键，默认字段为 id。
- 行结构应同构。
- 字段用于 columns 配置，不要求数据团队返回 columns。
- 点击行事件由 Harness 处理，MCP 不负责写入 uiState。
- 数据团队返回的 displayStatus 是展示辅助字段；status 是规范枚举，二者不得混为一谈。

### 9.6 map-2d

当前 Manifest 支持的业务数据 props：

| prop | 数据形状 | 推荐绑定 |
|---|---|---|
| geojson | GeoJSON FeatureCollection | satelliteMapData.featureCollection |
| tracks | GeoJSON FeatureCollection | satelliteMapData.trackCollection |
| regions | GeoJSON FeatureCollection | satelliteMapData.regionCollection |
| selectedFeatureId | string / null | uiState.selectedSatelliteId |
| selectedRegionId | string / null | uiState.selectedRegionId |

地图数据来自 MCP；地图选中状态来自 Harness uiState。

绑定示例：

```json
{
  "geojson": {
    "source": "satelliteMapData",
    "path": "featureCollection"
  },
  "tracks": {
    "source": "satelliteMapData",
    "path": "trackCollection"
  },
  "regions": {
    "source": "satelliteMapData",
    "path": "regionCollection"
  },
  "selectedFeatureId": {
    "source": "uiState",
    "path": "selectedSatelliteId"
  }
}
```

数据团队只负责业务 GeoJSON。是否显示标签、图层显隐、地图中心、缩放、配色等属于 Harness 组件属性。

### 9.7 graph-view

输入为对象：

```json
{
  "nodes": [],
  "edges": []
}
```

绑定示例：

```json
{
  "data": {
    "source": "satelliteTopologyGraph",
    "path": "graph"
  }
}
```

若 Registry 直接存储 nodes / edges，则 Harness Adapter 必须将二者组装成 `graph: { nodes, edges }`，或者绑定到平台已支持的等价对象。数据提供团队不得在同一环境同时混用不同图结构。

### 9.8 simulation-timeline / time-slider

时间轴绑定的状态字段来自 Harness simulationState：

- startTime
- endTime
- currentTime
- isPlaying
- playbackSpeed

这些字段均为运行时状态。MCP 仅提供 `simulationScenarioDefaults` 作为初始值。

时间轴播放、暂停、拖动、倍速和重置事件由 Harness Actions 处理，不属于数据查询 Tool 的职责。

---

## 10. Data Source ID 与 Tool 映射

以下表格定义当前 Harness 平台的逻辑数据源与 MCP Tool 之间的关系。

| Harness DataSource ID | 主要字段路径 | 来源 Tool / 组装方式 | 消费控件 |
|---|---|---|---|
| satelliteOverview | total / normal / abnormal / coverage | get_registry_snapshot.satelliteOverview 或 fleet summary | metric-card |
| satelliteTypeStats | rows[].category / rows[].count | get_registry_snapshot.satelliteTypeStats 或 fleet summary | bar-chart / pie-chart |
| satelliteTrend | rows[].time / normal / abnormal | get_registry_snapshot.satelliteTrend 或 fleet summary | line-chart |
| satelliteInventory | rows[] | get_registry_snapshot.satelliteInventory 或 get_satellite_list | data-table / detail 联动 |
| satelliteMapData | featureCollection / trackCollection / regionCollection | get_registry_snapshot.satelliteMapData 或 get_satellite_map_bundle | map-2d |
| satelliteTopologyGraph | nodes / edges / graph | get_registry_snapshot.satelliteTopologyGraph 或 get_satellite_topology_graph | graph-view |
| simulationScenarioDefaults | startTime / endTime / defaultPlaybackSpeed / satelliteIds | get_registry_snapshot.simulationScenarioDefaults 或 get_simulation_scenario_defaults | 初始化 simulationState |

### 10.1 一个 Tool 与多个控件

一个 DataSource 可以被多个控件重复绑定。例如：

- satelliteTypeStats.rows 同时提供柱状图和饼图。
- satelliteTrend.rows 提供折线图。
- satelliteOverview.total、normal、abnormal、coverage 可分别提供多个指标卡。

数据团队不需要为每个控件重复开发相同查询。

### 10.2 一个 Tool 与多个 DataSource

`get_registry_snapshot` 一次返回多个逻辑 DataSource。Harness 根据固定 Registry 字段拆分并 hydrate，Agent 再通过 Data Source Catalog 看到各 source 的字段路径。

### 10.3 禁止 Source 混淆

以下 ID 当前属于客户端派生状态或历史禁止别名，不得由 MCP 当成服务端业务 source 写入：

- satelliteList
- satelliteTypeDistribution
- satelliteFuelData
- satelliteAlarmData
- satelliteView（整体是派生视图，不是独立 MCP 数据源）
- uiState
- simulationState
- simulationMapView
- mapLayerState

历史别名是否恢复必须由 Harness 平台团队发布新版本，不得由数据团队自行添加。

---

## 11. 查询参数规范

### 11.1 参数命名

- 统一 camelCase。
- 字段语义必须稳定。
- 参数类型必须与 inputSchema 一致。
- 参数值域必须写明。
- 缺省值必须明确。
- 不支持的参数不得静默忽略；除明确声明为保留参数外，必须返回参数错误。

### 11.2 时间范围

新建时间查询 Tool 必须统一采用：

```json
{
  "startTime": "2026-12-07T00:00:00.000Z",
  "endTime": "2026-12-07T12:00:00.000Z",
  "interval": "5m"
}
```

其中 startTime、endTime 为 UTC ISO 8601；interval 必须由 Tool inputSchema 声明支持的枚举或格式。

startTime 必须早于 endTime。最大时间跨度必须由服务端限制并在 description 中说明。

### 11.3 过滤条件

过滤参数必须说明：

- 精确匹配或模糊匹配。
- 是否区分大小写。
- 是否支持多值。
- 多个参数组合时采用 AND 还是 OR。
- 未知枚举如何处理。

当前 get_satellite_list 的 country/type 为不区分大小写的子串匹配，status 为精确枚举匹配。

### 11.4 分页

当前 get_satellite_list 使用 limit 方式，默认 20、最大 100，返回 total、returned、items；当前没有完整 cursor 分页机制。

需要支持完整数据集分页的 Tool，其输出统一使用：

```json
{
  "items": [],
  "page": {
    "limit": 50,
    "nextCursor": "opaque-cursor-or-null",
    "hasMore": true,
    "total": 128
  }
}
```

约束：

- nextCursor 是不透明字符串，调用方不得解析。
- 最后一页 nextCursor 为 null、hasMore 为 false。
- total 若无法准确计算，应允许按契约声明省略，不能返回虚假总量。
- limit 必须有服务端最大值。
- 同一分页会话的数据排序必须稳定。

新增分页结构必须同步升级 Harness Adapter，不能直接替换当前 `total/returned/items` 而不做兼容。

---

## 12. 数据刷新与状态更新

### 12.1 当前刷新机制

当前 Harness 的数据链路是：

1. 浏览器调用 Harness 服务端 `POST /api/data/refresh`。
2. 服务端创建当前配置的 DataProvider。
3. MCP Provider 调用 `tools/list` 发现工具。
4. 优先调用 `get_registry_snapshot`。
5. MCP 结果优先读取 structuredContent，再兼容 JSON 文本。
6. 标准化结果为 SatelliteRegistrySnapshot。
7. hydrate 到已有 DataSource Registry。
8. BindingEngine 向 SchemaRenderer / ReportRenderer 传递最新数据。
9. 已生成页面随 Registry 数据变化而刷新。

**数据刷新不触发 Agent，不重新生成 UI Schema。**

### 12.2 当前全量刷新 Tool 选择

`get_registry_snapshot` 存在且返回有效结果时，Harness 优先使用该整包快照。

如果 Server 不提供该工具，当前 Provider 会尝试：

1. get_satellite_list（必须有或使用 registry snapshot）；
2. get_satellite_fleet_summary（可选）；
3. get_satellite_metrics（可选）；
4. get_satellite_map_bundle（可选）；
5. get_satellite_topology_graph（可选）；
6. get_simulation_scenario_defaults（可选）。

因此生产 MCP Server 必须提供完整一致的 Registry Snapshot，或与 Adapter 约定的独立 Tool 组合。仅提供一个单星详情 Tool 不能满足完整页面刷新。

### 12.3 刷新一致性

同一份 Registry Snapshot 中的 overview、typeStats、trend、inventory、map 和 graph 必须尽可能使用同一个统计截止时间或数据版本。

若多个业务服务无法做到同一事务快照，必须在 meta 中说明每个数据分组的时间戳/版本，不能让调用方误认为所有对象是完全同一时刻。

### 12.4 刷新幂等性

相同查询参数的重复调用 MUST 返回语义一致的结果，除非源数据发生变化。

服务端不得把一次查询当成写操作，不得因为调用 Tool 改变业务状态。

### 12.5 实时推送

当前 Harness MCP Provider 使用 tools/call 查询并 hydrate 快照，不会因为 MCP Tool 存在就自动持续推送。

实时场景如需持续更新，必须另行定义数据通知/订阅或 WebSocket/SSE 协议，包括：

- 订阅对象/过滤范围。
- 事件 ID。
- 事件时间。
- 数据版本。
- 全量快照与增量事件关系。
- 断线重连。
- 重复消息处理。
- 顺序与补偿机制。
- 取消订阅。

未完成上述协议前，生产接入采用明确的快照刷新机制，不得假设 MCP tools/call 自动具有实时推送能力。

---

## 13. 错误处理规范

### 13.1 MCP 协议层错误

包括：

- initialize 失败。
- tools/list 失败。
- Tool 不存在。
- tools/call 超时。
- 子进程意外退出。
- MCP JSON-RPC 协议错误。

这些错误由 MCP Client/Provider 处理，不能转化为正常业务数据。

### 13.2 业务错误码

所有 Tool 使用以下统一错误码语义：

| 错误码 | 含义 | 是否可重试 |
|---|---|---|
| INVALID_ARGUMENT | 参数格式、类型或值域错误 | 否，修改参数后重试 |
| UNAUTHENTICATED | 未认证 | 否，完成认证后重试 |
| PERMISSION_DENIED | 已认证但无权限 | 否 |
| NOT_FOUND | 指定业务对象不存在 | 否 |
| DATA_UNAVAILABLE | 数据暂不可用 | 是，按退避策略 |
| TIMEOUT | 查询超过时限 | 是 |
| RATE_LIMITED | 超过调用频率 | 是，遵循限流窗口 |
| INTERNAL_ERROR | 服务端内部异常 | 视情况 |
| VERSION_UNSUPPORTED | 不支持指定契约版本 | 否，升级客户端或服务端 |

失败 Tool 必须设置 `isError: true`。

错误正文至少包含：

- code
- message
- requestId（可追踪时）
- retryable

示例：

```json
{
  "code": "NOT_FOUND",
  "message": "Satellite not found",
  "requestId": "req-20261207-001",
  "retryable": false
}
```

当前 Harness 对 MCP isError 会抛出错误；不要在成功的 structuredContent 中返回 `{ success: false }` 伪装成功，除非该 Tool 本身定义的是业务状态查询。

### 13.3 空结果

查询成功但无记录时返回合法空结构：

```json
{
  "total": 0,
  "returned": 0,
  "items": []
}
```

空结果不是异常。数据团队不得为避免空数组而返回虚构记录。

---

## 14. 性能与资源约束

所有 Tool 必须遵循：

1. 对输入参数执行最大范围和最大条数限制。
2. 对高成本查询设置服务端超时。
3. 不返回没有业务需要的超大字段。
4. 地图轨迹必须支持按卫星和时间范围裁剪。
5. 列表查询必须限制单次返回量。
6. 聚合统计优先由服务端计算，不要求 Agent 拉取大量明细自行统计。
7. 同一请求的重复计算可按业务规则缓存，但必须说明缓存有效期。
8. 缓存返回仍必须提供真实 dataTimestamp。
9. 服务端日志不得记录密钥、完整鉴权头或敏感业务字段。
10. STDIO 模式下所有诊断日志写 stderr。

Harness 当前单次 MCP 调用超时默认 15000ms，可由 `MCP_TIMEOUT_MS` 配置。数据团队接口必须在该时限内返回，或双方正式调整 Harness 超时配置；不得默认无限等待。

### 14.1 数据量定义

每个 Tool 在接口说明中必须提供：

- 最大 records 数。
- 最大时间跨度。
- 最大 GeoJSON Feature 数。
- 最大坐标点数或轨迹采样数。
- 是否压缩。
- 是否支持分页或裁剪。
- 典型响应大小。

---

## 15. 权限与安全

1. MCP 凭据只允许存在于服务端配置中。
2. 禁止把 MCP 密钥写入 `VITE_*` 环境变量或浏览器代码。
3. 需要认证的 HTTP MCP 使用服务端 Header 配置。
4. stdio 的环境变量不得在日志中打印敏感值。
5. 数据团队必须按用户/租户权限过滤业务数据。
6. 不得返回调用方无权访问的记录。
7. 错误信息不得泄露数据库连接、文件绝对路径、内部令牌或堆栈。
8. Data Catalog 和 Tool Description 不得暴露密钥、账号或内部部署密码。
9. 如返回涉敏地理位置或运营信息，必须由数据团队定义访问权限和脱敏规则。
10. Harness 负责传递配置身份；具体业务授权策略由数据服务端执行并审计。

---

## 16. 契约版本管理

### 16.1 版本字段

- Data Source Catalog 使用 `version`。
- 每个 Tool 的输入/输出契约需有独立版本说明；可在 description、服务端版本信息或结果 meta 中标识。
- 当前参考 Catalog 版本为 1.0.0。

### 16.2 兼容性规则

向后兼容变更：

- 新增可选字段。
- 增加新的 Tool，不改变旧 Tool 语义。
- 增加不与现有值冲突的元信息。
- 增加新的可选查询参数。

破坏性变更：

- 删除字段。
- 修改字段类型。
- 修改单位或统计口径。
- 修改枚举现有值含义。
- 修改 source ID。
- 修改 bindable path。
- 改变对象层级或分页结构。
- 将静态样例改成实时数据但不保留 dataKind 区分。

破坏性变更必须升级主版本，提供迁移周期，并在 Harness Adapter 更新完成后再切换生产流量。

### 16.3 不允许的兼容方式

不得无限制地提供多种字段别名，例如同时返回：

`id`、`satelliteId`、`satId`、`code`、`uuid`

正式业务结构应有一个权威字段。临时别名只允许在明确迁移期出现，并注明移除版本。

---

## 17. MCP Inspector 联调验收

数据团队交付 MCP Server 后，双方按以下顺序验收。

### 17.1 服务发现

- [ ] MCP initialize 成功。
- [ ] tools/list 能列出全部已交付 Tool。
- [ ] 每个 Tool 有 title、description、inputSchema、outputSchema。
- [ ] Tool 名称与 Harness MCP_TOOL_* 配置一致。
- [ ] stdio stdout 未混入日志或普通文本。

### 17.2 逐工具调用

每个 Tool 必须验证：

- [ ] 正常参数返回成功。
- [ ] 必填参数缺失返回参数错误。
- [ ] 非法枚举返回参数错误。
- [ ] 不存在的业务 ID 返回 NOT_FOUND。
- [ ] 空查询结果返回合法空结构。
- [ ] structuredContent 与 content JSON 一致。
- [ ] structuredContent 符合 outputSchema。
- [ ] 时间、单位、字段类型符合契约。
- [ ] 真实数据和静态样例的 dataKind 标识正确。

### 17.3 Harness 集成验收

在 Harness 项目中执行：

1. 设置 `DATA_PROVIDER=mcp`。
2. 配置 `MCP_TRANSPORT=stdio`。
3. 配置 `MCP_SERVER_COMMAND`、`MCP_SERVER_ARGS`、`MCP_SERVER_CWD)。
4. 启动 Harness 服务端。
5. 访问 `GET /api/data/tools)，检查 tools/list 发现结果。
6. 访问 `GET /api/data/catalog)，检查 Data Source Catalog。
7. 调用 `POST /api/data/refresh)，检查 snapshot。
8. 访问 `GET /api/data/registry)，检查 Registry 最终值。
9. 启动页面，展示 Metric、Chart、Table、Map、Graph。
10. 修改数据源并刷新，确认已生成页面更新。
11. 检查 Network，确认数据刷新没有发起新 Agent 生成请求。
12. 检查浏览器 Console 无数据结构异常。

### 17.4 控件验收矩阵

| 控件 | 数据源 | 验收 |
|---|---|---|
| metric-card | satelliteOverview | 数值正确、单位/比例正确 |
| bar-chart | satelliteTypeStats.rows | 分类与数值正确 |
| pie-chart | satelliteTypeStats.rows | 分类占比正确 |
| line-chart | satelliteTrend.rows | 时间顺序与多系列正确 |
| data-table | satelliteInventory.rows / satelliteView.filteredSatellites | 行唯一键、字段和数量正确 |
| map-2d | satelliteMapData.* | 点位、轨迹、区域位置正确 |
| graph-view | satelliteTopologyGraph | nodes/edges 关联正确 |
| simulation-timeline | simulationState | 初始化时间范围正确，播放由前端 Action 驱动 |

### 17.5 故障验收

- [ ] MCP Server 退出时 Harness 明确报错。
- [ ] MCP 超时有明确错误，不出现无限等待。
- [ ] 未启用 Mock fallback 时 MCP 失败不得静默返回 Mock。
- [ ] 只有显式设置 `MCP_FALLBACK_TO_MOCK=1` 才允许降级，响应元信息必须标记 `degraded: true`。
- [ ] 数据字段不匹配时 Adapter 报出可定位错误。
- [ ] 修复数据结构后不需要修改 UI Schema（除非业务数据语义本身改变）。

---

## 18. 当前参考实现与正式生产数据的区别

本节是接口双方必须注意的现状声明。

当前 `harness_mcp_server` 仓库是独立 TypeScript MCP Server，使用 stdio；它读取本地打包 JSON 或 `SATELLITE_DATA_PATH) 指定文件，不是直接访问外部生产数据库的网络服务。

当前 README 声明：

- `get_satellite_list` 从进程启动时加载的本地目录读取数据，不发起外网 HTTP 请求。
- 默认卫星目录是静态参考资料。
- `get_satellite_metrics` 为静态示例遥测，`dataKind` 为 `static_illustrative_sample`。
- `get_satellite_fleet_summary`、`get_satellite_map_bundle)、`get_satellite_topology_graph)、`get_registry_snapshot) 等当前也属于 Demo 静态数据聚合。
- 数据目录可以通过 `SATELLITE_DATA_PATH) 替换，但结构必须符合服务端 Zod Schema。

因此，生产数据团队接入时必须：

1. 保留 Tool 的业务语义和已约定的结构。
2. 将静态示例值替换为真实业务数据。
3. 将 dataKind 改为真实数据性质。
4. 更新数据时间、来源和统计口径。
5. 不得仅修改 dataKind 声明却继续返回静态假数据。
6. 保证输出满足相同 outputSchema。
7. 对真实数据无法提供的字段按空值规则处理，不得伪造。

---

## 19. 当前仓库实现对应关系

以下文件是本规范的代码依据。接口调整应同时检查这些位置。

### 19.1 Harness Dynamic UI Schema Platform

| 文件 | 作用 |
|---|---|
| `server/providers/mcp/mcpDataProvider.ts` | MCP 工具发现、调用、Registry Snapshot 加载 |
| `server/providers/mcp/parseMcpToolResult.ts` | structuredContent / content JSON 提取与标准化 |
| `server/providers/providerConfig.ts` | MCP transport、Tool 名称映射、超时、Provider 配置 |
| `server/dataSourceManifest.ts` | Harness Data Source Manifest |
| `shared/data/satelliteProviderTypes.ts` | Provider 与 Registry 业务数据类型 |
| `shared/manifests/componentCatalog.ts` | 组件 props、bindings、events 和样例 |
| `shared/agent/buildStaticDataSourceCatalog.ts` | 静态 Data Source Catalog 构建 |
| `src/runtime` | BindingEngine、SchemaRenderer 等运行时 |

### 19.2 harness_mcp_server

| 文件 | 作用 |
|---|---|
| `src/server.ts` | MCP Server 与 Tool 注册 |
| `src/tools/getSatelliteList.ts` | 卫星列表 Tool |
| `src/tools/getSatelliteDetail.ts` | 卫星详情 Tool |
| `src/tools/getSatelliteMetrics.ts` | 单星指标 Tool |
| `src/tools/registryTools.ts` | Catalog、Registry、Map、Graph、Summary、Simulation 工具 |
| `src/tools/schemas.ts` | 卫星相关 Tool 输入/输出 Zod Schema |
| `src/tools/registrySchemas.ts` | Registry 系列 Tool Schema |
| `src/catalog/dataSourceManifest.ts` | Data Source Catalog 定义 |
| `src/types/satellite.ts` | 卫星业务对象类型 |
| `src/types/registry.ts` | Registry、Catalog、Graph 类型 |
| `src/services/satelliteService.ts` | 卫星目录查询和静态指标构造 |
| `src/services/registryDataService.ts` | Registry/Map/Graph 数据组装 |
| `src/validation/catalogSchema.ts` | 静态目录 Zod 校验 |

---

## 20. 数据团队交付清单

每次正式交付必须包含：

### A. MCP 服务

- [ ] MCP Server 源码/部署包。
- [ ] 启动方式与传输方式。
- [ ] tools/list 输出。
- [ ] 所有 Tool 的 inputSchema。
- [ ] 所有 Tool 的 outputSchema。
- [ ] 权限及环境配置说明。

### B. 数据契约

- [ ] Data Source Catalog JSON。
- [ ] 每个 Tool 的请求示例。
- [ ] 每个 Tool 的成功响应示例。
- [ ] 每个 Tool 的错误响应示例。
- [ ] 字段字典。
- [ ] 枚举值清单。
- [ ] 单位与计算口径说明。
- [ ] 时间和时区说明。
- [ ] 数据性质与刷新频率说明。
- [ ] 分页/过滤/排序说明。

### C. 测试数据

- [ ] 正常数据集。
- [ ] 空数据集。
- [ ] 边界值数据集。
- [ ] 多记录数据集。
- [ ] 时间序列数据集。
- [ ] 地图点/轨迹/区域数据集。
- [ ] 节点与边关系数据集。

### D. 联调结果

- [ ] Inspector 工具发现截图或日志。
- [ ] 各 Tool 正常调用结果。
- [ ] Harness /api/data/tools 结果。
- [ ] Harness /api/data/catalog 结果。
- [ ] Harness /api/data/refresh 结果。
- [ ] Registry hydrate 结果。
- [ ] 控件真实渲染结果。
- [ ] 错误与超时测试结果。

---

## 21. 双方正式验收标准

只有以下条件全部满足，数据接口才可认定为完成接入：

1. MCP Server 能稳定启动并完成 MCP 握手。
2. 所有约定 Tool 能通过 tools/list 发现。
3. Tool 输入输出结构符合本规范。
4. Data Source Catalog 中的 source ID 和字段路径与 Registry Snapshot 完全一致。
5. 每个字段类型、单位、枚举和时间口径明确。
6. 真实生产数据不会被错误标记成 static sample，静态 sample 也不会伪装成 live。
7. Registry Snapshot 可被 Harness 成功解析并 hydrate。
8. Metric、Chart、Table、Map、Graph 控件均能使用对应数据。
9. 刷新数据能够更新已生成页面，而不重新发起 Agent 请求。
10. 空数据、业务错误、MCP 错误、超时和权限失败均有明确行为。
11. 版本兼容与变更流程明确。
12. 测试与交付材料完整。

---

## 附录 A：最小联调样例

以下 JSON 可作为 MCP Server 接入 Harness 的最小完整快照样例。数据仅为结构演示，不能当作真实业务值。

```json
{
  "satelliteOverview": {
    "total": 2,
    "normal": 1,
    "abnormal": 1,
    "coverage": 50
  },
  "satelliteTypeStats": {
    "rows": [
      { "category": "通信卫星", "count": 1 },
      { "category": "遥感卫星", "count": 1 }
    ]
  },
  "satelliteTrend": {
    "rows": [
      {
        "time": "2026-12-07T09:00:00.000Z",
        "normal": 1,
        "abnormal": 1
      },
      {
        "time": "2026-12-07T10:00:00.000Z",
        "normal": 1,
        "abnormal": 1
      }
    ]
  },
  "satelliteInventory": {
    "rows": [
      {
        "id": "SAT-001",
        "name": "卫星A",
        "type": "通信卫星",
        "status": "active",
        "displayStatus": "正常"
      },
      {
        "id": "SAT-002",
        "name": "卫星B",
        "type": "遥感卫星",
        "status": "inactive",
        "displayStatus": "异常"
      }
    ]
  },
  "satelliteMapData": {
    "featureCollection": {
      "type": "FeatureCollection",
      "features": [
        {
          "type": "Feature",
          "id": "SAT-001",
          "geometry": {
            "type": "Point",
            "coordinates": [116.397, 39.908]
          },
          "properties": {
            "id": "SAT-001",
            "name": "卫星A",
            "kind": "satellite",
            "status": "active"
          }
        }
      ]
    },
    "trackCollection": {
      "type": "FeatureCollection",
      "features": []
    },
    "regionCollection": {
      "type": "FeatureCollection",
      "features": []
    }
  },
  "satelliteTopologyGraph": {
    "nodes": [
      {
        "id": "SAT-001",
        "label": "卫星A",
        "type": "satellite"
      },
      {
        "id": "GS-001",
        "label": "地面站A",
        "type": "ground-station"
      }
    ],
    "edges": [
      {
        "id": "LINK-001",
        "source": "SAT-001",
        "target": "GS-001",
        "label": "接收链路",
        "type": "downlink",
        "directed": true
      }
    ]
  },
  "simulationScenarioDefaults": {
    "scenarioId": "default",
    "startTime": 1796630400000,
    "endTime": 1796644800000,
    "defaultPlaybackSpeed": 1,
    "satelliteIds": ["SAT-001"]
  },
  "dataKind": "static_illustrative_sample",
  "generatedAt": "2026-12-07T10:00:00.000Z"
}
```

## 附录 B：官方仓库

- Harness Dynamic UI Schema Platform：  
  https://github.com/zhq092012/Harness_DynamicUISchema_Platform
- 自建 Harness MCP Server：  
  https://github.com/zhq092012/harness_mcp_server

**规范结束**
