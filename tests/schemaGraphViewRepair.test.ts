import assert from "node:assert/strict";
import { test } from "node:test";
import { isolateSchemaJson } from "../src/agent/schemaText.ts";
import { composeHarnessGoal } from "../server/composeAgentGoal.ts";
import { planGraphViewUpdate } from "../src/schema/schemaGraphViewRepair.ts";
import { MAP_2D_LINKAGE_UI_SCHEMA } from "../src/schema/uiSchema.ts";

test("composeHarnessGoal 关系图请求附加 graph-view 约束", () => {
  const goal = composeHarnessGoal("生成一个卫星与地面站之间的通信关系图。", null);
  assert.match(goal, /get_graph_view_definition/);
  assert.match(goal, /satelliteTopologyGraph/);
});

test("planGraphViewUpdate 为 baseline 追加 graph-view", () => {
  const plan = planGraphViewUpdate(MAP_2D_LINKAGE_UI_SCHEMA);
  assert.equal(plan.intent, "graph-view");
  assert.equal(plan.operations.length, 1);
  assert.equal(plan.operations[0]?.type, "ADD");
  assert.equal(plan.operations[0]?.component?.type, "graph-view");
});

test("正文含小片段 JSON 时仍能提取完整 UI Schema", () => {
  const schema = {
    version: "1.0",
    title: "卫星通信关系图",
    components: [
      {
        id: "g1",
        type: "graph-view",
        props: { title: "图" },
        bindings: { data: { source: "satelliteTopologyGraph", path: "graph" } },
      },
    ],
  };
  const noisy =
    '先说明：{"nodes":[]} 不是 Schema。\n' +
    JSON.stringify(schema) +
    "\n完毕。";
  const isolated = isolateSchemaJson(noisy, "final_answer");
  assert.equal(isolated.ok, true);
  if (isolated.ok) {
    assert.equal(JSON.parse(isolated.jsonText).title, "卫星通信关系图");
  }
});