/**
 * 云图 Workflow：Run、Step、Artifact、Selection 和阶段推进。
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import express from "express";
import { createServer } from "node:http";
import { FileWorkflowRepository, MemoryWorkflowRepository, type WorkflowRepository } from "../server/cloudmap/workflowRepository.ts";
import { emptyWorkflowDatabase, type WorkflowDatabase } from "../server/cloudmap/workflowModel.ts";
import { canApplyStageResult, WorkflowRuleError, WorkflowService } from "../server/cloudmap/workflowService.ts";
import { registerCloudMapWorkflowRoutes } from "../server/cloudmapWorkflowRoutes.ts";
import type { WorkflowRunCreateInput } from "../server/cloudmap/workflowModel.ts";

const handoff: WorkflowRunCreateInput = {
  preparationId: "prep_1",
  scenarioId: "cloudmap",
  querySnapshotId: "qs_1",
  selectedAnomalyIds: ["anom_evt_663"],
  sourceMock: false,
  sourceSystem: "upstream",
};

test("创建 Run、隔离、幂等，且 preparationId 不是 runId", async () => {
  const { service } = harness();
  const first = await service.createRun(handoff);
  const second = await service.createRun(handoff);
  const other = await service.createRun({ ...handoff, preparationId: "prep_2", querySnapshotId: "qs_2" });
  assert.equal(first.runId, second.runId);
  assert.notEqual(first.runId, first.preparationId);
  assert.notEqual(first.runId, other.runId);
  const artifacts = await service.getRunArtifacts(first.runId);
  assert.equal(artifacts[0]?.artifactType, "ANOMALY_SNAPSHOT");
  assert.equal(artifacts[0]?.dataQuality.mock, false);
  assert.equal((await service.getRunArtifacts(other.runId)).length, 1);
});

test("不能跳过阶段；失败可重试；空候选不能进入下一阶段", async () => {
  const calls: string[] = [];
  const { service } = harness(async (name) => {
    calls.push(name);
    if (name === "get_cloudmap_intent_candidates") {
      return envelope([]);
    }
    return envelope([candidate("art_blue", "blue_1", "BLUE_PLAN")]);
  });
  const run = await service.createRun(handoff);
  await assert.rejects(() => service.executeStage(run.runId, "BLUE_PLAN"), (error: unknown) => {
    assert.equal((error as WorkflowRuleError).statusCode, 409);
    return true;
  });
  const intent = await service.executeStage(run.runId, "INTENT_ANALYSIS");
  assert.equal(intent.step.status, "SUCCEEDED");
  assert.equal(intent.step.outputArtifactIds.length, 0);
  await assert.rejects(() => service.executeStage(run.runId, "BLUE_PLAN"), (error: unknown) => {
    assert.equal((error as WorkflowRuleError).statusCode, 409);
    return true;
  });
  assert.deepEqual(calls, ["get_cloudmap_intent_candidates"]);
});

test("成功产物关联 Run 和 Step，mock 来自候选数据", async () => {
  const { service } = harness(async () => envelope([candidate("art_intent", "intent_1", "INTENT", false)]));
  const run = await service.createRun(handoff);
  const executed = await service.executeStage(run.runId, "INTENT_ANALYSIS");
  const artifacts = await service.getRunArtifacts(run.runId);
  const intent = artifacts.find((item) => item.artifactId === "art_intent");
  assert.equal(intent?.runId, run.runId);
  assert.equal(intent?.stepId, executed.step.stepId);
  assert.equal(intent?.sourceArtifactIds.length, 1);
  assert.equal(intent?.dataQuality.mock, false);
  const again = await service.executeStage(run.runId, "INTENT_ANALYSIS");
  assert.equal(again.idempotent, true);
});

test("工具失败把 Step 标为 FAILED，重试才会再次调用", async () => {
  let failed = true;
  const calls: string[] = [];
  const { service } = harness(async (name) => {
    calls.push(name);
    if (failed) {
      throw new Error("upstream unavailable");
    }
    return envelope([candidate("art_intent", "intent_1", "INTENT", true)]);
  });
  const run = await service.createRun(handoff);
  await assert.rejects(() => service.executeStage(run.runId, "INTENT_ANALYSIS"), /upstream unavailable/);
  const failedSteps = await service.getRunSteps(run.runId);
  assert.equal(failedSteps[0]?.status, "FAILED");
  assert.equal((await service.getRun(run.runId)).recovery, "RETRY_AVAILABLE");
  await assert.rejects(() => service.executeStage(run.runId, "INTENT_ANALYSIS"), /请使用重试/);
  failed = false;
  const retried = await service.retryStage(run.runId, "INTENT_ANALYSIS");
  assert.equal(retried.step.status, "SUCCEEDED");
  assert.equal(retried.step.attempt, 2);
  assert.deepEqual(calls, ["get_cloudmap_intent_candidates", "get_cloudmap_intent_candidates"]);
});

test("只能选择当前 Artifact；换上游后下游失效但历史还在", async () => {
  const { service } = harness(async (name) => {
    if (name === "get_cloudmap_intent_candidates") {
      return envelope([
        candidate("art_intent_a", "intent_a", "INTENT", true),
        candidate("art_intent_b", "intent_b", "INTENT", true),
      ]);
    }
    if (name === "get_cloudmap_blue_plan_candidates") {
      return envelope([candidate("art_blue", "blue_1", "BLUE_PLAN", true)]);
    }
    throw new Error(`不应调用 ${name}`);
  });
  const run = await service.createRun(handoff);
  await service.executeStage(run.runId, "INTENT_ANALYSIS");
  await assert.rejects(() => service.selectCandidate(run.runId, "missing"), (error: unknown) => {
    assert.equal((error as WorkflowRuleError).statusCode, 404);
    return true;
  });
  await service.selectCandidate(run.runId, "art_intent_a");
  await service.executeStage(run.runId, "BLUE_PLAN");
  await service.selectCandidate(run.runId, "art_blue");
  await service.selectCandidate(run.runId, "art_intent_b");
  const steps = await service.getRunSteps(run.runId);
  const blue = steps.find((step) => step.stage === "BLUE_PLAN");
  assert.equal(blue?.status, "CANCELLED");
  assert.equal(blue?.priorStatus, "SUCCEEDED");
  const selections = await service.getRunSelections(run.runId);
  assert.equal(selections.find((item) => item.candidateId === "blue_1")?.status, "SUPERSEDED");
  assert.equal(selections.find((item) => item.candidateId === "intent_a")?.status, "SUPERSEDED");
  assert.equal(selections.find((item) => item.candidateId === "intent_b")?.status, "ACTIVE");
  const artifacts = await service.getRunArtifacts(run.runId);
  assert.equal(artifacts.find((item) => item.artifactId === "art_blue")?.recordStatus, "SUPERSEDED");
});

test("并发执行同一个阶段只调用一次工具，且不调用风险评估", async () => {
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const calls: string[] = [];
  const { service } = harness(async (name) => {
    calls.push(name);
    await gate;
    return envelope([candidate("art_intent", "intent_1", "INTENT", true)]);
  });
  const run = await service.createRun(handoff);
  const first = service.executeStage(run.runId, "INTENT_ANALYSIS");
  const second = service.executeStage(run.runId, "INTENT_ANALYSIS");
  release?.();
  const [left, right] = await Promise.all([first, second]);
  assert.equal(calls.filter((name) => name === "get_cloudmap_risk_assessment").length, 0);
  assert.equal(calls.filter((name) => name === "get_cloudmap_intent_candidates").length, 1);
  assert.equal(left.step.stepId, right.step.stepId);
});

test("文件库刷新后仍能读回 Run、Step、Artifact 和 Selection", async () => {
  const directory = mkdtempSync(path.join(tmpdir(), "cloudmap-workflow-"));
  const file = path.join(directory, "store.json");
  const first = new WorkflowService(new FileWorkflowRepository(file), async () => envelope([
    candidate("art_intent", "intent_1", "INTENT", true),
  ]));
  const run = await first.createRun(handoff);
  await first.executeStage(run.runId, "INTENT_ANALYSIS");
  await first.selectCandidate(run.runId, "art_intent");
  const restored = new WorkflowService(new FileWorkflowRepository(file), async () => {
    throw new Error("恢复不应该调用工具");
  });
  const loaded = await restored.getRun(run.runId);
  assert.equal(loaded.currentStage, "BLUE_PLAN");
  assert.equal((await restored.getRunSteps(run.runId))[0]?.status, "SUCCEEDED");
  assert.equal((await restored.getRunArtifacts(run.runId)).some((item) => item.artifactId === "art_intent"), true);
  assert.equal((await restored.getRunSelections(run.runId))[0]?.status, "ACTIVE");
});

test("HTTP 创建和非法推进返回业务状态码", async () => {
  const service = new WorkflowService(new MemoryWorkflowRepository(), async () => {
    throw new Error("这个测试不应执行阶段工具");
  });
  const app = express();
  app.use(express.json());
  registerCloudMapWorkflowRoutes(app, service);
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("没有测试端口");
  }
  try {
    const created = await fetch(`http://127.0.0.1:${address.port}/api/cloudmap/workflow/runs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(handoffBody()),
    });
    assert.equal(created.status, 200);
    const run = (await created.json()) as { runId: string };
    const rejected = await fetch(`http://127.0.0.1:${address.port}/api/cloudmap/workflow/runs/${run.runId}/stages/RED_PLAN/execute`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    assert.equal(rejected.status, 409);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

/**
 * @param callTool - 假 MCP
 */
