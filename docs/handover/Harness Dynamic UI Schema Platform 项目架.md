# Harness Dynamic UI Schema Platform 项目架构与代码分析

> 文档版本：1.0  
> 分析日期：2026-12-08  
> 仓库：https://github.com/zhq092012/Harness_DynamicUISchema_Platform  
> 分析分支：master  
> 本次读取的 Git Tree Commit：`59b4db73d49d7f2575b79fb2aabe6d368ecf76ab`  
> 项目语言：TypeScript、Vue 3  
> 前端构建：Vite  
> 服务端：Express  
> Schema 校验：Zod  
> Agent 平台：Harness

---

# 目录

1. 项目定位与目标
2. 当前代码基线
3. 项目技术架构
4. 完整目录结构
5. 系统核心模块分析
6. Agent 请求处理流程
7. UI Schema 生成与渲染流程
8. 数据源与 MCP 数据链路
9. ReportDocument 报告生成流程
10. Schema 增量修改与 Repair
11. 地图、图表与卫星仿真能力
12. 主题、布局与预览系统
13. 服务端 API 与代理架构
14. 测试体系
15. 当前架构优势
16. 潜在问题与风险
17. 系统能力成熟度分析
18. 推荐的后续演进路线
19. 总结

---

# 1. 项目定位与目标

## 1.1 项目是什么

Harness Dynamic UI Schema Platform 是一个基于 Harness Agent、UI Schema、组件 Manifest 和确定性 Renderer 构建的动态界面生成平台。

它不是简单的 AI 页面生成器，也不是让模型直接编写 Vue、HTML 或 CSS 的自由生成系统。

其核心思想是：

> AI 负责理解业务需求和规划界面，Schema 负责表达页面结构，Manifest 负责约束组件能力，Runtime 负责确定性渲染与交互执行。

整体形成：

自然语言 → Agent → Schema → Validator → Runtime → UI

这种模式将 AI 的生成能力与传统前端工程的确定性执行结合起来。

## 1.2 当前业务验证场景

当前项目以卫星态势监控作为主要业务验证场景，同时希望底层能力能够复用于一般业务系统。

主要能力包括：

- 指标卡、图表、数据表格等动态组件。
- 地图与卫星态势展示。
- 图谱与关系展示。
- 数据源绑定与实时刷新。
- AI 自动生成页面 Schema。
- 页面增量修改与修复。
- 业务报告生成。
- MCP 外部数据源接入。
- 页面布局与主题管理。

## 1.3 核心架构原则

当前项目已形成几个比较明确的原则：

1. 不让 Agent 自由生成任意 Vue 页面。
2. 组件类型与能力必须来自 Registry/Manifest。
3. 页面生成与业务数据刷新分离。
4. Schema 生成与 Schema 渲染分离。
5. UI Schema 与 ReportDocument 两种产物独立。
6. 数据更新不应触发新一轮 Agent 对话。
7. 业务规则、权限、校验和渲染尽量由确定性系统执行。

---

# 2. 当前代码基线

## 2.1 仓库元数据

| 项目 | 当前信息 |
|---|---|
| Owner | zhq092012 |
| Repository | Harness_DynamicUISchema_Platform |
| 默认分支 | master |
| 仓库可见性 | Public |
| Git Tree SHA | 59b4db73d49d7f2575b79fb2aabe6d368ecf76ab |
| 项目类型 | Vue + TypeScript + Express |
| 构建工具 | Vite |
| 包管理锁文件 | package-lock.json |

注意：

Git Tree SHA 是本次读取到的树对象标识。严格的最新提交时间与提交历史还应通过 GitHub commits API 再核验。

## 2.2 技术栈

| 技术 | 用途 |
|---|---|
| Vue 3 | 前端 UI 与组件系统 |
| TypeScript | 类型系统 |
| Vite | 开发与构建 |
| Express | 服务端代理及业务 API |
| Zod | Schema 结构与语义校验 |
| Element Plus | 基础 UI 组件 |
| ECharts | 图表渲染 |
| MapLibre GL JS | 地图渲染 |
| AntV G6 | 图关系展示 |
| Turf | 地理空间数据处理 |
| MCP SDK | 外部 MCP Server 接入 |
| tsx | TypeScript 服务端运行及测试 |

## 2.3 package.json 脚本

当前项目定义：

```json
{
  "dev": "vite",
  "build": "vue-tsc -b && vite build",
  "preview": "vite preview",
  "server": "tsx server/index.ts",
  "test": "tsx --test ..."
}
```

构建流程：

TypeScript 类型检查 → Vite 构建

测试采用 Node 内置测试机制，通过 tsx 执行 TypeScript 测试文件。

本次未实际运行 `npm test` 或 `npm run build`，因此不宣称构建或测试通过。

---

# 3. 项目整体架构

## 3.1 系统分层

