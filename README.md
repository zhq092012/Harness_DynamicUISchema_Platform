# Harness Component Demo

动态 UI Schema 渲染、数据绑定、Harness Agent 代理与业务报告（ReportDocument）演示项目。

## 多数据源架构

```
浏览器 (Vue)
    │  POST /api/data/refresh
    ▼
Express API (server/)
    │  createDataProvider()
    ├── MockDataProvider  → shared/initialSatelliteRegistrySnapshot
    └── McpDataProvider   → @modelcontextprotocol/sdk Client
            └── 外部 MCP Server（stdio 或 Streamable HTTP）
    │  snapshot JSON
    ▼
hydrateRegistryFromSnapshot() → 现有 reactive DataSource Registry
    ▼
BindingEngine → SchemaRenderer / ReportRenderer
```

- **Schema / 组件 Manifest / bindings 协议不变**；仅业务数值来源从「纯前端 Mock」改为「服务端 Provider + hydrate」。
- **MCP 配置与凭据仅在服务端**（`.env`），浏览器只看到 `/api/data/*`。
- **刷新数据不触发 Agent**，不重新生成 UI Schema。

## 环境变量

**运行时只读项目根目录 [`.env`](.env)**（`npm run server` 经 `loadEnv.ts`，Vite 读取其中的 `VITE_*`）。[`.env.example`](.env.example) 是提交到 Git 的脱敏模板，给新环境复制用，不参与运行。核心项：

| 变量 | 说明 | 默认 |
|------|------|------|
| `AGENT_MCP_MODE` | Agent 工具平面：`code`（本地预取 Catalog 写入 goal）或 `harness`（由 Harness 授权 MCP） | `code` |
| `DATA_PROVIDER` | Runtime 页面数据：`mcp` 或 `mock`（与 `AGENT_MCP_MODE` 独立） | `mcp` |
| `MCP_FALLBACK_TO_MOCK` | `1` 时 MCP 失败显式降级 Mock（响应 `meta.degraded`） | 未设置 |
| `MCP_TRANSPORT` | `stdio` 或 `streamable-http` | `stdio` |
| `MCP_SERVER_COMMAND` / `MCP_SERVER_ARGS` / `MCP_SERVER_CWD` | STDIO 子进程 | `node` + 空 args |
| `MCP_SERVER_URL` | Streamable HTTP 完整端点（优先于 HOST/PORT/PATH） | 空 |
| `MCP_HTTP_BEARER_TOKEN` | Bearer 令牌（与 harness-mcp-server 一致） | 无 |
| `MCP_HTTP_HOST` / `MCP_HTTP_PORT` / `MCP_HTTP_PATH` | 拼装 `http://host:port/path` | `127.0.0.1` / `5182` / `/mcp` |
| `MCP_HTTP_CONNECT_HOST` | 客户端连接主机（服务端监听 `0.0.0.0` 时用） | 无 |
| `MCP_HTTP_HEADERS_JSON` | 额外 HTTP 头（JSON）；可与 Bearer 合并 | 无 |
| `MCP_SERVER_ENV_JSON` | STDIO 子进程额外 env | 无 |
| `MCP_TOOL_SATELLITE_LIST` 等 | Tool 名称映射 | 见 example |
| `MCP_METRICS_SATELLITE_ID` | `get_satellite_metrics` 必填 `id` 的默认值；未设则用 `get_satellite_list` 首条 | 无 |
| `MCP_TIMEOUT_MS` | 单次 MCP 调用超时 | `15000` |

## 运行

```bash
npm install
npm run server    # 端口 3001，读取 .env
npm run dev       # 端口 5173，代理 /api/data 与 /api/harness
```

### Mock 模式（离线 / 单测）

```env
DATA_PROVIDER=mock
```

### MCP 传输切换（stdio / HTTP 二选一）

在 `.env` 中**同时保留**两套参数，只改 `MCP_TRANSPORT` 并**重启** `npm run server`：

| `MCP_TRANSPORT` | 使用的配置 |
|-----------------|------------|
| `stdio` | `MCP_SERVER_COMMAND` / `ARGS` / `CWD` / `MCP_SERVER_ENV_JSON` |
| `streamable-http` 或 `http` | `MCP_SERVER_URL` + `MCP_HTTP_HEADERS_JSON` |

`GET /api/data/status` 的 `mcpTransport` 应为 `streamable-http`（HTTP 模式）或 `stdio`。

**STDIO 示例**

```env
DATA_PROVIDER=mcp
MCP_TRANSPORT=stdio
MCP_SERVER_COMMAND=node
MCP_SERVER_ARGS=dist/index.js
MCP_SERVER_CWD=C:/path/to/harness-mcp-server
```

**Streamable HTTP 示例**（与 harness-mcp-server `npm run start:http`、Harness 平台 Connector 一致）