test("没有红方选择时不能评估；成功后完成 Run，并在上游变化后保留失效结果", async () => {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const { service } = harness(async (name, args) => {
    calls.push({ name, args });
    if (name === "get_cloudmap_intent_candidates") {
      return envelope([candidate("art_intent", "intent_1", "INTENT", false)]);
    }
    if (name === "get_cloudmap_blue_plan_candidates") {
      return envelope([candidate("art_blue", "blue_1", "BLUE_PLAN", false)]);
    }
    if (name === "get_cloudmap_red_plan_candidates") {
      return envelope([
        candidate("art_red_a", "red_a", "RED_PLAN", false),
        candidate("art_red_b", "red_b", "RED_PLAN", false),
      ]);
    }
    if (name === "get_cloudmap_risk_assessment") {
      return envelope([assessment("art_risk", false)]);
    }
    throw new Error(`意外工具 ${name}`);
  });
  const run = await service.createRun(handoff);
  await assert.rejects(() => service.executeStage(run.runId, "RISK_ASSESSMENT"), (error: unknown) => {
    assert.equal((error as WorkflowRuleError).statusCode, 409);
    return true;
  });
  await service.executeStage(run.runId, "INTENT_ANALYSIS");
  await service.selectCandidate(run.runId, "art_intent");
  await service.executeStage(run.runId, "BLUE_PLAN");
  await service.selectCandidate(run.runId, "art_blue");
  await service.executeStage(run.runId, "RED_PLAN");
  await service.selectCandidate(run.runId, "art_red_a");
  assert.equal((await service.getRun(run.runId)).currentStage, "RISK_ASSESSMENT");
  const assessed = await service.executeStage(run.runId, "RISK_ASSESSMENT");
  assert.equal(assessed.step.status, "SUCCEEDED");
  assert.equal((await service.getRun(run.runId)).status, "COMPLETED");
  const risk = (await service.getRunArtifacts(run.runId)).find((item) => item.artifactId === "art_risk");
  assert.equal(risk?.artifactType, "RISK_ASSESSMENT");
  assert.equal(risk?.dataQuality.mock, false);
  assert.deepEqual(risk?.sourceArtifactIds, ["art_intent", "art_blue", "art_red_a"]);
  const riskCall = calls.find((call) => call.name === "get_cloudmap_risk_assessment");
  assert.deepEqual(riskCall?.args, {
    scenarioId: "cloudmap",
    selectedIntentCandidateId: "intent_1",
    selectedBluePlanCandidateId: "blue_1",
    selectedRedPlanCandidateId: "red_a",
  });
  const repeat = await service.executeStage(run.runId, "RISK_ASSESSMENT");
  assert.equal(repeat.idempotent, true);
  assert.equal(calls.filter((call) => call.name === "get_cloudmap_risk_assessment").length, 1);
  await service.selectCandidate(run.runId, "art_red_b");
  const after = await service.getRunArtifacts(run.runId);
  const oldRisk = after.find((item) => item.artifactId === "art_risk");
  assert.equal(oldRisk?.recordStatus, "SUPERSEDED");
  assert.equal((await service.getRun(run.runId)).status, "ACTIVE");
});