```text
┌─────────────────────────────────────────────────────────┐
│                    用户交互层                           │
│                                                         │
│ Vue App / Chat / Mode Selector / Preview / Workspace    │
└────────────────────────┬────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────┐
│                    Agent 接入层                          │
│                                                         │
│ Agent Client / HTTP Adapter / Harness Proxy             │
│ Generation Mode / Goal Composition / Artifact Extract   │
└────────────────────────┬────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────┐
│                  Harness Agent 平台                      │
│                                                         │
│ LLM / Tool / Skill / Agent Conversation                │
└────────────────────────┬────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────┐
│                   产物协议层                              │
│                                                         │
│ UI Schema                 ReportDocument                │
│ Schema Validator          Report Validator              │
│ Schema Repair             Report Commit                 │
└────────────────────────┬────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────┐
│                    Runtime 层                            │
│                                                         │
│ SchemaRenderer / ReportRenderer                         │
│ BindingEngine / EventEngine / ActionRegistry            │
│ LayoutEngine / Registry                                 │
└────────────────────────┬────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────┐
│                    组件展示层                              │
│                                                         │
│ MetricCard / Charts / Map / Graph / Table / Timeline    │
└─────────────────────────────────────────────────────────┘
```

数据链路独立于 Agent：

```text
业务数据源
    │
    ├── Mock Provider
    │
    └── MCP Provider
            │
            ▼
      Express Data API
            │
            ▼
  Registry Snapshot Hydration
            │
            ▼
    Reactive Data Registry
            │
            ▼
       BindingEngine
            │
            ▼
     Component Renderer
            │
            ▼
       页面响应更新
```

这意味着：

Agent 生成的是页面定义，而不是持续参与页面每一次数据更新。

---

# 4. 项目目录结构

根据当前 master 分支递归 Git Tree，仓库包含 264 个路径项。

## 4.1 根目录

```text
Harness_DynamicUISchema_Platform/
├── .cursor/
│   └── rules/
├── .env
├── .env.example
├── .gitignore
├── README.md
├── package.json
├── package-lock.json
├── tsconfig.json
├── tsconfig.node.json
├── vite.config.ts
├── index.html
├── dist/
├── docs/
├── scripts/
├── shared/
├── server/
├── src/
└── tests/
```

## 4.2 src 目录

```text
src/
├── App.vue
├── main.ts
│
├── agent/
│   ├── artifacts.ts
│   ├── artifactNormalize.ts
│   ├── createAgentClient.ts
│   ├── generationMode.ts
│   ├── httpAgentAdapter.ts
│   ├── httpTransport.ts
│   ├── extractAgentArtifact.ts
│   ├── extractUiSchemaText.ts
│   ├── resolveHarnessArtifactText.ts
│   ├── sessionSchemaStore.ts
│   ├── schemaText.ts
│   ├── conversationId.ts
│   ├── harnessChatEnvelope.ts
│   ├── harnessMessageTurn.ts
│   ├── harnessResponseDiagnostics.ts
│   └── ...
│
├── components/
│   ├── preview/
│   ├── MetricCard.vue
│   ├── BarChart.vue
│   ├── PieChart.vue
│   ├── LineChart.vue
│   ├── DataTable.vue
│   ├── Map2D.vue
│   ├── GraphView.vue
│   ├── SimulationTimeline.vue
│   ├── HarnessSessionsPanel.vue
│   ├── AppWorkspaceLeftRail.vue
│   ├── AppWorkspaceRightRail.vue
│   └── ...
│
├── composables/
│   ├── useTheme.ts
│   └── useFullscreenPanel.ts
│
├── data/
│   ├── dataSources.ts
│   ├── dataServiceClient.ts
│   ├── hydrateRegistry.ts
│   ├── mockData.ts
│   ├── mockChartTable.ts
│   └── simulationState.ts
│
├── harness/
│   ├── agents/
│   ├── skills/
│   └── tools/
│
├── manifests/
│   ├── actionCatalog.ts
│   ├── componentCatalog.ts
│   ├── dataSourceCatalog.ts
│   └── types.ts
│
├── registry/
│   ├── index.ts
│   └── fullWidthComponentTypes.ts
│
├── runtime/
│   ├── SchemaRenderer.vue
│   ├── SchemaComponentInstance.vue
│   ├── ReportRenderer.vue
│   ├── BindingEngine.ts
│   ├── EventEngine.ts
│   ├── ActionRegistry.ts
│   ├── layoutEngine.ts
│   ├── layoutValidation.ts
│   ├── readDataPath.ts
│   └── reportRenderUtils.ts
│
├── schema/
│   ├── uiSchema.ts
│   ├── layoutSchema.ts
│   ├── normalizeAgentSchema.ts
│   ├── schemaValidator.ts
│   ├── schemaDiagnostics.ts
│   ├── schemaDiff.ts
│   ├── schemaIncrementalCommit.ts
│   ├── schemaIncrementalSemantics.ts
│   ├── schemaRepairEngine.ts
│   ├── schemaOperation.ts
│   ├── schemaOperationApply.ts
│   ├── schemaIntent.ts
│   ├── reportSchema.ts
│   ├── reportValidator.ts
│   ├── reportIntent.ts
│   ├── reportRepairEngine.ts
│   └── ...
│
├── services/
│   ├── geoJsonService.ts
│   ├── mapBusinessTrackLayers.ts
│   ├── mapBusinessRegionLayers.ts
│   ├── mapBusinessPointLayers.ts
│   ├── mapWorldAdminLayers.ts
│   ├── graphViewData.ts
│   ├── graphViewG6.ts
│   ├── satelliteSimulationEngine.ts
│   └── simulationPlayback.ts
│
├── styles/
├── theme/
└── types/
```

