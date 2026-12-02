import assert from "node:assert/strict";
import test from "node:test";
import { commitAgentSchemaIncrementally } from "../src/schema/schemaIncrementalCommit.ts";
import type { UISchema } from "../src/schema/uiSchema.ts";

const horizontalMessage =
  "将卫星类型柱状图改为横向柱状图，其他组件和数据绑定保持不变。";

const baseline: UISchema = {
  version: "1.0",
  title: "卫星态势",
  components: [
    {
      id: "bar-chart-type",
      type: "bar-chart",
      props: { title: "卫星类型分布", categoryField: "category", valueField: "count" },
      bindings: { data: { source: "satelliteTypeStats", path: "rows" } },
    },
    {
      id: "pie-chart-type",
      type: "pie-chart",
      props: { title: "占比" },
      bindings: { data: { source: "satelliteTypeStats", path: "rows" } },
    },
  ],
};

test("Agent 删饼图并新增 metric-fuel 时本地仅修补 orientation", () => {
  const agentBroken: UISchema = {
    version: "1.0",
    title: "卫星态势",
    components: [
      {
        id: "bar-chart-type",
        type: "bar-chart",
        props: {
          title: "卫星类型分布",
          categoryField: "category",
          valueField: "count",
          orientation: "horizontal",
        },
        bindings: { data: { source: "satelliteTypeStats", path: "rows" } },
      },
      {
        id: "metric-fuel",
        type: "metric-card",
        props: { title: "燃料", unit: "%", status: "warning" },
        bindings: { value: { source: "satelliteFuelData", path: "level" } },
      },
    ],
  };

  const result = commitAgentSchemaIncrementally(
    JSON.stringify(agentBroken),
    baseline,
    horizontalMessage,
  );
  assert.equal(result.ok, true);
  assert.equal(result.diagnostics.localSchemaRepairKind, "horizontal-bar");
  assert.equal(result.data?.components.length, 2);
  assert.ok(result.data?.components.some((c) => c.id === "pie-chart-type"));
  assert.ok(!result.data?.components.some((c) => c.id === "metric-fuel"));
  const bar = result.data?.components.find((c) => c.id === "bar-chart-type");
  assert.equal(bar?.props.orientation, "horizontal");
});