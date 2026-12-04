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

见 [`.env.example`](.env.example)。核心项：

| 变量 | 说明 | 默认 |
|------|------|------|
| `DATA_PROVIDER` | `mcp` 或 `mock` | `mcp` |
| `MCP_FALLBACK_TO_MOCK` | `1` 时 MCP 失败显式降级 Mock（响应 `meta.degraded`） | 未设置 |
| `MCP_TRANSPORT` | `stdio` 或 `streamable-http` | `stdio` |
| `MCP_SERVER_COMMAND` / `MCP_SERVER_ARGS` / `MCP_SERVER_CWD` | STDIO 子进程 | `node` + 空 args |
| `MCP_SERVER_URL` | Streamable HTTP 端点 | 空 |
| `MCP_HTTP_HEADERS_JSON` | HTTP 认证头（JSON 对象字符串） | 无 |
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

### MCP STDIO 示例

```env
DATA_PROVIDER=mcp
MCP_TRANSPORT=stdio
MCP_SERVER_COMMAND=node
MCP_SERVER_ARGS=dist/index.js
MCP_SERVER_CWD=C:/path/to/your-mcp-server
```

### MCP Streamable HTTP 示例

```env
DATA_PROVIDER=mcp
MCP_TRANSPORT=streamable-http
MCP_SERVER_URL=http://127.0.0.1:3000/mcp
MCP_HTTP_HEADERS_JSON={"Authorization":"Bearer YOUR_TOKEN"}
```

## MCP Tool 契约（待与 Server 负责人对齐）

客户端通过可配置名称调用三类 Tool，并在 Provider 内标准化为现有 DataSource 形状：

| 映射键 | 默认工具名 | 标准化输出 |
|--------|------------|------------|
| `satelliteList` | `get_satellite_list` | `satelliteInventory.rows` + `total/returned` |
| `satelliteMetrics` | `get_satellite_metrics` | 入参必填 `id`（可选 `metricKeys`）；Server 返回单星 `metrics[]` 遥测样本 → Provider 映射为 DataSource 形状 |
| （Registry 快照） | `get_satellite_list` | 列表聚合生成 `satelliteOverview` / `satelliteTypeStats` / `satelliteTrend`；可选再拉一颗星的遥测修正 `coverage` |
| `satelliteDetail` | `get_satellite_detail` | 入参必填 `id`；单星详情（扩展用） |

解析支持：`structuredContent`、或 `content[].text` 中的 JSON；多种字段别名见 `server/providers/mcp/parseMcpToolResult.ts`。

## API

- `GET /api/data/status` — Provider 配置摘要（无密钥）
- `POST /api/data/refresh` / `GET /api/data/registry` — 拉取快照
- `GET /api/data/tools` — MCP `tools/list`（仅 `DATA_PROVIDER=mcp`）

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