## 4.3 server 目录

```text
server/
├── index.ts
├── loadEnv.ts
├── agentProxy.ts
├── harnessUpstream.ts
├── harnessSessionsProxy.ts
├── composeAgentGoal.ts
├── componentManifest.ts
├── actionManifest.ts
├── dataSourceManifest.ts
├── businessReportManifest.ts
├── registerDataRoutes.ts
├── offlineTiles.ts
├── worldGeo.ts
│
└── providers/
    ├── createDataProvider.ts
    ├── mockDataProvider.ts
    ├── loadRegistryWithProvider.ts
    ├── providerConfig.ts
    └── mcp/
        ├── mcpClientSession.ts
        ├── mcpDataProvider.ts
        └── parseMcpToolResult.ts
```

## 4.4 shared 目录

shared 负责前后端共享的协议、类型及部分数据契约。

重要方向包括：

- GenerationMode
- DataSource 契约
- Provider 类型
- Manifest 类型
- 数据源 Goal 提示构造
- Registry Snapshot 类型

它的作用是降低前后端各自定义相同协议导致的不一致风险。

## 4.5 tests 目录

测试覆盖：

- Schema 解析和规范化
- Schema Diff
- 增量提交
- Repair Engine
- 图表修复
- 地图轨迹和区域
- 图谱数据
- Agent Goal Composition
- Generation Mode
- ReportDocument
- MCP Provider
- 数据源 Hydration
- BindingEngine
- Layout Engine
- Theme
- Preview Shell

---

# 5. 核心模块职责

## 5.1 App.vue：前端工作台协调中心

App.vue 是当前前端的主要业务协调组件。

代码中可以确认它负责组织：

- Agent Client
- 会话与会话 Schema 状态
- 生成模式
- 页面与报告产物
- Schema 解析和校验
- Schema 增量提交
- Repair 流程
- DataSource 刷新
- MCP 状态与工具诊断
- PreviewShell
- SchemaRenderer
- ReportRenderer
- 工作区左右面板

其特点是：

App.vue 并不只是展示页面，而承担了较多工作流编排。

这是当前代码值得关注的复杂度中心。

建议后续逐步抽取：

- useAgentConversation
- useArtifactState
- useSchemaCommit
- useDataProvider
- usePreviewWorkspace

但应先确认当前实际状态与调用边界，避免仅为了拆分而制造过度抽象。

## 5.2 Agent 模块

主要文件：

- `src/agent/createAgentClient.ts`
- `src/agent/httpAgentAdapter.ts`
- `src/agent/httpTransport.ts`
- `src/agent/extractAgentArtifact.ts`
- `src/agent/artifacts.ts`
- `src/agent/sessionSchemaStore.ts`

主要职责：

1. 创建 Agent 客户端。
2. 通过 HTTP Adapter 发起请求。
3. 传递 GenerationMode。
4. 处理 Harness 对话消息。
5. 从返回结果中提取产物。
6. 判断产物类型。
7. 保存不同会话的 Schema 状态和历史。

产物类型定义：

```ts
type HarnessArtifactType =
  | "ui-schema"
  | "business-report";
```

业务模式与产物类型并不相同：

| GenerationMode | Artifact |
|---|---|
| data-dashboard | ui-schema |
| situation-dashboard | ui-schema |
| report | business-report |

两种大屏模式最终共用 UI Schema Renderer。

## 5.3 Manifest / Catalog

主要文件：

- `src/manifests/componentCatalog.ts`
- `src/manifests/actionCatalog.ts`
- `src/manifests/dataSourceCatalog.ts`
- `server/componentManifest.ts`
- `server/actionManifest.ts`
- `server/dataSourceManifest.ts`
- `server/businessReportManifest.ts`

Manifest 的关键作用：

- 定义组件类型。
- 定义组件可接受的属性。
- 描述数据绑定能力。
- 描述事件或动作。
- 让 Agent 获得可用能力信息。
- 约束 Schema 中的合法组件与资源。

核心原则：

Agent 不应自己发明组件类型和 DataSource ID。

