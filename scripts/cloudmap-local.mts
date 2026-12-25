import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { networkInterfaces, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import express from "express";
import { build, preview } from "vite";
import {
  buildLocalCorridorGraph, localAnomalies, localStage, localStatus, localSteps,
  type LocalRun,
} from "./cloudmapLocalDemoData.ts";

/** 演示入口监听地址：默认 0.0.0.0，允许局域网访问 7310 */
const host = process.env.CLOUDMAP_LOCAL_HOST?.trim() || "0.0.0.0";
const loopback = "127.0.0.1";
const browserPort = Number(process.env.CLOUDMAP_LOCAL_BROWSER_PORT || 7310);
const apiPort = Number(process.env.CLOUDMAP_LOCAL_API_PORT || 7311);
const browserOrigin = `http://${loopback}:${browserPort}`;
const apiOrigin = `http://${loopback}:${apiPort}`;

/** 列出本机非回环 IPv4 地址，供局域网访问与登录 Origin 校验使用 */
function localIpv4Addresses(): string[] {
  const ips: string[] = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const net of list ?? []) {
      if (net.family === "IPv4" && !net.internal) ips.push(net.address);
    }
  }
  return [...new Set(ips)];
}
const lanIps = localIpv4Addresses();
const publicOrigin = process.env.CLOUDMAP_LOCAL_PUBLIC_ORIGIN?.trim()
  || (lanIps[0] ? `http://${lanIps[0]}:${browserPort}` : browserOrigin);
const mock = express();
mock.use(express.json());
const scope = process.env.CLOUDMAP_LOCAL_SCOPE_ID?.trim() || "archive-lab";
const serviceToken = "cloudmap-local-upstream";

const table = {
  id: "records-table", type: "table", title: "轨迹异常核对清单",
  data: {
    columns: [
      { key: "id", label: "编号" }, { key: "type", label: "类型" },
      { key: "name", label: "异常对象" }, { key: "severity", label: "级别" },
    ],
    rows: localAnomalies.slice(0, 15).map(item => ({
      id: item.id, type: item.type, name: item.object, severity: item.severity,
    })),
  },
};
const chart = {
  id: "records-chart", type: "chart", title: "异常类型统计",
  data: {
    kind: "bar",
    categories: [...new Set(localAnomalies.map(item => item.type))],
    series: [{ name: "数量", values: [...new Set(localAnomalies.map(item => item.type))]
      .map(type => localAnomalies.filter(item => item.type === type).length) }],
  },
};
const graph = {
  id: "records-graph", type: "graph", title: "轨迹异常五层关联图谱",
  data: buildLocalCorridorGraph(),
};
const runs = new Map<string, LocalRun>();

mock.post("/api/auth/login", (req, res) => {
  const { username, password } = req.body ?? {};
  const demoAccount = username === "cloudmap" && password === "cloudmap";
  const previousDemoAccount = username === "demo" && password === "cloudmap-demo";
  const adminAlias = username === "admin" && password === "admin";
  if (!demoAccount && !previousDemoAccount && !adminAlias) {
    res.sendStatus(401);
    return;
  }
  res.json({ token: "synthetic-cloudmap-token", userId: "local-demo-user", username: "cloudmap", roles: ["user"] });
});

mock.use((req, res, next) => {
  if (req.headers.authorization !== `Bearer ${serviceToken}` || req.headers["x-business-system"] !== "cloudmap"
    || req.headers["x-business-scope"] !== encodeURIComponent(scope)) {
    res.sendStatus(403);
    return;
  }
  next();
});

const prefix = "/api/deep-analysis";
const presets = [{ id: "trajectory-anomaly", case_name: "轨迹异常深度分析样例", count: localAnomalies.length }];
mock.get(`${prefix}/bootstrap`, (_req, res) => res.json({
  service: "cloudmap-local-mock", presets, steps: localSteps,
  contract: { total_steps: localSteps.length, total_calls: localSteps.length },
}));
mock.get(`${prefix}/preset`, (req, res) => {
  if (req.query.id !== presets[0].id) { res.sendStatus(404); return; }
  res.json({ ...presets[0], anomalies: localAnomalies });
});
mock.post(`${prefix}/runs`, (req, res) => {
  const id = `local_${randomUUID()}`;
  const run: LocalRun = { name: req.body.case_name, anomalies: req.body.anomalies, revisions: new Map() };
  runs.set(id, run);
  res.status(201).json(localStatus(id, run));
});
mock.get(`${prefix}/runs/:id`, (req, res) => {
  const run = runs.get(req.params.id);
  if (!run) { res.sendStatus(404); return; }
  res.json(localStatus(req.params.id, run));
});
mock.get(`${prefix}/runs/:id/result`, (req, res) => {
  const run = runs.get(req.params.id);
  if (!run) { res.sendStatus(404); return; }
  const completed = localSteps.every(step => run.revisions.has(step.step_id));
  const result = {
    stages: localSteps.filter(step => run.revisions.has(step.step_id)).map(step => localStage(run, step.step_id)),
    deliverables: completed ? localStage(run, localSteps.at(-1)!.step_id).deliverables
      : { blue_plan: "", red_plan: "", assessment: {} },
  };
  res.json(result);
});

