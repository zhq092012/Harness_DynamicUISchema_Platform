import assert from "node:assert/strict";
import test from "node:test";
import { commitAgentSchemaIncrementally } from "../src/schema/schemaIncrementalCommit.ts";
import type { UISchema } from "../src/schema/uiSchema.ts";

const restorePieMessage =
  "重新增加卫星类型饼图，并恢复它与卫星表格之间的筛选联动。";

test("Agent 恢复饼图同时又新增 metric-fuel 时本地仅追加饼图", () => {
  const baseline: UISchema = {
    version: "1.0",
    title: "卫星态势监控",
    components: [
      {
        id: "bar-chart-type",
        type: "bar-chart",
        props: { title: "卫星类型分布", categoryField: "category", valueField: "count" },
        bindings: { data: { source: "satelliteTypeStats", path: "rows" } },
      },
      {
        id: "table-satellites",
        type: "data-table",
        props: {
          title: "卫星列表",
          rowKey: "id",
          columns: [{ field: "id", label: "编号" }],
        },
        bindings: { data: { source: "satelliteView", path: "filteredSatellites" } },
      },
    ],
  };

  const agentBroken: UISchema = {
    version: "1.0",
    title: "卫星态势监控",
    components: [
      ...baseline.components,
      {
        id: "pie-chart-type",
        type: "pie-chart",
        props: { title: "类型占比", categoryField: "category", valueField: "count" },
        bindings: { data: { source: "satelliteTypeStats", path: "rows" } },
        events: {
          "segment-click": {
            action: "setSatelliteTypeFilter",
            args: { type: "$event.category" },
          },
        },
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
    restorePieMessage,
  );
  assert.equal(result.ok, true);
  assert.equal(result.diagnostics.localSchemaRepairKind, "restore-pie");
  assert.equal(result.data?.components.length, 3);
  const pie = result.data?.components.find((c) => c.id === "pie-chart-type");
  assert.ok(pie);
  assert.equal(pie?.events?.["segment-click"]?.action, "setSatelliteTypeFilter");
  assert.ok(!result.data?.components.some((c) => c.id === "metric-fuel"));
});