组件 Catalog 应成为组件类型的单一可信来源。

## 5.4 Registry

Registry 是组件和数据源能力的登记、查找和组织中心。

应区分两个概念：

组件 Registry：

负责组件类型和组件能力的发现。

DataSource Registry：

负责数据源定义、状态及数据内容的运行时读取。

二者概念相关，但不是同一个运行时对象。

---

# 6. Agent 请求处理流程

## 6.1 用户输入到 Harness

整体流程：

```text
用户输入自然语言
       │
       ▼
App.vue
       │
       ├── 读取当前会话
       ├── 读取当前生成模式
       ├── 读取当前 UI Schema（页面增量修改时）
       └── 组织 Agent 请求
       │
       ▼
Agent Client
       │
       ▼
HTTP Adapter
       │
       ▼
POST /api/harness/agent/chat
       │
       ▼
server/agentProxy.ts
       │
       ├── 校验请求
       ├── 解析 conversationId
       ├── 解析 GenerationMode
       ├── 组织 Goal
       ├── 转发 Harness
       └── 读取响应
       │
       ▼
Harness Agent
       │
       ├── 理解用户意图
       ├── 选择 Skill
       ├── 查询 Tool / Manifest
       ├── 获取数据契约
       └── 生成目标产物
       │
       ▼
Agent Proxy
       │
       ▼
前端 Artifact Extractor
       │
       ▼
UI Schema / ReportDocument
```

## 6.2 服务端 Agent Proxy

核心文件：

`server/agentProxy.ts`

该文件注册：

- 创建会话
- 查询会话列表
- 查询会话详情
- Agent Chat

其中聊天代理负责：

- 读取 Harness 配置
- 获取 Agent ID
- 处理会话 ID
- 解析业务生成模式
- 组织 Goal
- 调用上游 Harness
- 读取并诊断响应
- 提取 Agent 产物

浏览器并不直接承担 Harness 访问细节。

这使平台能够集中处理上游 URL、错误状态和请求协议。

## 6.3 Goal Composition

核心文件：

`server/composeAgentGoal.ts`

它根据生成模式组合业务约束。

主要模式：

### data-dashboard

目标是生成数据中台大屏。

输出要求：

- UI Schema
- 使用合法组件
- 使用注册 DataSource
- 避免自造绑定名称
- 结合指标、趋势、分类、明细进行页面组织

### situation-dashboard

目标是生成态势监控大屏。

重点约束：

- 地图能力
- 态势组件
- 业务数据
- 轨迹和时间轴等能力按实际需求使用

不应因为用户提到卫星就默认加入轨迹。

### report

目标是生成业务报告。

要求：

- 调用报告定义工具
- 使用 business-report-design Skill
- 输出 ReportDocument
- 不输出普通 UI Schema 根对象
- 避免编造不存在的数据

## 6.4 模式路由原则

当前设计强调：

1. 用户显式选择模式优先。
2. 没有显式模式才自动识别。
3. 报告模式必须与页面增量修改上下文隔离。
4. 不得把报告任务中的 Schema 参考上下文误判成当前页面 Schema。
5. 页面模式与报告模式有不同的产物协议。

这部分是项目从单一页面生成逐渐发展成多业务模式平台的关键基础。

---

# 7. UI Schema 生成与渲染

## 7.1 UI Schema 的定位

UI Schema 是 Agent 与前端 Runtime 之间的声明式页面协议。

它描述：

- 页面标题
- 组件列表
- 组件 ID
- 组件类型
- 组件参数
- 数据绑定
- 交互事件
- 可选布局信息

它不应该包含任意 Vue 代码。

## 7.2 Schema 处理链路

```text
Agent 输出文本
      │
      ▼
extractUiSchemaText
      │
      ▼
extractAgentArtifact
      │
      ▼
artifactNormalize
      │
      ▼
parseUiSchema
      │
      ▼
Schema Validator
      │
      ├── 合法
      │     │
      │     ▼
      │   SchemaRenderer
      │
      └── 非法
            │
            ▼
       Diagnostics
            │
            ▼
        Repair Engine
            │
            ▼
       再次校验
```

## 7.3 Schema Renderer

核心文件：

`src/runtime/SchemaRenderer.vue`

其职责是：

- 接收 UI Schema
- 解析组件列表
- 使用 Registry 判断合法组件
- 解析布局
- 为组件创建运行时实例
- 将绑定后的属性传递给组件
- 处理组件渲染状态

它不应负责理解用户自然语言，也不应调用 Agent 来解释每一个组件。

## 7.4 SchemaComponentInstance

核心文件：

`src/runtime/SchemaComponentInstance.vue`

用于承载单个 Schema 组件实例。

报告中的嵌入组件也会复用现有 UI 组件能力。

## 7.5 组件注册机制

组件由 Catalog/Registry 描述并注册。

当前实际组件目录包括：

