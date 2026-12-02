import assert from "node:assert/strict";
import test from "node:test";
import { commitAgentSchemaIncrementally } from "../src/schema/schemaIncrementalCommit.ts";
import type { UISchema } from "../src/schema/uiSchema.ts";

const deletePieMessage = "删除饼图，保留其他所有组件及交互关系。";

/** 与截图相近：9 个组件含 pie-chart-type */
function makeBaseline(): UISchema {
  const metric = (id: string, title: string) => ({
    id,
    type: "metric-card" as const,
    props: { title, unit: "颗", status: "normal" as const },
    bindings: { value: { source: "satelliteOverview", path: "total" as const } },
  });
  return {
    version: "1.0",
    title: "卫星态势监控",
    components: [
      metric("metric-total", "卫星总数"),
      metric("metric-normal", "正常"),
      metric("metric-abnormal", "异常"),
      metric("metric-coverage", "覆盖率"),
      {
        id: "bar-chart-type",
        type: "bar-chart",
        props: { title: "卫星类型分布", categoryField: "category", valueField: "count" },
        bindings: { data: { source: "satelliteTypeStats", path: "rows" } },
      },
      {
        id: "pie-chart-type",
        type: "pie-chart",
        props: { title: "类型占比" },
        bindings: { data: { source: "satelliteTypeStats", path: "rows" } },
      },
      {
        id: "table-satellites",
        type: "data-table",
        props: {
          title: "列表",
          columns: [{ field: "id", label: "ID" }],
        },
        bindings: { data: { source: "satelliteInventory", path: "rows" } },
      },
      {
        id: "map-2d-satellites",
        type: "map-2d",
        props: { title: "地图" },
        bindings: {
          featureCollection: { source: "satelliteMapData", path: "featureCollection" },
        },
      },
      {
        id: "line-chart-trend",
        type: "line-chart",
        props: {
          title: "趋势",
          xField: "date",
          series: [{ field: "value", name: "值" }],
        },
        bindings: { data: { source: "satelliteTrend", path: "rows" } },
      },
    ],
  };
}

test("Agent 删饼图但又新增 metric-fuel 时本地仅删饼图", () => {
  const baseline = makeBaseline();
  const agentBroken: UISchema = {
    version: "1.0",
    title: "卫星态势监控",
    components: baseline.components
      .filter((component) => component.type !== "pie-chart")
      .concat([
        {
          id: "metric-fuel",
          type: "metric-card",
          props: { title: "燃料", unit: "%", status: "warning" },
          bindings: { value: { source: "satelliteFuelData", path: "level" } },
        },
      ]),
  };

  const result = commitAgentSchemaIncrementally(
    JSON.stringify(agentBroken),
    baseline,
    deletePieMessage,
  );
  assert.equal(result.ok, true);
  assert.equal(result.diagnostics.localSchemaRepairKind, "delete-pie");
  assert.equal(result.data?.components.length, 8);
  assert.ok(!result.data?.components.some((c) => c.type === "pie-chart"));
  assert.ok(!result.data?.components.some((c) => c.id === "metric-fuel"));
  assert.ok(result.data?.components.some((c) => c.id === "bar-chart-type"));
});