test("两个 Run 并行创建都保留，相同候选不会串 Run，重复选择不取消下游", async () => {
  const repository = new DelayRepository();
  const service = new WorkflowService(repository, async () => envelope([
    candidate("art_shared", "cand_shared", "INTENT", true),
  ]));
  const [runA, runB] = await Promise.all([
    service.createRun(handoff),
    service.createRun({ ...handoff, preparationId: "prep_b", querySnapshotId: "qs_b", selectedAnomalyIds: ["anom_evt_701"] }),
  ]);
  assert.notEqual(runA.runId, runB.runId);
  assert.equal((await service.listRuns()).length, 2);
  await service.executeStage(runA.runId, "INTENT_ANALYSIS");
  await service.executeStage(runB.runId, "INTENT_ANALYSIS");
  await service.selectCandidate(runA.runId, "art_shared");
  await service.selectCandidate(runB.runId, "art_shared");
  const selectionsA = await service.getRunSelections(runA.runId);
  const selectionsB = await service.getRunSelections(runB.runId);
  assert.equal(selectionsA.length, 1);
  assert.equal(selectionsB.length, 1);
  assert.notEqual(selectionsA[0]?.selectionId, selectionsB[0]?.selectionId);
  await service.selectCandidate(runA.runId, "art_shared");
  assert.equal((await service.getRunSelections(runA.runId)).length, 1);
  assert.equal((await service.getRun(runB.runId)).currentStage, "BLUE_PLAN");
  assert.equal((await service.getRunSelections(runB.runId)).every((item) => item.runId === runB.runId), true);
});