- MetricCard
- BarChart
- PieChart
- LineChart
- DataTable
- Map2D
- GraphView
- SimulationTimeline

组件能否被 Agent 正确生成，不只取决于组件是否存在。

还取决于：

- Manifest 是否暴露正确能力。
- Agent 是否能读取组件定义。
- Prompt/Skill 是否指导合理组合。
- Schema Validator 是否认可。
- Renderer 是否正确实现。
- DataSource 是否提供数据。

因此，组件“注册成功”不等于 AI 已具备稳定生成能力。

---

# 8. 数据源与 MCP 数据链路

## 8.1 当前多数据源架构

README 明确记录：

```text
Vue Browser
   │
   ▼
POST /api/data/refresh
   │
   ▼
Express
   │
   ▼
createDataProvider()
   │
   ├── MockDataProvider
   │
   └── McpDataProvider
           │
           ▼
       MCP Client
           │
           ▼
      External MCP Server
   │
   ▼
Snapshot JSON
   │
   ▼
hydrateRegistryFromSnapshot()
   │
   ▼
Reactive DataSource Registry
   │
   ▼
BindingEngine
   │
   ▼
SchemaRenderer
```

## 8.2 Provider 抽象

核心文件：

- `server/providers/createDataProvider.ts`
- `server/providers/mockDataProvider.ts`
- `server/providers/mcp/mcpDataProvider.ts`

当前支持：

- Mock
- MCP

Provider 选择由环境配置控制。

创建函数：

`createDataProvider()`

负责根据配置创建 Provider，并缓存运行时实例。

## 8.3 MCP Provider

MCP Provider 的主要职责：

1. 建立 MCP Session。
2. 执行 tools/list。
3. 检查必需工具。
4. 调用指定工具。
5. 解析工具返回结果。
6. 转换成平台统一业务数据。
7. 返回 Registry Snapshot。

它将 MCP Server 的具体输出格式与前端 Registry 解耦。

## 8.4 MCP 工具数据解析

核心文件：

`server/providers/mcp/parseMcpToolResult.ts`

README 说明解析支持：

- structuredContent
- content[].text 中的 JSON
- 多种字段别名

该适配层非常重要。

因为 MCP Server 的业务对象不一定与平台 DataSource 的运行时结构完全一致。

## 8.5 Hydration

核心文件：

`src/data/hydrateRegistry.ts`

它负责将后端 Snapshot 归一化并写入前端数据源 Registry。

数据刷新只更新业务数据，不重新生成 Schema。

这意味着一个已生成的页面可以持续响应数据变化。

## 8.6 API

当前 README 记录的接口：

| API | 作用 |
|---|---|
| GET /api/data/status | Provider 状态 |
| POST /api/data/refresh | 刷新业务数据 |
| GET /api/data/registry | 获取 Registry |
| GET /api/data/tools | MCP 工具列表 |
| GET /api/data/catalog | 数据源目录 |
| GET /api/harness/data-source-catalog | 静态 DataSource 契约 |

## 8.7 MCP 与 Harness Agent 的分工

这是当前系统架构中非常重要的设计：

Harness Agent：

负责生成 UI Schema 或 ReportDocument。

MCP Server：

负责为 Express 数据 Provider 提供业务数据。

MCP 并不是必须直接挂到 Harness Agent 的工具列表中。

平台可以通过服务端 MCP Provider 获取数据，再通过 DataSource Registry 将数据暴露给 Runtime。

该设计减少了 Agent 工具调用与前端数据更新之间的耦合。

---

# 9. ReportDocument 报告生成

## 9.1 为什么报告独立于 UI Schema

普通大屏更强调：

- 组件布局
- 指标展示
- 数据绑定
- 用户交互

报告更强调：

- 文档结构
- 章节
- 正文
- 摘要
- 关键发现
- 图表嵌入
- 结论

因此，项目选择了独立的 ReportDocument 协议。

## 9.2 报告 Schema

核心文件：

`src/schema/reportSchema.ts`

报告根对象：

```json
{
  "version": "1.0",
  "type": "business-report",
  "metadata": {
    "id": "report-001",
    "title": "卫星态势分析报告"
  },
  "sections": []
}
```

## 9.3 报告块类型

当前代码中定义：

- paragraph
- list
- callout
- metric-group
- component
- divider

其中 component 块能够嵌入已有 UI Schema 组件。

这样报告无需重新开发图表组件。

## 9.4 报告处理流程

```text
用户提出报告需求
       │
       ▼
GenerationMode = report
       │
       ▼
Agent Proxy
       │
       ▼
composeAgentGoal
       │
       ├── Report Mode Hint
       ├── Report Definition Tool
       ├── Business Report Skill
       └── Report Context
       │
       ▼
Harness Agent
       │
       ▼
ReportDocument JSON
       │
       ▼
Artifact Extraction
       │
       ▼
Report Validator
       │
       ▼
ReportDocument Commit
       │
       ▼
ReportRenderer
```

