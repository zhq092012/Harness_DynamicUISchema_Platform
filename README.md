# Harness Component Demo

动态 UI Schema 渲染、数据绑定、Harness Agent 代理与业务报告（ReportDocument）演示项目。

## Docker 发布与部署

构建机需要 Docker，部署机需要 Docker Engine 和 Docker Compose 2.30 或更新版本。Windows 上使用 Docker Desktop 的 Linux 容器模式。应用默认通过宿主机的 `7104` 端口访问，Nginx 在同一地址提供前端，并将 `/api/`、`/geo/`、`/offline_tiles/` 和 `/health` 转发给 Compose 网络中的 Node API。

### 1. 构建并推送镜像

在项目根目录执行以下命令。将 `registry.example.com/team` 替换成实际的镜像仓库和命名空间。示例使用 `1.0.0` 标签，每次发布用新的版本标签，并确保镜像平台与部署机一致。

```bash
docker build --platform linux/amd64 --target api -t registry.example.com/team/harness-component-demo-api:1.0.0 .
docker build --platform linux/amd64 --target web -t registry.example.com/team/harness-component-demo-web:1.0.0 .
docker login registry.example.com
docker push registry.example.com/team/harness-component-demo-api:1.0.0
docker push registry.example.com/team/harness-component-demo-web:1.0.0
```

ARM64 部署机将两条构建命令的 `--platform` 改为 `linux/arm64`。前端默认使用 HTTP 模式和同源接口 `/api/harness/agent/chat`。如需修改，构建时传入 `--build-arg VITE_HARNESS_AGENT_MODE=...` 或 `--build-arg VITE_HARNESS_AGENT_ENDPOINT=...`，并重新发布前端镜像。上游地址、令牌和 Agent ID 在部署时填写。

在构建机本地试跑时，可以用 `harness-component-demo-api:local` 和 `harness-component-demo-web:local` 作为构建标签，准备 `.env.docker` 后，直接在项目根目录执行 `docker compose up -d --wait`。

### 2. 准备服务器配置和地图资源

在服务器上创建专用部署目录，将仓库中的 `compose.yaml` 和 `.env.example` 复制进去。以下命令以 Linux shell 为例，在该目录运行。

```bash
cp .env.example .env.docker
mkdir -p src/assets
```

在部署目录新建 `.env`，填写镜像地址和对外端口。

```dotenv
HARNESS_API_IMAGE=registry.example.com/team/harness-component-demo-api:1.0.0
HARNESS_WEB_IMAGE=registry.example.com/team/harness-component-demo-web:1.0.0
HARNESS_HTTP_PORT=7104
```

编辑 `.env.docker` 以替换模板值。以下示例通过 Streamable HTTP 连接 MCP。值直接写在等号后，带空格的 `HARNESS_AUTHORIZATION` 也无需加引号。

```dotenv
HARNESS_BASE_URL=https://harness.example.com
HARNESS_AGENT_ID=agent_ui_id
CLOUDMAP_HARNESS_AGENT_ID=agent_cloudmap_id
# HARNESS_AUTHORIZATION=Bearer 实际令牌

DATA_PROVIDER=mcp
MCP_TRANSPORT=streamable-http
MCP_SERVER_URL=https://mcp.example.com/mcp
# MCP_HTTP_BEARER_TOKEN=实际令牌
MCP_FALLBACK_TO_MOCK=0
AGENT_MCP_MODE=harness
```

确保 Harness 和 MCP 地址可以从 API 容器访问，容器里的 `127.0.0.1` 指向容器本身。使用 `AGENT_MCP_MODE=harness` 时，在 Harness 平台配置 Agent 的 MCP Connector。只验证页面和数据接口时，可在 `.env.docker` 中设置 `DATA_PROVIDER=mock`。若使用 STDIO，MCP 程序和依赖也需要在 API 容器内可用。

如需地图，将已有的 `world.geojson` 和 `offline_tiles/` 复制到部署目录的 `src/assets/`，并确保容器可以读取文件。Compose 会将该目录以只读方式挂载到 API，镜像可在没有这些本地地图文件时构建。

