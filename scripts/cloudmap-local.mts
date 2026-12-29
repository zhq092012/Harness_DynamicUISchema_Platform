import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { networkInterfaces, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import express from "express";
import { build, preview } from "vite";
import { localAnomalies } from "./cloudmapLocalDemoData.ts";
import {
  buildFlowStage, buildTaskMarkdown, buildTaskPresentation, conflictsByTask, flowConclusions,
  flowInteractionState, flowStatus, flowStageById, flowTaskById, localFlowStages,
  type LocalRun,
} from "./cloudmapFlowDemoData.ts";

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
  id: "records-table", type: "table", title: "异常核对清单",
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
  id: "records-graph", type: "graph", title: "流程任务关联图谱",
  data: (() => {
    const nodes = localFlowStages.flatMap((stage, index) => [
      { id: `STG-${index + 1}`, label: stage.name, type: "流程节点", entityRef: stage.step_id },
      ...stage.tasks.map((task, taskIndex) => ({
        id: `TASK-${index + 1}-${taskIndex + 1}`, label: task.name,
        type: "任务块", entityRef: task.id,
      })),
    ]);
    const edges = [
      ...localFlowStages.slice(1).map((_, index) => ({
        id: `STG-${index + 1}->STG-${index + 2}`,
        source: `STG-${index + 1}`, target: `STG-${index + 2}`, type: "流程流转",
      })),
      ...localFlowStages.flatMap((stage, index) => stage.tasks.slice(1).map((_, taskIndex) => ({
        id: `TASK-${index + 1}-${taskIndex + 1}->TASK-${index + 1}-${taskIndex + 2}`,
        source: `TASK-${index + 1}-${taskIndex + 1}`,
        target: `TASK-${index + 1}-${taskIndex + 2}`,
        type: "任务输入产出",
      }))),
    ];
    return { nodes, edges };
  })(),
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
const presets = [{ id: "trajectory-anomaly", case_name: "对抗推演与蓝方方案样例", count: localAnomalies.length }];
const flowSteps = localFlowStages.map(stage => ({
  step_id: stage.step_id, name: stage.name, calls: stage.calls,
  outputs: stage.outputs, requires: stage.requires, tasks: stage.tasks,
}));

mock.get(`${prefix}/bootstrap`, (_req, res) => res.json({
  service: "cloudmap-local-flow-mock", presets, steps: flowSteps,
  contract: { total_steps: localFlowStages.length, total_calls: localFlowStages.reduce((sum, stage) => sum + stage.tasks.length, 0) },
}));
mock.get(`${prefix}/preset`, (req, res) => {
  if (req.query.id !== presets[0].id) { res.sendStatus(404); return; }
  res.json({ ...presets[0], anomalies: localAnomalies });
});
mock.post(`${prefix}/runs`, (req, res) => {
  const id = `local_${randomUUID()}`;
  const run: LocalRun = {
    id, caseName: req.body.case_name, anomalies: req.body.anomalies,
    revisions: new Map(), resolvedConflicts: {}, selectedConclusions: [], chaptersWritten: false,
    createdAt: Date.now(),
  };
  runs.set(id, run);
  res.status(201).json(flowStatus(id, run));
});
mock.get(`${prefix}/runs/:id`, (req, res) => {
  const run = runs.get(req.params.id);
  if (!run) { res.sendStatus(404); return; }
  res.json(flowStatus(req.params.id, run));
});
mock.get(`${prefix}/runs/:id/result`, (req, res) => {
  const run = runs.get(req.params.id);
  if (!run) { res.sendStatus(404); return; }
  const completed = localFlowStages.every(stage => run.revisions.has(stage.step_id));
  const result = {
    stages: localFlowStages.filter(stage => run.revisions.has(stage.step_id))
      .map(stage => buildFlowStage(stage.step_id, run)),
    deliverables: completed ? buildFlowStage(localFlowStages.at(-1)!.step_id, run).deliverables
      : { blue_plan: "", red_plan: "", assessment: {} },
  };
  res.json(result);
});

for (const action of ["run", "retry", "run-all"] as const) {
  const suffix: string = action === "run-all" ? "/run-all" : `/steps/:step/${action}`;
  mock.post(`${prefix}/runs/:id${suffix}`, (req, res) => {
    const params = req.params as { id: string; step?: string };
    const run = runs.get(params.id);
    const selected = localFlowStages.filter(stage => action === "run-all"
      ? !run?.revisions.has(stage.step_id) : stage.step_id === params.step);
    if (!run || (!selected.length && action !== "run-all")) { res.sendStatus(404); return; }
    res.type("text/event-stream");
    res.flushHeaders();
    for (const stage of selected) {
      run.revisions.set(stage.step_id, (run.revisions.get(stage.step_id) ?? 0) + 1);
      const event = { type: "step_done", ...buildFlowStage(stage.step_id, run), next_step: flowStatus(params.id, run).current_step };
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    }
    if (action === "run-all") {
      res.write(`data: ${JSON.stringify({ type: "run_all_done", ...flowStatus(params.id, run) })}\n\n`);
    }
    res.end();
  });
}
mock.post(`${prefix}/runs/:id/cancel`, (_req, res) => res.json({ status: "cancelled" }));

/** 7310 专属交互：冲突消解与结论勾选写入蓝方方案 18 章节。 */
const localFlow = "/api/local-flow";
mock.get(`${localFlow}/flow`, (_req, res) => res.json({
  steps: flowSteps,
  conclusions: flowConclusions,
  conflicts: Object.fromEntries([...conflictsByTask].map(([taskId, list]) => [taskId, list])),
}));
mock.get(`${localFlow}/presentation`, (req, res) => {
  const task = flowTaskById.get(String(req.query.taskId ?? ""));
  if (!task) { res.sendStatus(404); return; }
  res.json({
    markdown: buildTaskMarkdown(task),
    presentation: buildTaskPresentation(task, Number(req.query.revision ?? 0)),
  });
});
mock.get(`${localFlow}/runs/:id/state`, (req, res) => {
  const run = runs.get(req.params.id);
  if (!run) { res.sendStatus(404); return; }
  res.json(flowInteractionState(run));
});
mock.post(`${localFlow}/runs/:id/conflicts`, (req, res) => {
  const run = runs.get(req.params.id);
  if (!run) { res.sendStatus(404); return; }
  const { taskId, mode, ids } = req.body ?? {};
  const conflicts = conflictsByTask.get(String(taskId));
  if (!conflicts) { res.status(400).json({ error: "未知冲突任务" }); return; }
  const resolved = mode === "auto"
    ? conflicts.filter(item => item.auto).map(item => item.id)
    : conflicts.filter(item => Array.isArray(ids) && ids.includes(item.id)).map(item => item.id);
  run.resolvedConflicts[String(taskId)] = resolved;
  const stage = localFlowStages.find(item => item.tasks.some(task => task.id === taskId));
  if (stage) run.revisions.set(stage.step_id, (run.revisions.get(stage.step_id) ?? 0) + 1);
  res.json({ ...flowInteractionState(run), resolved });
});
mock.post(`${localFlow}/runs/:id/chapters`, (req, res) => {
  const run = runs.get(req.params.id);
  if (!run) { res.sendStatus(404); return; }
  const ids = Array.isArray(req.body?.conclusionIds) ? req.body.conclusionIds.map(String) : [];
  run.selectedConclusions = flowConclusions.filter(item => ids.includes(item.id)).map(item => item.id);
  run.chaptersWritten = run.selectedConclusions.length > 0;
  for (const stage of [flowStageById.get("blue-plan-finalize"), flowStageById.get("comprehensive-assessment")]) {
    if (stage) run.revisions.set(stage.step_id, (run.revisions.get(stage.step_id) ?? 0) + 1);
  }
  res.json(flowInteractionState(run));
});
mock.get(`${localFlow}/runs/:id/plan`, (req, res) => {
  const run = runs.get(req.params.id);
  if (!run) { res.sendStatus(404); return; }
  const stage = buildFlowStage(localFlowStages.at(-1)!.step_id, run);
  res.json({ ...stage.deliverables, state: flowInteractionState(run) });
});

mock.post("/node-questions", (req, res) => {
  const { stepId, outputKey, revision } = req.body ?? {};
  const stage = flowStageById.get(String(stepId ?? ""));
  const task = stage?.tasks.find(item => item.outputKey === outputKey)
    ?? [...flowTaskById.values()].find(item => item.outputKey === outputKey);
  const presentation = task
    ? buildTaskPresentation(task, Number(revision ?? 0))
    : { version: 1 as const, revision: Number(revision ?? 0), blocks: [table, chart] };
  const answer = task
    ? `围绕「${task.name}」：输入 ${task.inputs.join("、")}；产出 ${task.outputs.join("、")}。当前结论已绑定到流程「${stage?.name ?? "分析"}」，可在节点属性中查看图表、图谱与 Markdown 明细。`
    : "已按 5 个流程节点、24 个任务块与 32 条轨迹异常完成结构化汇总，结论可由客户勾选写入蓝方方案 18 章节。";
  res.json({ answer, presentation });
});
mock.post("/entities", (req, res) => {
  const ref = String(req.body.entityRef ?? "");
  const node = graph.data.nodes.find(item => item.entityRef === ref);
  const task = flowTaskById.get(ref);
  const graphNode = [...flowTaskById.values()]
    .flatMap(item => buildTaskPresentation(item).blocks)
    .filter((block): block is { id: string; type: "graph"; data: { nodes: Array<{ id: string; label: string; entityRef?: string }> } } =>
      block.type === "graph")
    .flatMap(block => block.data.nodes)
    .find(item => item.entityRef === ref);
  if (!node && !task && !graphNode) { res.sendStatus(404); return; }
  res.json({
    label: node?.label ?? graphNode?.label ?? task?.name ?? ref,
    description: task
      ? `流程「${localFlowStages[task.stage].name}」任务：${task.name}。输入 ${task.inputs.join("；")}；产出 ${task.outputs.join("；")}。`
      : `本地 7310 对抗推演联调用的实体节点（${ref}），可在关联图谱中回溯到对应任务与产出。`,
  });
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
  CLOUDMAP_LOCAL_DEMO: "1", VITE_CLOUDMAP_LOCAL_DEMO: "1",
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
  const proxy = Object.fromEntries(["/api/session", "/api/auth", "/api/business", "/api/deep-analysis", "/api/local-flow",
    "/api/health", "/api/harness", "/api/data", "/api/cloudmap", "/offline_tiles", "/geo"]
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