## 9.5 报告渲染

核心文件：

`src/runtime/ReportRenderer.vue`

负责：

- 标题
- 元信息
- 摘要
- 章节
- 列表
- 正文
- Callout
- 指标组
- 嵌入组件

报告与页面共享基础组件，但保持各自的文档结构和渲染逻辑。

---

# 10. Schema 增量修改与 Repair

## 10.1 为什么需要增量提交

页面生成之后，用户往往会继续提出：

- 删除某个组件
- 修改图表类型
- 添加地图
- 改变布局
- 调整某个指标
- 恢复之前组件

如果每次都重新生成完整页面，会造成：

- 原有组件丢失
- 用户修改被覆盖
- 页面结构不稳定
- Agent 生成成本增加

因此项目建立了增量修改机制。

## 10.2 核心文件

- `src/schema/schemaDiff.ts`
- `src/schema/schemaIncrementalCommit.ts`
- `src/schema/schemaIncrementalSemantics.ts`
- `src/schema/schemaOperation.ts`
- `src/schema/schemaOperationApply.ts`
- `src/schema/schemaRepairEngine.ts`
- `src/schema/schemaDiagnostics.ts`

## 10.3 增量处理概念流程

```text
当前 Schema
     │
     ▼
用户修改意图
     │
     ▼
Agent 输出新 Schema
     │
     ▼
解析与结构校验
     │
     ▼
Baseline Schema
     │
     ▼
Schema Diff
     │
     ▼
Incremental Commit
     │
     ▼
语义校验
     │
     ├── 成功 → 更新页面
     │
     └── 失败 → Repair / Diagnostics
```

## 10.4 Repair 的意义

Repair 不应该仅仅是提示词要求 Agent 再试一次。

它应包含：

- 错误诊断
- Schema 结构校验
- 组件合法性检查
- 数据绑定检查
- 布局语义检查
- 修复策略
- 再次校验
- 最终提交门禁

当前仓库已有多种图表、地图和 Schema Repair 相关模块及测试。

但必须强调：

测试文件存在不代表所有 Repair 场景都已经被验证通过。

---

# 11. 地图、图表与卫星仿真能力

## 11.1 地图

主要组件：

`src/components/Map2D.vue`

主要服务：

- geoJsonService
- mapBusinessTrackLayers
- mapBusinessRegionLayers
- mapBusinessPointLayers
- mapWorldAdminLayers

地图系统涉及：

- GeoJSON
- 点图层
- 区域图层
- 轨迹图层
- 地理边界
- 数据刷新
- 图层生命周期

## 11.2 图表

主要组件：

- BarChart
- PieChart
- LineChart

图表数据通常由 Schema bindings 提供。

图表属性由组件 Manifest 约束，而不是任由 Agent 输出任意图表配置。

## 11.3 图谱

主要模块：

- GraphView.vue
- graphViewData.ts
- graphViewG6.ts
- graphViewTheme.ts

承担图关系数据规范化、图谱渲染和主题管理。

## 11.4 卫星仿真

主要服务：

- satelliteSimulationEngine.ts
- simulationPlayback.ts

主要组件：

- SimulationTimeline.vue

用于仿真业务状态与时间播放相关能力。

地图、图表、仿真时间轴是不同业务能力，不应该被视为一个不可分割的组件。

---

# 12. 布局与预览系统

## 12.1 Layout Protocol

主要文件：

- `src/schema/layoutSchema.ts`
- `src/runtime/layoutEngine.ts`
- `src/runtime/layoutValidation.ts`
- `src/runtime/SchemaRenderer.vue`

当前布局协议以 UI Schema 1.0 兼容扩展为方向。

布局字段为可选，旧 Schema 应回退现有自动布局。

布局能力包括：

- Grid
- Columns
- Gap
- Column Span
- Row Span
- Responsive Breakpoints

## 12.2 Preview Shell

当前组件目录包含 Preview Shell。

App.vue 读取并使用 PreviewShell，将预览相关交互与实际 Renderer 组合。

预览系统需要处理：

- 预览视口尺寸
- 宽度档位
- 全屏
- 图表 resize
- 地图 resize
- 报告最大阅读宽度
- 全屏状态恢复

## 12.3 主题系统

主要文件：

- `src/composables/useTheme.ts`
- `src/theme/themeState.ts`
- `src/theme/chartTokens.ts`
- `src/theme/applyThemeToDocument.ts`
- `src/styles/theme.css`

主题系统的目标是将页面、图表和组件的颜色与视觉变量统一管理，而不是每个组件单独维护主题。

---

# 13. 服务端 API 与代理架构

## 13.1 Express 服务入口

核心文件：

`server/index.ts`

职责：