### 3. 拉取、启动和验证

私有仓库先在部署机执行 `docker login registry.example.com`。在部署目录执行以下命令。

```bash
docker compose pull
docker compose up -d --wait
docker compose ps
curl -fsS http://127.0.0.1:7104/health
curl -fsS http://127.0.0.1:7104/api/data/status
```

在 Docker 宿主机的浏览器打开 `http://127.0.0.1:7104/`。从其他机器访问时，将 `127.0.0.1` 换成部署服务器的 IP 或域名。如果修改了 `HARNESS_HTTP_PORT`，同步替换以上端口。使用 MCP 时访问 `/api/data/tools` 确认工具可发现，再分别测试普通 Harness 问答和云图问答。挂载地图资源后，可访问 `/geo/world.geojson`，并在页面打开离线地图检查瓦片。

```bash
docker compose logs --tail=100 api web
```

### 4. 配置更新、版本回滚和数据备份

- 修改 `.env.docker` 后运行 `docker compose up -d --wait` 以应用新配置。更新版本时替换 `.env` 中的两个镜像标签，再执行 `docker compose pull` 和 `docker compose up -d --wait`。回滚时填回上一版标签并执行同样的命令。
- 云图工作流记录保存在 `workflow-data` 命名卷的 `/app/data/cloudmap-workflow.json`。保持部署目录和 Compose 项目名一致，重建容器时会继续使用同一个卷。`docker compose down -v` 会删除该卷。
- 已生成工作流记录时，可运行 `docker compose cp api:/app/data/cloudmap-workflow.json ./cloudmap-workflow.backup.json` 导出备份。
- 从 Windows 部署迁移时，先将原部署的 `data/cloudmap-workflow.json` 复制到 Docker 部署目录根目录。如果目标库已有记录，先按上一步备份，然后用以下命令导入。回滚镜像版本时若需要恢复数据，也可用同样的方法导入对应备份。

```bash
docker compose stop web api
docker compose run --rm --no-deps -T api sh -c 'cat > /app/data/cloudmap-workflow.json.tmp && mv /app/data/cloudmap-workflow.json.tmp /app/data/cloudmap-workflow.json' < ./cloudmap-workflow.json
docker compose up -d --wait
```

## Windows 打包与部署

下面以 Windows、PowerShell 和 Nginx 为例。前端与 Node 后端部署在同一台机器，Nginx 监听 7104，后端监听 3001。执行构建前先确认目标端口可用，部署机需要安装兼容的 Node.js 和 npm。

### 1. 构建前后端

在项目根目录创建或编辑 `.env.production.local`，配置前端的构建参数：

```dotenv
VITE_HARNESS_AGENT_MODE=http
VITE_HARNESS_AGENT_ENDPOINT=/api/harness/agent/chat
```

在项目根目录的 PowerShell 中依次执行。每条命令成功后再执行下一条：

```powershell
npm ci
npm exec -- vue-tsc --noEmit -p tsconfig.json
npm exec -- vite build --configLoader runner --outDir release/dist
npm exec -- vite build --configLoader runner --ssr server/index.ts --outDir release/server
Copy-Item package.json,package-lock.json,.env.example -Destination release
```

`release/dist` 是前端静态文件，`release/server/index.js` 是后端入口。更新前端代码或 `VITE_*` 构建参数后需重新构建前端；更新后端代码需重新构建后端。构建可能清空对应的输出目录，请勿在这些目录中保存其他数据。

### 2. 复制地图和工作流数据

在项目根目录执行，将地图资源放到后端预期的路径：

```powershell
New-Item -ItemType Directory -Force release/src/assets | Out-Null
Copy-Item src/assets/world.geojson -Destination release/src/assets
Copy-Item src/assets/offline_tiles -Destination release/src/assets -Recurse -Force
```

上述地图文件由本地提供，不包含在 Git 仓库中。换机器构建时，需要先将它们放入原项目的 `src/assets` 对应位置。

如需迁移现有云图工作流记录，停止目标后端并备份目标数据后，在项目根目录执行：