for (const action of ["run", "retry", "run-all"] as const) {
  const suffix: string = action === "run-all" ? "/run-all" : `/steps/:step/${action}`;
  mock.post(`${prefix}/runs/:id${suffix}`, (req, res) => {
    const params = req.params as { id: string; step?: string };
    const run = runs.get(params.id);
    const selected = localSteps.filter(step => action === "run-all" ? !run?.revisions.has(step.step_id) : step.step_id === params.step);
    if (!run || (!selected.length && action !== "run-all")) { res.sendStatus(404); return; }
    res.type("text/event-stream");
    res.flushHeaders();
    for (const step of selected) {
      run.revisions.set(step.step_id, (run.revisions.get(step.step_id) ?? 0) + 1);
      const event = { type: "step_done", ...localStage(run, step.step_id), next_step: localStatus(params.id, run).current_step };
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    }
    if (action === "run-all") {
      res.write(`data: ${JSON.stringify({ type: "run_all_done", ...localStatus(params.id, run) })}\n\n`);
    }
    res.end();
  });
}
mock.post(`${prefix}/runs/:id/cancel`, (_req, res) => res.json({ status: "cancelled" }));
mock.post("/node-questions", (req, res) => res.json({
  answer: req.body.outputKey === "records"
    ? "本次核对 32 条轨迹异常，其中高风险 10 条，集中在核心走廊交接区与北枢纽遮挡区。"
    : "已按 12 类模式、3 条时空走廊与 4 类数据源完成五层关联分析。",
  presentation: { version: 1, revision: req.body.revision ?? 0, blocks: [table, chart] },
}));
mock.post("/entities", (req, res) => {
  const node = graph.data.nodes.find(node => node.entityRef === req.body.entityRef);
  if (!node) { res.sendStatus(404); return; }
  res.json({ label: node.label, description: "本地轨迹异常联调用的实体节点。" });
});

const mockServer = mock.listen(0, loopback);
await once(mockServer, "listening");
const address = mockServer.address();
if (!address || typeof address === "string") throw new Error("本地模拟服务未启动");
const upstream = `http://${host}:${address.port}`;
const runDirectory = mkdtempSync(join(tmpdir(), "harness-cloudmap-local-"));
process.once("exit", () => {
  const target = resolve(runDirectory);
  if (dirname(target) === resolve(tmpdir())) rmSync(target, { recursive: true, force: true });
});
Object.assign(process.env, {
  NODE_ENV: "development", LOAD_ENV_NO_OVERRIDE: "1",
  HARNESS_API_HOST: loopback, HARNESS_API_PORT: String(apiPort),
  BUSINESS_LOCAL_LOGIN: "1", BUSINESS_AUTH_REQUIRED: "1", BUSINESS_PUBLIC_ORIGIN: publicOrigin,
  BUSINESS_WORKSPACE_DEMO: "1",
  VITE_LOGISTICS_DEMO: browserPort === 7110 ? "1" : "0",
  BUSINESS_RUN_DATA_DIR: runDirectory,
  DATA_PROVIDER: "mock", HARNESS_BASE_URL: upstream, DEEP_ANALYSIS_PROXY_TARGET: upstream,
  BUSINESS_SYSTEMS_JSON: JSON.stringify({
    cloudmap: {
      label: "云图", upstream, serviceToken, chatUrl: `${upstream}/node-questions`, ontologyUrl: `${upstream}/entities`,
      login: {
        type: "password", loginUrl: `${upstream}/api/auth/login`, businessScopeId: scope,
        rolePermissions: { user: ["view", "execute", "ask", "ontology"] },
      },
    },
  }),
});

try {
  const target = new URL(apiOrigin);
  const portInUse = await fetch(`${target.origin}/health`, { signal: AbortSignal.timeout(500) }).then(() => true, () => false);
  if (portInUse) throw new Error(`本地联调 API 端口 ${apiPort} 已被占用`);
  await import("../server/index.ts");
  const proxy = Object.fromEntries(["/api/session", "/api/auth", "/api/business", "/api/deep-analysis", "/api/health", "/api/harness", "/api/data", "/api/cloudmap", "/offline_tiles", "/geo"]
    .map(key => [key, { target: apiOrigin }]));
  const outDir = join(runDirectory, "browser");
  const config = { configLoader: "runner" as const, build: { outDir } };
  await build(config);
  await preview({ ...config, preview: { host, port: browserPort, strictPort: true, proxy } });
  console.log(`\n云图演示：${browserOrigin}（监听 ${host}:${browserPort}）`);
  for (const ip of lanIps) console.log(`局域网访问：http://${ip}:${browserPort}`);
  console.log(`云图账号 cloudmap / cloudmap\n业务空间：${scope}\n`);
  process.once("SIGINT", () => process.exit(0));
  process.once("SIGTERM", () => process.exit(0));
} catch (error) {
  console.error(error);
  process.exit(1);
}
