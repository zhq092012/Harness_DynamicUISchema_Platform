import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import express from "express";
import { build, preview } from "vite";

const host = "127.0.0.1";
const browserPort = Number(process.env.CLOUDMAP_LOCAL_BROWSER_PORT || 7310);
const apiPort = Number(process.env.CLOUDMAP_LOCAL_API_PORT || 7311);
const browserOrigin = `http://${host}:${browserPort}`;
const apiOrigin = `http://${host}:${apiPort}`;
const mock = express();
mock.use(express.json());
const scope = process.env.CLOUDMAP_LOCAL_SCOPE_ID?.trim() || "archive-lab";
const serviceToken = "cloudmap-local-upstream";
const sample = [
  { id: "r1", type: "资料记录", time: "2026-12-24", object: "档案 A", desc: "已归档" },
  { id: "r2", type: "资料记录", time: "2026-12-24", object: "档案 B", desc: "待归档" },
];
const steps = [
  { step_id: "review", name: "资料核对", calls: 1, outputs: ["records"], requires: [] },
  { step_id: "summary", name: "汇总", calls: 1, outputs: ["summary"], requires: ["records"] },
];

const table = {
  id: "records-table", type: "table", title: "资料核对清单",
  data: {
    columns: [{ key: "name", label: "档案" }, { key: "status", label: "状态" }],
    rows: sample.map(item => ({ id: item.id, name: item.object, status: item.desc })),
  },
};
const chart = {
  id: "records-chart", type: "chart", title: "档案状态统计",
  data: { kind: "bar", categories: ["已归档", "待归档"], series: [{ name: "数量", values: [1, 1] }] },
};
const graph = {
  id: "records-graph", type: "graph", title: "档案归属图谱",
  data: {
    nodes: [
      { id: "r1", label: "档案 A", type: "record", entityRef: "record-a" },
      { id: "directory", label: "目录一", type: "directory", entityRef: "directory-1" },
    ],
    edges: [{ id: "e1", source: "r1", target: "directory", type: "归属" }],
  },
};
type Run = { name: string; anomalies: unknown[]; revisions: Map<string, number> };
const runs = new Map<string, Run>();

function stage(run: Run, stepId: string) {
  const review = stepId === "review";
  const key = review ? "records" : "summary";
  const revision = run.revisions.get(stepId) ?? 0;
  return {
    step_id: stepId, status: "done",
    outputs: { [key]: review ? "已核对两条档案记录。" : "已归档和待归档各一条。" },
    presentations: { [key]: { version: 1, revision, blocks: review ? [table, chart, graph] : [chart] } },
  };
}

function status(id: string, run: Run) {
  const current = steps.find(step => !run.revisions.has(step.step_id));
  return {
    run_id: id, case_name: run.name, anomalies: run.anomalies,
    status: current ? "ready" : "done", current_step: current?.step_id ?? "",
    done_calls: run.revisions.size, total_calls: steps.length,
    steps: steps.map(step => ({ ...step, status: run.revisions.has(step.step_id) ? "done" : "pending" })),
  };
}