```powershell
New-Item -ItemType Directory -Force release/data | Out-Null
Copy-Item -LiteralPath data/cloudmap-workflow.json -Destination release/data/cloudmap-workflow.json
```

后端按启动时的工作目录读取和写入 `data/cloudmap-workflow.json`。部署机上的 `release/data` 需要有写入权限。升级时保留部署机已有的 `data`，避免用旧快照覆盖新记录。

### 3. 配置部署环境

将整个 `release` 目录复制到部署机。在部署机的 `release` 目录中，根据 `.env.example` 创建 `.env`，填写实际地址和 Agent ID：

```dotenv
HARNESS_API_HOST=127.0.0.1
HARNESS_API_PORT=3001
HARNESS_BASE_URL=https://harness.example.com
HARNESS_AGENT_ID=agent_ui_id
CLOUDMAP_HARNESS_AGENT_ID=agent_cloudmap_id
# HARNESS_AUTHORIZATION=Bearer 实际令牌

DATA_PROVIDER=mcp
MCP_TRANSPORT=streamable-http
MCP_SERVER_URL=https://mcp.example.com/mcp
# MCP_HTTP_BEARER_TOKEN=实际令牌
MCP_FALLBACK_TO_MOCK=0
AGENT_MCP_MODE=harness
```

保留实际环境需要的 `MCP_TOOL_*` 工具名映射及其他配置。`MCP_SERVER_URL` 是完整的 Streamable HTTP 端点，优先于 `MCP_HTTP_HOST`、`MCP_HTTP_PORT` 和 `MCP_HTTP_PATH`。示例的 `AGENT_MCP_MODE=harness` 表示 Agent 在 Harness 平台调用授权 MCP，此时还需在 Harness 平台更新对应 MCP 连接。由 Node 预取 Agent 所需 MCP 数据时使用 `code`。`DATA_PROVIDER` 单独控制页面业务数据来源。

Harness 或 MCP 地址变化后，修改部署目录的 `.env` 并重启后端。`VITE_*` 会在构建时写入前端，修改这些值需要重新构建。将真实凭据保存在部署环境的 `.env`，不要放入前端构建参数或提交到仓库。

在部署机进入 `release` 目录安装运行依赖并启动后端：

```powershell
cd C:\Users\11690\Desktop\components\harness-component-demo\release
npm ci --omit=dev
node .\server\index.js
```

路径需替换为部署机的实际路径。每次启动都应以 `release` 为当前工作目录，确保 `.env` 和 `data` 解析到正确位置。

### 4. 配置 Nginx

在 `nginx.conf` 的 `http { ... }` 内添加独立的 `server` 块。下面的路径是本机示例，换机器时将 `root` 改为该机器上 `release/dist` 的绝对路径。确保 7104 未被占用；如后端端口改变，同步修改 `proxy_pass`。

```nginx
server {
    listen 7104;
    server_name localhost;

    root "C:/Users/11690/Desktop/components/harness-component-demo/release/dist";
    index index.html;

    location / {
        try_files $uri $uri/ /index.html;
    }

    location ~ ^/(api|offline_tiles|geo)/ {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_read_timeout 300s;
    }
}
```

`proxy_pass` 的端口后不加 `/`，以保留原始请求路径。Windows 的 Nginx 配置路径使用正斜杠。在 Nginx 安装目录检查并重载：

```powershell
.\nginx.exe -t
if ($LASTEXITCODE -eq 0) { .\nginx.exe -s reload }
```

如果 Nginx 尚未启动，配置检查通过后执行 `Start-Process .\nginx.exe`。

### 5. 验证部署

1. 访问 `http://127.0.0.1:3001/health`，确认后端启动。
2. 访问 `http://localhost:7104/` 和 `http://localhost:7104/api/data/status`，确认前端与代理可用。
3. 访问 `http://localhost:7104/api/data/tools`，确认 MCP 工具能发现。检查 `http://localhost:7104/geo/world.geojson` 和页面中的离线地图，确认地图资源可访问。
4. 分别测试普通 Harness 问答和云图问答，并检查已有云图记录。使用 Harness 平台调用 MCP 时，在平台 Trace 中核对新连接是否生效。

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
