import assert from "node:assert/strict";
import test from "node:test";
import {
  buildStepOrchestration,
  highlightStepOrchestration,
  inputCandidatesForStep,
  type StepLike,
} from "../src/cloudmap/cloudMapStepOrchestration.ts";

const steps: StepLike[] = [
  { step_id: "s1", name: "异常接入", outputs: ["a", "b"], requires: [] },
  { step_id: "s2", name: "模式聚类", outputs: ["c"], requires: ["a", "b"] },
  { step_id: "s3", name: "走廊重建", outputs: ["d"], requires: ["c"] },
  { step_id: "s4", name: "风险研判", outputs: ["e"], requires: ["d", "unknown"] },
];

test("根据 outputs 与 requires 推导步骤依赖边", () => {
  const graph = buildStepOrchestration(steps);
  assert.deepEqual(graph.edges.map(edge => edge.id), ["s1-s2", "s2-s3", "s3-s4"]);
  assert.equal(graph.edges[0].label, "a");
});

test("选中步骤高亮直接上级、直接下级与相连边", () => {
  const graph = buildStepOrchestration(steps);
  const highlight = highlightStepOrchestration(graph, "s2");
  assert.deepEqual([...highlight.nodes].sort(), ["s1", "s2", "s3"]);
  assert.deepEqual([...highlight.edges].sort(), ["s1-s2", "s2-s3"]);
});

test("未选中步骤时不弱化任何节点与连线", () => {
  const graph = buildStepOrchestration(steps);
  const highlight = highlightStepOrchestration(graph, "");
  assert.deepEqual([...highlight.nodes].sort(), ["s1", "s2", "s3", "s4"]);
  assert.deepEqual([...highlight.edges].sort(), ["s1-s2", "s2-s3", "s3-s4"]);
});

test("执行输入候选标注来源步骤名称", () => {
  assert.deepEqual(inputCandidatesForStep(steps, "s4"), [
    { key: "d", from: "走廊重建" },
    { key: "unknown", from: "案例输入" },
  ]);
  assert.deepEqual(inputCandidatesForStep(steps, "missing"), []);
});