test("过期的工具结果不能覆盖已取消的 Step，损坏文件不能当成空库", async () => {
  assert.equal(canApplyStageResult({ status: "RUNNING", attempt: 2 } as never, 2), true);
  assert.equal(canApplyStageResult({ status: "CANCELLED", attempt: 2 } as never, 2), false);
  const repository = new CancelOnFirstSaveRepository();
  const service = new WorkflowService(repository, async () => envelope([
    candidate("art_late", "cand_late", "INTENT", true),
  ]));
  const run = await service.createRun(handoff);
  const executed = await service.executeStage(run.runId, "INTENT_ANALYSIS");
  assert.equal(executed.step.status, "CANCELLED");
  assert.equal((await service.getRunArtifacts(run.runId)).some((item) => item.artifactId === "art_late"), false);
  const directory = mkdtempSync(path.join(tmpdir(), "cloudmap-broken-"));
  const file = path.join(directory, "store.json");
  writeFileSync(file, "{\"runs\":[]}", "utf8");
  await assert.rejects(() => new FileWorkflowRepository(file).load(), /结构不完整/);
});

test("分析工作区在自身容器内滚动，不改全局页面滚动", () => {
  const panel = readFileSync(new URL("../src/cloudmap/CloudMapWorkflowPanel.vue", import.meta.url), "utf8");
  const workspace = readFileSync(new URL("../src/cloudmap/CloudMapWorkspace.vue", import.meta.url), "utf8");
  assert.match(panel, /\.flow__scroll[\s\S]*overflow-y:\s*auto/);
  assert.match(panel, /min-height:\s*0/);
  assert.match(workspace, /\.cloudmap-workspace[\s\S]*overflow:\s*hidden/);
  assert.doesNotMatch(workspace, /useCloudMapPreparation/);
  assert.doesNotMatch(workspace, /loadScenario/);
  const board = readFileSync(new URL("../src/cloudmap/CloudMapChatBoard.vue", import.meta.url), "utf8");
  assert.match(board, /buildCloudMapAnalysisGraph/);
  assert.match(board, /CloudMapMapView/);
  assert.doesNotMatch(board, /useCloudMapPreparation/);
  assert.doesNotMatch(panel, /body\s*\{[^}]*overflow/);
});

