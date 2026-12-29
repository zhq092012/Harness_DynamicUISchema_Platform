import cors from "cors";
import express, { type Request, type Response } from "express";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import { loadLocalEnv } from "./loadEnv.js";
import { resolveDataProviderKind } from "./providers/providerConfig.js";
import { registerAgentProxy } from "./agentProxy.js";
import { registerHarnessSessionsProxy } from "./harnessSessionsProxy.js";
import { registerDataRoutes } from "./registerDataRoutes.js";
import os from "node:os";
import { actionManifest } from "./actionManifest.js";
import { componentManifestByType } from "./componentManifest.js";
import { businessReportManifest } from "./businessReportManifest.js";
import { dataSourceManifest } from "./dataSourceManifest.js";
import { buildStaticDataSourceCatalog } from "../shared/agent/buildStaticDataSourceCatalog.ts";
import { registerOfflineTileRoutes } from "./offlineTiles.js";
import { registerWorldGeoJsonRoute } from "./worldGeo.js";
import { registerCloudMapRoutes } from "./cloudmapProxy.js";
import { registerCloudMapWorkflowRoutes } from "./cloudmapWorkflowRoutes.js";
import { registerDeepAnalysisProxy } from "./deepAnalysisProxy.js";
import { registerBusinessSessions } from "./businessSession.js";
import { registerBusinessRuns } from "./businessRuns.js";
import { registerCloudMapHandoffRoutes } from "./cloudmapHandoff.js";

loadLocalEnv();
const dataProvider = resolveDataProviderKind();

/** API 监听端口（可用环境变量 HARNESS_API_PORT 覆盖） */
const PORT = Number(process.env.HARNESS_API_PORT ?? 3001);

/** 监听地址：0.0.0.0 允许局域网 IP（如 192.168.x.x）访问 */
const HOST = process.env.HARNESS_API_HOST ?? "0.0.0.0";

const app = express();

app.use(express.json({ limit: "2mb" }));
const businessAccess = registerBusinessSessions(app);
if (!businessAccess.enabled) app.use(cors());
const businessRuns = registerBusinessRuns(app, businessAccess);
registerCloudMapHandoffRoutes(app, businessAccess);

if (businessAccess.enabled) {
  app.use(["/api/cloudmap", "/api/harness", "/api/data"], (req, res, next) => {
    const session = businessAccess.authorize(req, res);
    if (session && !session.debug) res.sendStatus(404);
    else if (session) next();
  });
}

app.get("/health", (_req: Request, res: Response) => {
  res.type("application/json").status(200).json({
    status: "ok",
    service: "harness-component-demo",
    timestamp: new Date().toISOString(),
  });
});

/** 组件 Manifest 列表 */
app.get("/api/harness/components", (_req: Request, res: Response) => {
  res.type("application/json").status(200).json({
    types: Object.keys(componentManifestByType),
  });
});
/**
 * 发送组件 Manifest
 * @param type 组件类型
 * @param res 响应对象
 */
function sendComponentManifest(type: string, res: Response): void {
  const manifest = componentManifestByType[type];
  if (!manifest) {
    res.status(404).json({ error: `未知组件类型: ${type}` });
    return;
  }
  res.type("application/json").status(200).json(manifest);
}

app.get("/api/harness/components/metric-card", (_req, res) =>
  sendComponentManifest("metric-card", res),
);
app.get("/api/harness/components/bar-chart", (_req, res) =>
  sendComponentManifest("bar-chart", res),
);
app.get("/api/harness/components/pie-chart", (_req, res) =>
  sendComponentManifest("pie-chart", res),
);
app.get("/api/harness/components/line-chart", (_req, res) =>
  sendComponentManifest("line-chart", res),
);
app.get("/api/harness/components/data-table", (_req, res) =>
  sendComponentManifest("data-table", res),
);

app.get("/api/harness/data-sources", (_req: Request, res: Response) => {
  res.type("application/json").status(200).json(dataSourceManifest);
});

/** Agent 使用的本地 Mock 数据源契约。 */
app.get("/api/harness/data-source-catalog", (_req: Request, res: Response) => {
  res.type("application/json").status(200).json(buildStaticDataSourceCatalog(dataSourceManifest.sources));
});

app.get("/api/harness/actions", (_req: Request, res: Response) => {
  res.type("application/json").status(200).json(actionManifest);
});

app.get("/api/harness/business-report-definition", (_req: Request, res: Response) => {
  res.type("application/json").status(200).json(businessReportManifest);
});

/** 注册离线瓦片路由 */
registerOfflineTileRoutes(app);
/** 注册世界地理 JSON 路由 */
registerWorldGeoJsonRoute(app);
/** 发送地图 2D 组件 Manifest */
app.get("/api/harness/components/map-2d", (_req: Request, res: Response) =>
  sendComponentManifest("map-2d", res),
);
/** 发送图表视图组件 Manifest */
app.get("/api/harness/components/graph-view", (_req: Request, res: Response) =>
  sendComponentManifest("graph-view", res),
);
/** 发送模拟时间线组件 Manifest */
app.get("/api/harness/components/simulation-timeline", (_req: Request, res: Response) =>
  sendComponentManifest("simulation-timeline", res),
);
/** 发送时间滑块组件 Manifest */
app.get("/api/harness/components/time-slider", (_req: Request, res: Response) =>
  sendComponentManifest("time-slider", res),
);

