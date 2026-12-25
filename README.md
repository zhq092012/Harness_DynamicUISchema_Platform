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

编辑 `.env.docker` 以替换模板值。业务数据使用本地 Mock。值直接写在等号后，带空格的 `HARNESS_AUTHORIZATION` 也无需加引号。

```dotenv
HARNESS_BASE_URL=https://harness.example.com
HARNESS_AGENT_ID=agent_ui_id
CLOUDMAP_HARNESS_AGENT_ID=agent_cloudmap_id
# HARNESS_AUTHORIZATION=Bearer 实际令牌
DATA_PROVIDER=mock
```

确保 Harness 地址可以从 API 容器访问。容器里的 `127.0.0.1` 指向容器本身。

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

在 Docker 宿主机的浏览器打开 `http://127.0.0.1:7104/`。从其他机器访问时，将 `127.0.0.1` 换成部署服务器的 IP 或域名。如果修改了 `HARNESS_HTTP_PORT`，同步替换以上端口。访问 `/api/data/status` 确认返回 `provider: "mock"`，再测试普通 Harness 问答和云图问答。挂载地图资源后，可访问 `/geo/world.geojson`，并在页面打开离线地图检查瓦片。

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
DATA_PROVIDER=mock
```

设置 `DATA_PROVIDER=mock` 以使用本地 Mock 数据。

Harness 地址变化后，修改部署目录的 `.env` 并重启后端。`VITE_*` 会在构建时写入前端，修改这些值需要重新构建。将真实凭据保存在部署环境的 `.env`，不要放入前端构建参数或提交到仓库。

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
3. 访问 `http://localhost:7104/api/data/status`，确认本地 Mock 数据服务可用。检查 `http://localhost:7104/geo/world.geojson` 和页面中的离线地图，确认地图资源可访问。
4. 分别测试普通 Harness 问答和云图问答，并检查已有云图记录。

## 本地 Mock 数据

运行时从本地 Mock Provider 读取数据。Vue 通过 `/api/data/refresh` 获取快照并写入现有数据源，Schema 和报告组件继续使用 `bindings` 或内嵌 `props`。刷新数据只更新快照。

在项目根目录的 `.env` 设置 `DATA_PROVIDER=mock`。这是唯一受支持的业务数据模式，省略时也默认使用 Mock。`.env.example` 和 `.env.docker` 包含同一设置。Harness 上游、业务登录和深度分析的配置见各自章节。

## 本地运行

```bash
npm install
npm run server
npm run dev
```

默认 API 端口为 3001，Vite 页面端口为 7104。云图本地演示可单独运行 `npm run dev:cloudmap:local`。

## 数据 API

- `GET /api/data/status` 返回本地 Mock 模式及刷新状态。
- `POST /api/data/refresh` 和 `GET /api/data/registry` 返回本地数据快照。
- `GET /api/data/catalog` 和 `GET /api/harness/data-source-catalog` 返回平台的静态数据源契约。

## 验证

执行 `npm test` 和 `npm run build`。启动后在右侧 Mock 面板点击「刷新本地 Mock 数据」，查看表格或图表的更新。若刷新失败，通过 `/api/data/status` 检查最近一次错误。