- 加载环境变量
- 初始化 Express
- 注册 CORS
- JSON Body Parser
- Health Check
- Manifest API
- Data API
- Harness Agent Proxy
- 会话代理
- 地理数据服务
- 离线瓦片服务

## 13.2 Vite 代理

核心文件：

`vite.config.ts`

开发服务端口：

5173

代理目标：

127.0.0.1:3001

主要路径：

- /api/data
- /api/harness
- /offline_tiles
- /geo

## 13.3 运行

```bash
npm install

npm run server

npm run dev
```

服务端默认端口：

3001

前端：

5173

---

# 14. 测试体系

当前测试采用：

```bash
npm test
```

构建：

```bash
npm run build
```

测试文件覆盖：

| 测试领域 | 示例 |
|---|---|
| Agent | composeAgentGoal |
| GenerationMode | generationMode |
| Schema | schemaText |
| Schema Diff | schemaDiff |
| Incremental | schemaIncrementalCommit |
| Repair | schemaRepairEngine |
| Layout | layoutEngine |
| Report | reportSchema / reportRenderer |
| MCP | mcpDataProvider / mcpParseToolResult |
| Hydration | hydrateRegistry |
| Binding | bindingEngine |
| Map | mapBusinessTrackLayers |
| Simulation | satelliteSimulationEngine |
| Theme | themeState / themeTokens |

测试存在的意义是验证关键协议和数据转换，而不是证明整个业务系统端到端运行成功。

建议将测试分为：

1. 单元测试
2. Schema 协议测试
3. Agent Mock 测试
4. Provider 集成测试
5. 浏览器 UI 测试
6. Harness 真实运行测试

---

# 15. 当前架构优势

## 15.1 AI 与 Runtime 分离

Agent 不直接控制浏览器渲染逻辑。

这让平台具有：

- 更稳定的页面结构
- 可校验的生成结果
- 更好的组件复用
- 更容易调试
- 更可控的业务边界

## 15.2 数据刷新与页面生成解耦

这是系统最值得保留的架构决策之一。

页面结构由 Schema 决定。

业务数据由 Provider 提供。

绑定机制将数据传递给组件。

因此可以做到：

页面生成一次，数据持续更新。

## 15.3 统一组件协议

图表、地图、表格和指标卡通过统一 Schema 机制表达。

这使后续新增组件不必重新设计整个 Agent 流程。

## 15.4 报告复用已有组件

ReportDocument 不重复实现图表。

它嵌入既有组件实例，避免组件资产分裂。

## 15.5 多数据源可扩展

Mock 与 MCP Provider 通过统一接口隔离。

未来可以扩展：

- REST Provider
- WebSocket Provider
- 数据库 Provider
- 企业数据 API Provider

但不应在缺乏真实需求时提前引入复杂架构。

---

# 16. 潜在问题与风险

以下是基于已读代码和架构观察提出的风险，不全部属于已经证实的缺陷。

## 16.1 App.vue 业务编排集中

App.vue 同时管理对话、产物、数据刷新、预览和 Schema 操作。

潜在影响：

- 状态耦合
- 调试困难
- 复杂度增长
- 修改容易影响多个功能

建议通过业务 composable 逐步抽取，而不是一次性重构。

## 16.2 Agent 输出稳定性

Schema 协议越复杂，Agent 输出越容易出现：

- 缺字段
- 错误组件 ID
- 错误绑定路径
- 非法布局
- 错误的产物根结构

应强化：

Manifest → Schema Validation → Diagnostics → Repair → Commit

## 16.3 Skill 装配真实性

项目拥有 Skill 文档，并不自动证明 Harness 运行时已经加载它们。

需要真实验证：

- Skill 是否注册
- Agent 是否有权限
- Skill 是否被运行时装配
- 是否被正确选择
- 是否在实际响应中产生效果

## 16.4 数据更新的响应性

必须持续验证：

Provider Snapshot → Hydration → Reactive Registry → BindingEngine → Component

其中任意环节失去响应性，都可能导致页面显示旧数据。

## 16.5 地图能力的 Schema 表达

地图不是普通图表。

轨迹、点、区域、时间轴、图层控制之间存在较强业务语义。

如果 Manifest 只描述一个宽泛的 Map 组件，Agent 可能无法稳定组合轨迹能力。

应将地图能力契约明确化。

## 16.6 Schema 与布局协议兼容

新增布局字段时必须保证旧 Schema 仍然能渲染。

尤其要避免：

- 非法 span
- 断点配置错误
- Layout Resolver 与 Renderer 规则不一致
- 增量提交绕过语义校验
- Repair 后非法布局被提交

## 16.7 MCP 失败降级

Mock 降级必须显式。

如果真实数据请求失败，却静默返回 Mock，会导致页面看似正常但实际数据错误。

当前 README 已明确强调失败不应静默降级。

## 16.8 报告数据可信度

报告生成应严格避免编造数据。

尤其是：

- 指标
- 趋势
- 统计值
- 结论
- 对比结果