```env
DATA_PROVIDER=mcp
MCP_TRANSPORT=streamable-http
MCP_HTTP_BEARER_TOKEN=harness-mcp-server-token
MCP_HTTP_HOST=192.168.52.43
MCP_HTTP_PORT=5182
MCP_HTTP_PATH=/mcp
```

客户端勿将 `MCP_HTTP_HOST` 设为 `0.0.0.0`（仅服务端监听地址）；本机连本机可用 `127.0.0.1` 或 `MCP_HTTP_CONNECT_HOST`。

## Agent 与 MCP 分工

两个**独立**控制平面：

1. **`AGENT_MCP_MODE`**：`code` 时服务端可在发往 Harness 前经本地 MCP 预取 `get_data_source_catalog` 并写入 goal；`harness` 时跳过该预取，由 Harness Agent 使用平台已配置的 MCP Connector。
2. **`DATA_PROVIDER`**：页面 `/api/data/registry`、BindingEngine 使用的 Runtime 数据（`mock` | `mcp`），不因 Agent 模式切换而关闭。

- **Harness Agent**（`HARNESS_BASE_URL`）：生成 UI Schema / ReportDocument；goal 内已编入 DataSource 契约（**勿**再依赖平台 `get_ui_data_sources`）。
- **harness-mcp-server**（`.env` 中 `MCP_SERVER_*`）：仅 `npm run server` 的 `/api/data/*` 调用；浏览器刷新后 `hydrateRegistry` 写入 DataSource。
- **勿**在 Harness 平台配置 MCP（若报错可忽略）；Agent 与 MCP 不必同链路。

## MCP Tool 契约（harness-mcp-server）

| 默认工具名 | 用途 |
|------------|------|
| `get_registry_snapshot` | **优先**：一次返回快照（overview、inventory、map、graph、simulation 默认） |
| `get_satellite_list` | 必需；台账与聚合回退 |
| `get_satellite_fleet_summary` | 舰队 overview / typeStats / trend |
| `get_satellite_map_bundle` | `satelliteMapData` 三块 GeoJSON |
| `get_satellite_topology_graph` | `satelliteTopologyGraph` |
| `get_simulation_scenario_defaults` | 初始化 `simulationState`（毫秒） |
| `get_satellite_metrics` | 单星遥测（`satelliteId` 或 `id`） |
| `get_satellite_detail` | 单星详情（`id` 必填） |
| `get_data_source_catalog` | Agent 生成 Schema 前读取契约（`GET /api/data/catalog` 供 Dev 核对） |

环境变量 `MCP_TOOL_*` 可覆盖工具名，见 `.env.example`。

解析支持：`structuredContent`、或 `content[].text` 中的 JSON；多种字段别名见 `server/providers/mcp/parseMcpToolResult.ts`。

## API

- `GET /api/data/status` — Provider 配置摘要（无密钥）
- `POST /api/data/refresh` / `GET /api/data/registry` — 拉取快照
- `GET /api/data/tools` — MCP `tools/list`（仅 `DATA_PROVIDER=mcp`）
- `GET /api/data/catalog` — MCP `get_data_source_catalog`；mock 时返回 demo 静态契约
- `GET /api/harness/data-source-catalog` — 始终可用的静态 catalog（Harness HTTP 工具）

## 测试

```bash
# 单测默认在文件内设置 DATA_PROVIDER；CI 建议：
# set DATA_PROVIDER=mock (Windows) 或 DATA_PROVIDER=mock npm test
npm test
npm run build
```

覆盖：Mock Provider、MCP 解析、Mock Session 的 McpProvider、Registry hydrate、切换与「失败不静默 Mock」。

### 真实 MCP Server 人工验证

1. 在 `.env` 配置 STDIO 或 HTTP 与 Tool 名称。
2. `npm run server`，访问 `GET http://127.0.0.1:3001/api/data/tools` 确认工具发现。
3. `POST http://127.0.0.1:3001/api/data/refresh` 检查 `snapshot` 字段。
4. 启动 `npm run dev`，打开页面点击「从数据源刷新业务数据」，确认图表/卡片更新且 Schema 未变。

## 诊断

| 现象 | 处理 |
|------|------|
| 工具不存在 | 查看 `/api/data/tools` 与 `MCP_TOOL_*` 是否一致 |
| 超时 | 增大 `MCP_TIMEOUT_MS`；检查 Server 是否卡死 |
| 结构不匹配 | 对照 `parseMcpToolResult` 期望字段；在 Provider 适配层扩展 |
| 页面仍显示旧 Mock | 确认已点刷新；看 `/api/data/status` 的 `lastError` |
| MCP 失败却想本地演示 | 设 `DATA_PROVIDER=mock` 或显式 `MCP_FALLBACK_TO_MOCK=1` |

## 安全

- 勿将 `MCP_HTTP_HEADERS_JSON`、`MCP_SERVER_*` 写入 `VITE_*` 变量。
- MCP STDIO 仅在 Node 服务端启动子进程。