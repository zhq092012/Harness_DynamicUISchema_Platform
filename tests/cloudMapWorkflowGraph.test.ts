/**
 * Workflow 图投影和选择后的自动推进判断。
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  buildCloudMapWorkflowGraph,
  shouldAdvanceAfterSelection,
} from "../src/cloudmap/cloudMapWorkflowGraph.ts";
import type { CloudMapWorkflowBundle } from "../src/cloudmap/cloudMapWorkflowClient.ts";

const bundle: CloudMapWorkflowBundle = {
  run: {
    runId: "run_a",
    preparationId: "prep_a",
    scenarioId: "cloudmap",
    querySnapshotId: "qs_a",
    selectedAnomalyIds: ["anom_evt_663"],
    currentStage: "BLUE_PLAN",
    status: "WAITING_SELECTION",
    error: null,
    recovery: "NONE",
  },
  steps: [
    { stepId: "step_intent", stage: "INTENT_ANALYSIS", status: "SUCCEEDED", priorStatus: null, attempt: 1, error: null },
    { stepId: "step_blue", stage: "BLUE_PLAN", status: "FAILED", priorStatus: null, attempt: 1, error: "上游失败" },
  ],
  artifacts: [
    {
      artifactId: "art_intent",
      artifactType: "INTENT_CANDIDATE",
      stage: "INTENT_ANALYSIS",
      candidateId: "cand_intent_1",
      recordStatus: "ACTIVE",
      payload: { summary: "侦察意图", details: "详细说明" },
      dataQuality: { mock: true, source: "get_cloudmap_intent_candidates" },
    },
    {
      artifactId: "art_old",
      artifactType: "BLUE_PLAN_CANDIDATE",
      stage: "BLUE_PLAN",
      candidateId: "cand_old",
      recordStatus: "SUPERSEDED",
      payload: { summary: "旧蓝方" },
      dataQuality: { mock: true, source: "get_cloudmap_blue_plan_candidates" },
    },
  ],
  selections: [
    { selectionId: "sel_1", stage: "INTENT_ANALYSIS", selectedArtifactId: "art_intent", candidateId: "cand_intent_1", status: "ACTIVE" },
  ],
};

test("图节点状态来自当前 Run，失效产物不计入有效输出", () => {
  const graph = buildCloudMapWorkflowGraph(bundle);
  assert.deepEqual(graph.nodes.map((node) => node.id), ["SNAPSHOT", "INTENT_ANALYSIS", "BLUE_PLAN", "RED_PLAN", "RISK_ASSESSMENT"]);
  assert.equal(graph.nodes[1]?.status, "SUCCEEDED");
  assert.equal(graph.nodes[1]?.selectionId, "cand_intent_1");
  assert.equal(graph.nodes[2]?.status, "FAILED");
  assert.equal(graph.nodes[2]?.outputCount, 0);
  assert.equal(graph.edges.at(-1)?.to, "RISK_ASSESSMENT");
});

test("重复选择不推进，新选择才进入下一阶段", () => {
  assert.equal(shouldAdvanceAfterSelection("sel_1", "sel_1", "INTENT_ANALYSIS"), false);
  assert.equal(shouldAdvanceAfterSelection("sel_1", "sel_2", "INTENT_ANALYSIS"), true);
  assert.equal(shouldAdvanceAfterSelection(null, null, "BLUE_PLAN"), false);
  assert.equal(shouldAdvanceAfterSelection("sel_1", "sel_2", "RISK_ASSESSMENT"), false);
});