test("风险评估失败可重试，空结果不完成 Run", async () => {
  let mode: "fail" | "empty" | "ok" = "fail";
  const { service } = harness(async (name) => {
    if (name === "get_cloudmap_risk_assessment") {
      if (mode === "fail") {
        throw new Error("assessment upstream unavailable");
      }
      if (mode === "empty") {
        return envelope([]);
      }
      return envelope([assessment("art_risk", true)]);
    }
    if (name === "get_cloudmap_intent_candidates") {
      return envelope([candidate("art_intent", "intent_1", "INTENT", true)]);
    }
    if (name === "get_cloudmap_blue_plan_candidates") {
      return envelope([candidate("art_blue", "blue_1", "BLUE_PLAN", true)]);
    }
    return envelope([candidate("art_red", "red_1", "RED_PLAN", true)]);
  });
  const run = await service.createRun(handoff);
  await service.executeStage(run.runId, "INTENT_ANALYSIS");
  await service.selectCandidate(run.runId, "art_intent");
  await service.executeStage(run.runId, "BLUE_PLAN");
  await service.selectCandidate(run.runId, "art_blue");
  await service.executeStage(run.runId, "RED_PLAN");
  await service.selectCandidate(run.runId, "art_red");
  await assert.rejects(() => service.executeStage(run.runId, "RISK_ASSESSMENT"), /assessment upstream unavailable/);
  assert.equal((await service.getRunSteps(run.runId)).find((step) => step.stage === "RISK_ASSESSMENT")?.status, "FAILED");
  assert.equal((await service.getRun(run.runId)).recovery, "RETRY_AVAILABLE");
  mode = "empty";
  const empty = await service.retryStage(run.runId, "RISK_ASSESSMENT");
  assert.equal(empty.step.status, "SUCCEEDED");
  assert.equal((await service.getRun(run.runId)).status, "ACTIVE");
  mode = "ok";
  const done = await service.executeStage(run.runId, "RISK_ASSESSMENT");
  assert.equal(done.idempotent, true);
});

function harness(callTool?: (name: string, args: Record<string, unknown>) => Promise<unknown>) {
  return {
    service: new WorkflowService(
      new MemoryWorkflowRepository(),
      callTool ?? (async () => envelope([candidate("art_intent", "intent_1", "INTENT", true)])),
    ),
  };
}

/**
 * @param items - 候选
 */
function envelope(items: unknown[]) {
  return { status: "success", data: { artifacts: items }, error: null };
}

/**
 * @param artifactId - MCP artifactId
 * @param candidateId - 候选 ID
 * @param artifactType - MCP 类型
 * @param mock - 数据质量标记
 */
function candidate(artifactId: string, candidateId: string, artifactType: string, mock = true) {
  return {
    artifactId,
    candidateId,
    artifactType,
    summary: candidateId,
    confidence: 70,
    details: "详情",
    dataQuality: { mock, inferred: true },
  };
}

function assessment(artifactId: string, mock: boolean) {
  return {
    artifactId,
    artifactType: "ASSESSMENT",
    summary: "评估摘要",
    details: "评估详情",
    dataQuality: { mock, inferred: true },
    assessment: {
      spatiotemporalCheck: { status: "REVIEW", summary: "需要复核" },
      criteriaValidation: { status: "PASS", summary: "准则通过" },
      riskFindings: [{ title: "窗口重叠", description: "时间窗重叠", severity: "MEDIUM" }],
    },
  };
}

/**
 * @returns HTTP 创建体
 */
class DelayRepository implements WorkflowRepository {
  private database: WorkflowDatabase = emptyWorkflowDatabase();

  async load(): Promise<WorkflowDatabase> {
    return structuredClone(this.database);
  }

  async save(database: WorkflowDatabase): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 15));
    this.database = structuredClone(database);
  }
}

class CancelOnFirstSaveRepository implements WorkflowRepository {
  private database: WorkflowDatabase = emptyWorkflowDatabase();

  async load(): Promise<WorkflowDatabase> {
    return structuredClone(this.database);
  }

  async save(database: WorkflowDatabase): Promise<void> {
    const copy = structuredClone(database);
    const running = copy.steps.find((step) => step.status === "RUNNING");
    if (running) {
      running.priorStatus = "RUNNING";
      running.status = "CANCELLED";
      running.error = "上游选择已变化";
    }
    this.database = copy;
  }
}

function handoffBody() {
  return {
    preparationId: handoff.preparationId,
    scenarioId: handoff.scenarioId,
    querySnapshotId: handoff.querySnapshotId,
    selectedAnomalyIds: handoff.selectedAnomalyIds,
    source: { mock: handoff.sourceMock, system: handoff.sourceSystem, tool: "query_cloudmap_anomalies", datasetVersion: null },
  };
}
