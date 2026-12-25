import assert from "node:assert/strict";
import test from "node:test";
import { parseCloudMapPresentation } from "../shared/cloudMapPresentation.ts";
import { parseMapReplay } from "../shared/mapReplay.ts";
import {
  buildLocalCorridorGraph, buildLocalDemoDeliverables, buildLocalDemoStage,
  localAnomalies, localSteps,
} from "../scripts/cloudmapLocalDemoData.ts";
import { buildSdkPlanDocument } from "../src/cloudmap/cloudMapSdkPlanDocument.ts";
import { reportDocumentSchema } from "../src/schema/reportSchema.ts";

test("7310 轨迹异常案例至少 30 个异常节点且轨迹均可回放", () => {
  assert.ok(localAnomalies.length >= 30, `异常数 ${localAnomalies.length} 不足 30`);
  assert.equal(new Set(localAnomalies.map(item => item.id)).size, localAnomalies.length);
  for (const item of localAnomalies) {
    assert.equal("error" in parseMapReplay(item.mapReplay), false, `${item.id} 轨迹回放无效`);
  }
});

test("7310 流程为 5 步且每步结构化产物均通过 presentation 校验", () => {
  assert.equal(localSteps.length, 5);
  for (const step of localSteps) {
    const stage = buildLocalDemoStage(step.step_id);
    assert.equal(stage.status, "done");
    for (const [key, presentation] of Object.entries(stage.presentations)) {
      const parsed = parseCloudMapPresentation(presentation);
      assert.ok(parsed, `${step.step_id}.${key} 无法通过 presentation 校验`);
      assert.equal(parsed.rejected, 0, `${step.step_id}.${key} 存在被拒绝的 block`);
      assert.ok(parsed.blocks.length > 0);
    }
  }
});

test("轨迹异常关联图谱至少 30 个节点且最大 5 层关系", () => {
  const graph = buildLocalCorridorGraph();
  const ids = new Set(graph.nodes.map(node => node.id));
  assert.equal(ids.size, graph.nodes.length, "图谱节点 id 重复");
  assert.ok(graph.nodes.length >= 30, `图谱节点数 ${graph.nodes.length} 不足 30`);
  assert.equal(new Set(graph.edges.map(edge => edge.id)).size, graph.edges.length, "图谱边 id 重复");
  for (const edge of graph.edges) {
    assert.ok(ids.has(edge.source) && ids.has(edge.target), `边 ${edge.id} 引用了不存在的节点`);
  }
  const parsed = parseCloudMapPresentation({
    version: 1, revision: 0,
    blocks: [{ id: "corridor-graph", title: "轨迹异常五层关联图谱", type: "graph", data: graph }],
  });
  assert.ok(parsed);
  assert.equal(parsed.rejected, 0, "图谱不符合 CloudMapPresentation schema");

  // 拓扑排序求 DAG 最长路径边数，即最大关系层数。
  const indegree = new Map([...ids].map(id => [id, 0]));
  const outgoing = new Map([...ids].map(id => [id, [] as string[]]));
  for (const edge of graph.edges) {
    indegree.set(edge.target, (indegree.get(edge.target) ?? 0) + 1);
    outgoing.get(edge.source)!.push(edge.target);
  }
  const depth = new Map([...ids].map(id => [id, 0]));
  const queue = [...ids].filter(id => indegree.get(id) === 0);
  let visited = 0;
  while (queue.length) {
    const node = queue.shift()!;
    visited += 1;
    for (const next of outgoing.get(node)!) {
      depth.set(next, Math.max(depth.get(next) ?? 0, (depth.get(node) ?? 0) + 1));
      indegree.set(next, indegree.get(next)! - 1);
      if (indegree.get(next) === 0) queue.push(next);
    }
  }
  assert.equal(visited, ids.size, "图谱存在环，无法定义层级");
  const maxDepth = Math.max(...depth.values());
  assert.equal(maxDepth, 5, `最大关系层数为 ${maxDepth}，应为 5`);
});

test("最终步骤产出详细报告并通过 ReportDocument 校验", () => {
  const stage = buildLocalDemoStage(localSteps.at(-1)!.step_id);
  assert.ok(stage.deliverables?.blue_plan);
  assert.ok(stage.deliverables.blue_plan.length > 4000, "报告正文过短");
  assert.ok(stage.deliverables.blue_plan.includes("## 第 0 章"));
  assert.ok(stage.deliverables.blue_plan.includes("## 附录 H"));
  assert.equal(buildLocalDemoDeliverables().blue_plan, stage.deliverables.blue_plan);

  const document = buildSdkPlanDocument({
    kind: "blue",
    plan: stage.deliverables.blue_plan,
    runId: "local_demo_report",
    caseName: "轨迹异常深度分析样例",
    anomalyIds: localAnomalies.map(item => item.id),
  });
  const parsed = reportDocumentSchema.safeParse(document);
  assert.equal(parsed.success, true, parsed.success ? "" : parsed.error.message);
  assert.ok(document.sections.length >= 19);
  const body = document.sections.flatMap(section => section.blocks).map(block =>
    block.type === "paragraph" ? block.content : "").join("\n");
  assert.ok(body.includes("AN-TRK-032"), "报告正文应包含全部轨迹异常引用");
  assert.ok(body.includes("五层关系图谱"), "报告正文应包含五层图谱说明");
});