mock.post("/api/auth/login", (req, res) => {
  if (req.body?.username === "admin" && req.body?.password === "admin") {
    res.json({ token: "synthetic-admin-token", userId: "local-debug-admin", username: "admin", roles: ["user"] });
    return;
  }
  if (req.body?.username !== "cloudmap" || req.body?.password !== "cloudmap") {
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
/**
 * 深度分析默认连真实 agent-platform（铁穹-2026 / 史诗怒吼两个案例、15 步）；
 * 上游不可达时才回退到下面的本地档案核对 mock，便于离线联调。
 */
const realDeepAnalysis = process.env.CLOUDMAP_LOCAL_DEEP_ANALYSIS_UPSTREAM?.trim() || "http://192.168.52.57:18080";
mock.use(prefix, async (req, res, next) => {
  try {
    const upstream = await fetch(`${realDeepAnalysis}${req.originalUrl}`, {
      method: req.method,
      headers: {
        ...(req.headers.accept ? { Accept: String(req.headers.accept) } : {}),
        ...(!["GET", "HEAD"].includes(req.method) ? { "Content-Type": "application/json" } : {}),
      },
      body: ["GET", "HEAD"].includes(req.method) ? undefined : JSON.stringify(req.body ?? {}),
      redirect: "error",
    });
    res.status(upstream.status);
    upstream.headers.forEach((value, key) => {
      if (!["content-length", "transfer-encoding", "connection", "content-encoding", "keep-alive"].includes(key.toLowerCase())) {
        res.setHeader(key, value);
      }
    });
    if (!upstream.body) { res.end(); return; }
    await pipeline(Readable.fromWeb(upstream.body as unknown as NodeReadableStream<Uint8Array>), res);
  } catch {
    next();
  }
});
const presets = [{ id: "archive-check", case_name: "档案核对样例", count: sample.length }];
mock.get(`${prefix}/bootstrap`, (_req, res) => res.json({
  service: "cloudmap-local-mock", presets, steps, contract: { total_steps: steps.length, total_calls: steps.length },
}));
mock.get(`${prefix}/preset`, (req, res) => {
  if (req.query.id !== presets[0].id) { res.sendStatus(404); return; }
  res.json({ ...presets[0], anomalies: sample });
});
mock.post(`${prefix}/runs`, (req, res) => {
  const id = `local_${randomUUID()}`;
  const run: Run = { name: req.body.case_name, anomalies: req.body.anomalies, revisions: new Map() };
  runs.set(id, run);
  res.status(201).json(status(id, run));
});
mock.get(`${prefix}/runs/:id`, (req, res) => {
  const run = runs.get(req.params.id);
  if (!run) { res.sendStatus(404); return; }
  res.json(status(req.params.id, run));
});
mock.get(`${prefix}/runs/:id/result`, (req, res) => {
  const run = runs.get(req.params.id);
  if (!run) { res.sendStatus(404); return; }
  res.json({ stages: steps.filter(step => run.revisions.has(step.step_id)).map(step => stage(run, step.step_id)) });
});

for (const action of ["run", "retry", "run-all"] as const) {
  const suffix: string = action === "run-all" ? "/run-all" : `/steps/:step/${action}`;
  mock.post(`${prefix}/runs/:id${suffix}`, (req, res) => {
    const params = req.params as { id: string; step?: string };
    const run = runs.get(params.id);
    const selected = steps.filter(step => action === "run-all" ? !run?.revisions.has(step.step_id) : step.step_id === params.step);
    if (!run || (!selected.length && action !== "run-all")) { res.sendStatus(404); return; }
    res.type("text/event-stream");
    res.flushHeaders();
    for (const step of selected) {
      run.revisions.set(step.step_id, (run.revisions.get(step.step_id) ?? 0) + 1);
      const event = { type: "step_done", ...stage(run, step.step_id), next_step: status(params.id, run).current_step };
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    }
    if (action === "run-all") {
      res.write(`data: ${JSON.stringify({ type: "run_all_done", ...status(params.id, run) })}\n\n`);
    }
    res.end();
  });
}
mock.post(`${prefix}/runs/:id/cancel`, (_req, res) => res.json({ status: "cancelled" }));
mock.post("/node-questions", (req, res) => res.json({
  answer: req.body.outputKey === "records"
    ? "本次核对了两条档案。档案 A 已归档到目录一，档案 B 待归档。"
    : "汇总结果为已归档一条、待归档一条。",
  presentation: { version: 1, revision: req.body.revision ?? 0, blocks: [table] },
}));
mock.post("/entities", (req, res) => {
  const node = graph.data.nodes.find(node => node.entityRef === req.body.entityRef);
  if (!node) { res.sendStatus(404); return; }
  res.json({ label: node.label, description: "本地联调用的档案实体。" });
});

const mockServer = mock.listen(0, host);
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
  HARNESS_API_HOST: host, HARNESS_API_PORT: String(apiPort),
  BUSINESS_LOCAL_LOGIN: "1", BUSINESS_AUTH_REQUIRED: "1", BUSINESS_PUBLIC_ORIGIN: browserOrigin,
  BUSINESS_RUN_DATA_DIR: runDirectory,
  DATA_PROVIDER: "mock", AGENT_MCP_MODE: "harness", HARNESS_BASE_URL: upstream, DEEP_ANALYSIS_PROXY_TARGET: upstream,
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
  const proxy = Object.fromEntries(["/api/session", "/api/auth", "/api/business", "/api/deep-analysis", "/api/health", "/api/harness", "/api/data", "/api/cloudmap"]
    .map(key => [key, { target: apiOrigin }]));
  const outDir = join(runDirectory, "browser");
  const config = { configLoader: "runner" as const, build: { outDir } };
  await build(config);
  await preview({ ...config, preview: { host, port: browserPort, strictPort: true, proxy } });
  console.log(`\n云图本地联调：${browserOrigin}\n云图账号 cloudmap / cloudmap，调试账号 admin / admin\n业务空间：${scope}\n`);
  process.once("SIGINT", () => process.exit(0));
  process.once("SIGTERM", () => process.exit(0));
} catch (error) {
  console.error(error);
  process.exit(1);
}