/** 注册数据路由 */
registerDataRoutes(app);
registerCloudMapRoutes(app);
registerCloudMapWorkflowRoutes(app);
registerDeepAnalysisProxy(app, businessAccess, businessRuns);
/** 7310 本地演示专属交互（冲突消解 / 结论勾选写入 18 章节）；7104 未设置该变量时完全不注册 */
if (process.env.CLOUDMAP_LOCAL_DEMO === "1") {
  app.all("/api/local-flow/*", async (req: Request, res: Response) => {
    const base = (process.env.DEEP_ANALYSIS_PROXY_TARGET || process.env.HARNESS_BASE_URL || "").replace(/\/+$/, "");
    if (!base) { res.status(503).json({ error: "未配置 7310 本地流程上游" }); return; }
    const incoming = new URL(req.originalUrl, "http://proxy.invalid");
    const headers = new Headers({
      Authorization: `Bearer ${process.env.CLOUDMAP_LOCAL_SERVICE_TOKEN || "cloudmap-local-upstream"}`,
      "X-Business-System": "cloudmap",
      "X-Business-Scope": encodeURIComponent(process.env.CLOUDMAP_LOCAL_SCOPE_ID?.trim() || "archive-lab"),
    });
    if (req.method !== "GET" && req.method !== "HEAD") headers.set("Content-Type", "application/json");
    try {
      const upstream = await fetch(`${base}${incoming.pathname}${incoming.search}`, {
        method: req.method, redirect: "error", headers,
        body: req.method === "GET" || req.method === "HEAD" ? undefined : JSON.stringify(req.body ?? {}),
      });
      res.status(upstream.status);
      upstream.headers.forEach((value, key) => {
        if (!["content-encoding", "transfer-encoding", "connection", "content-length"].includes(key.toLowerCase())) {
          res.setHeader(key, value);
        }
      });
      if (!upstream.body) { res.end(); return; }
      await pipeline(Readable.fromWeb(upstream.body as unknown as NodeReadableStream<Uint8Array>), res);
    } catch {
      if (!res.headersSent) res.status(502).json({ error: "7310 本地流程服务不可用" });
      else res.end();
    }
  });
}
/** 注册代理路由 */
registerAgentProxy(app);
/** 注册会话路由 */
registerHarnessSessionsProxy(app);

/** 未匹配路由时返回可用 API 列表（便于排查旧进程/错误路径） */
app.use((req: Request, res: Response) => {
  res.status(404).json({
    error: `Cannot ${req.method} ${req.path}`,
    hint: "请确认已用最新代码重启 npm run server",
    routes: [
      "GET /health",
      "GET /api/session",
      "GET /api/business/handoff",
      "GET /api/harness/components",
      "GET /api/harness/components/metric-card",
      "GET /api/harness/components/bar-chart",
      "GET /api/harness/components/pie-chart",
      "GET /api/harness/components/line-chart",
      "GET /api/harness/components/data-table",
      "GET /api/harness/components/map-2d",
      "GET /api/harness/components/graph-view",
      "GET /api/harness/components/simulation-timeline",
      "GET /api/harness/components/time-slider",
      "GET /offline_tiles/:z/:x/:y",
      "GET /geo/world.geojson",
      "GET /api/data/status",
      "GET /api/data/registry",
      "POST /api/data/refresh",
      "GET /api/data/catalog",
      "GET /api/harness/data-sources",
      "GET /api/harness/data-source-catalog",
      "GET /api/harness/actions",
      "GET /api/harness/business-report-definition",
      "POST /api/harness/conversations",
      "GET /api/harness/conversations",
      "GET /api/harness/conversations/:conversationId",
      "GET /api/harness/sessions",
      "GET /api/harness/sessions/:sessionId",
      "POST /api/harness/agent/chat",
    ],
  });
});

/** 打印局域网地址 */
function printLanAddresses(): void {
  const nets = os.networkInterfaces();
  const ips: string[] = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] ?? []) {
      if (net.family === "IPv4" && !net.internal) {
        ips.push(net.address);
      }
    }
  }
  for (const ip of ips) {
    console.log(`[server] LAN: http://${ip}:${PORT}/api/harness/data-sources`);
  }
}

/** 启动服务器 */
app.listen(PORT, HOST, () => {
  console.log(`[server] Harness API listening on http://${HOST}:${PORT}`);
  console.log(
    `[server] DataSource ids: ${dataSourceManifest.sources.map((s) => s.id).join(", ")}`,
  );
  console.log(`[server] Business data: DATA_PROVIDER=${dataProvider}`);
  console.log(`[server] Local: http://127.0.0.1:${PORT}/api/harness/data-sources`);
  console.log(`[server] Agent proxy: POST /api/harness/agent/chat`);
  console.log(`[server] Sessions: GET /api/harness/sessions`);
  console.log(`[server] Harness upstream: ${describeHarnessUpstream()}`);
  printLanAddresses();
});

/**
 * 启动日志里的上游地址。只输出 origin，查询和凭证不会出现在这里。
 *
 * @returns 可打印的上游说明
 */
function describeHarnessUpstream(): string {
  const raw = process.env.HARNESS_BASE_URL?.trim();
  if (!raw) {
    return "HARNESS_BASE_URL missing";
  }
  try {
    return new URL(raw).origin;
  } catch {
    return "HARNESS_BASE_URL invalid";
  }
}