缺失数据应明确表示，而不是伪造 0 或虚构数值。

---

# 17. 系统能力成熟度分析

以下为基于仓库结构与设计的主观评估，并非实际业务验收结果。

| 能力 | 当前判断 | 主要依据 |
|---|---|---|
| 动态组件渲染 | 已有基础实现 | SchemaRenderer 与组件体系 |
| Schema 校验 | 已形成较完整机制 | Zod、Validator、Diagnostics |
| 增量修改 | 已有实现框架 | Diff、Incremental Commit |
| Schema Repair | 已有实现框架 | Repair Engine 与相关测试 |
| 多模式生成 | 已有代码机制 | GenerationMode、Goal Composition |
| 报告生成 | 已形成独立协议 | ReportDocument、ReportRenderer |
| Mock/MCP 数据接入 | 已有 Provider 架构 | MCP Provider 与 Hydration |
| 地图业务能力 | 已有多个模块 | Map2D、GeoJSON、轨迹与区域服务 |
| 页面布局 | 已有协议与 Resolver | Layout Schema、Layout Engine |
| 应用级多页面生成 | 尚属后续方向 | Notion 规划 |
| 完整业务动作运行时 | 尚需进一步验证 | Action Registry 与 Manifest 已有基础 |
| 应用版本与发布治理 | 后续演进方向 | Notion 长期路线 |

---

# 18. 推荐后续演进路线

## 第一阶段：当前页面体验收敛

重点：

- Layout Protocol 浏览器验收
- Preview Shell
- 宽度档位
- 全屏
- 图表和地图 resize
- Light/Dark Theme Tokens

目标：

将单页面生成体验稳定下来。

## 第二阶段：应用级生成

从单页面扩展到：

```text
Application
 ├── Page 1
 ├── Page 2
 ├── Page 3
 ├── Navigation
 ├── Shared Context
 └── Theme
```

新增概念：

- ApplicationSchema
- PageSchema
- Navigation Schema
- Shared Data Context

关键不在多页面数量，而是页面之间是否具有统一业务语义与共享状态。

## 第三阶段：业务动作运行时

让页面从数据展示发展为业务操作。

包括：

- Action Manifest
- Action Runtime
- 参数校验
- 执行状态
- 结果绑定
- 权限
- 审计
- 失败处理
- 撤销机制

关键原则：

AI 可以提出操作计划，但关键业务执行必须受确定性系统控制。

## 第四阶段：轻量业务语义层

引入领域对象、关系、指标、动作和约束。

例如：

```text
Satellite
 ├── hasOrbit
 ├── belongsToConstellation
 ├── hasTelemetry
 ├── hasGroundStationLink
 └── supportsAction
```

使 Agent 不仅知道有哪些组件，还能理解业务对象之间的关系。

## 第五阶段：应用资产生命周期

支持：

- 应用版本
- 页面版本
- 局部修改
- Diff
- 回滚
- 模板
- 发布
- 复用

最终形成可持续维护的 AI 生成业务应用，而不只是一次性生成页面。

---

# 19. 总结

当前项目已经从简单的 Schema Demo 演进为具有多层职责的动态 UI 平台原型。

它的主要价值不是 AI 能生成多少组件，而是正在建立一套可控的业务界面生成机制：

- Agent 理解需求
- Manifest 提供能力
- Schema 表达页面
- Validator 保证协议正确
- Runtime 确定性渲染
- Provider 提供业务数据
- Binding 驱动组件更新
- Repair 支持持续修改
- ReportDocument 扩展文档型业务产物

后续最合理的方向不是继续堆叠组件，而是先稳定布局、预览、数据响应和增量修改，再逐步进入应用级生成、业务动作运行时和领域语义层。

---

## 参考

- GitHub Repository: https://github.com/zhq092012/Harness_DynamicUISchema_Platform
- README: https://github.com/zhq092012/Harness_DynamicUISchema_Platform/blob/master/README.md
- package.json: https://github.com/zhq092012/Harness_DynamicUISchema_Platform/blob/master/package.json
- server/agentProxy.ts
- server/composeAgentGoal.ts
- server/providers/mcp/mcpDataProvider.ts
- src/App.vue
- src/schema/uiSchema.ts
- src/schema/reportSchema.ts
- src/runtime/SchemaRenderer.vue
- src/runtime/BindingEngine.ts
- src/runtime/ReportRenderer.vue
- src/runtime/layoutEngine.ts
- src/data/hydrateRegistry.ts

## 分析边界

本报告基于当前读取到的 master 分支文件、目录树、README、核心代码片段及项目已有架构决策整理。

未执行本地构建、自动化测试或真实 Harness 端到端运行。

因此：

- 代码结构与已读取模块属于事实。
- 系统流程部分结合源码职责进行归纳。
- 风险与演进方向属于分析建议。
- 未读取到的实现细节不视为已确认。
