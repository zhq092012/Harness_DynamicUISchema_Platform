import assert from "node:assert/strict";
import test from "node:test";
import { commitAgentSchemaIncrementally } from "../src/schema/schemaIncrementalCommit.ts";
import type { UISchema } from "../src/schema/uiSchema.ts";

const verticalMessage = "将柱状图改回竖向排列";

function makeFullBaseline(orientation: "horizontal" | "vertical" = "horizontal"): UISchema {
  return {
    version: "1.0",
    title: "卫星态势监控",
    components: [
      {
        id: "metric-total",
        type: "metric-card",
        props: { title: "总数", unit: "颗", status: "normal" },
        bindings: { value: { source: "satelliteOverview", path: "total" } },
      },
      {
        id: "bar-chart-type",
        type: "bar-chart",
        props: {
          title: "卫星类型分布",
          categoryField: "category",
          valueField: "count",
          orientation,
        },
        bindings: { data: { source: "satelliteTypeStats", path: "rows" } },
      },
      {
        id: "pie-chart-type",
        type: "pie-chart",
        props: { title: "占比", categoryField: "category", valueField: "count" },
        bindings: { data: { source: "satelliteTypeStats", path: "rows" } },
      },
      {
        id: "table-satellites",
        type: "data-table",
        props: {
          title: "列表",
          rowKey: "id",
          columns: [{ field: "id", label: "编号" }],
        },
        bindings: { data: { source: "satelliteView", path: "filteredSatellites" } },
      },
    ],
  };
}

function agentWithFuel(
  baseline: UISchema,
  barOrientation: "vertical" | "horizontal",
): UISchema {
  const components = baseline.components
    .map((component) => {
      if (component.id === "bar-chart-type") {
        return {
          ...component,
          props: { ...component.props, orientation: barOrientation },
        };
      }
      return component;
    })
    .concat([
      {
        id: "metric-fuel",
        type: "metric-card" as const,
        props: { title: "燃料", unit: "%", status: "warning" as const },
        bindings: { value: { source: "satelliteFuelData", path: "level" } },
      },
    ]);
  return { ...baseline, components };
}

test("测试 1：正常恢复竖向", () => {
  const baseline = makeFullBaseline("horizontal");
  const agent: UISchema = {
    ...baseline,
    components: baseline.components.map((component) =>
      component.id === "bar-chart-type"
        ? {
            ...component,
            props: { ...component.props, orientation: "vertical" },
          }
        : component,
    ),
  };
  const result = commitAgentSchemaIncrementally(
    JSON.stringify(agent),
    baseline,
    verticalMessage,
  );
  assert.equal(result.ok, true);
  assert.equal(
    result.data?.components.find((c) => c.id === "bar-chart-type")?.props.orientation,
    "vertical",
  );
});

test("测试 2：Agent 新增 metric-fuel 时本地修补", () => {
  const baseline = makeFullBaseline("horizontal");
  const agent = agentWithFuel(baseline, "vertical");
  const result = commitAgentSchemaIncrementally(
    JSON.stringify(agent),
    baseline,
    verticalMessage,
  );
  assert.equal(result.ok, true);
  assert.equal(result.diagnostics.localSchemaRepairKind, "vertical-bar");
  assert.ok(!result.data?.components.some((c) => c.id === "metric-fuel"));
  assert.deepEqual(
    result.data?.components.map((c) => c.id),
    baseline.components.map((c) => c.id),
  );
  assert.ok(result.diagnostics.agentUnauthorizedComponentIds?.includes("metric-fuel"));
});

test("测试 3：Agent 删除饼图或表格时保留 baseline 组件", () => {
  const baseline = makeFullBaseline("horizontal");
  const agent: UISchema = {
    version: "1.0",
    title: "卫星态势监控",
    components: [
      {
        id: "bar-chart-type",
        type: "bar-chart",
        props: {
          title: "卫星类型分布",
          categoryField: "category",
          valueField: "count",
          orientation: "vertical",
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
    JSON.stringify(agent),
    baseline,
    verticalMessage,
  );
  assert.equal(result.ok, true);
  assert.ok(result.data?.components.some((c) => c.id === "pie-chart-type"));
  assert.ok(result.data?.components.some((c) => c.id === "table-satellites"));
});

test("测试 4：其他组件 bindings 保持原样", () => {
  const baseline = makeFullBaseline("horizontal");
  const agent = agentWithFuel(baseline, "vertical");
  agent.components = agent.components.map((component) => {
    if (component.id === "table-satellites") {
      return {
        ...component,
        bindings: { data: { source: "satelliteFuelData", path: "rows" } },
      };
    }
    return component;
  });
  const result = commitAgentSchemaIncrementally(
    JSON.stringify(agent),
    baseline,
    verticalMessage,
  );
  assert.equal(result.ok, true);
  const table = result.data?.components.find((c) => c.id === "table-satellites");
  assert.equal(table?.bindings?.data?.source, "satelliteView");
});

test("测试 5：页面无柱状图时拒绝", () => {
  const baseline: UISchema = {
    version: "1.0",
    title: "页",
    components: [
      {
        id: "metric-total",
        type: "metric-card",
        props: { title: "总数", unit: "颗", status: "normal" },
        bindings: { value: { source: "satelliteOverview", path: "total" } },
      },
    ],
  };
  const result = commitAgentSchemaIncrementally(
    JSON.stringify(baseline),
    baseline,
    verticalMessage,
  );
  assert.equal(result.ok, false);
});

test("测试 6：多个柱状图且无法区分目标时拒绝自动修补", () => {
  const baseline: UISchema = {
    version: "1.0",
    title: "页",
    components: [
      {
        id: "bar-a",
        type: "bar-chart",
        props: { title: "A", categoryField: "c", valueField: "v", orientation: "horizontal" },
        bindings: { data: { source: "satelliteTypeStats", path: "rows" } },
      },
      {
        id: "bar-b",
        type: "bar-chart",
        props: { title: "B", categoryField: "c", valueField: "v" },
        bindings: { data: { source: "satelliteTypeStats", path: "rows" } },
      },
    ],
  };
  const agent = agentWithFuel(baseline, "vertical");
  const result = commitAgentSchemaIncrementally(
    JSON.stringify(agent),
    baseline,
    verticalMessage,
  );
  assert.equal(result.ok, false);
});

test("测试 7：横向与竖向连续修改", () => {
  let schema: UISchema = makeFullBaseline();
  const horizontalMessage =
    "将卫星类型柱状图改为横向柱状图，其他组件和数据绑定保持不变。";
  const r1 = commitAgentSchemaIncrementally(
    JSON.stringify({
      ...schema,
      components: schema.components.map((c) =>
        c.id === "bar-chart-type"
          ? { ...c, props: { ...c.props, orientation: "horizontal" } }
          : c,
      ),
    }),
    schema,
    horizontalMessage,
  );
  assert.equal(r1.ok, true);
  schema = r1.data!;
  assert.equal(
    schema.components.find((c) => c.id === "bar-chart-type")?.props.orientation,
    "horizontal",
  );

  const r2 = commitAgentSchemaIncrementally(
    JSON.stringify(agentWithFuel(schema, "vertical")),
    schema,
    verticalMessage,
  );
  assert.equal(r2.ok, true);
  schema = r2.data!;
  assert.equal(
    schema.components.find((c) => c.id === "bar-chart-type")?.props.orientation,
    "vertical",
  );

  const r3 = commitAgentSchemaIncrementally(
    JSON.stringify({
      ...schema,
      components: schema.components.map((c) =>
        c.id === "bar-chart-type"
          ? { ...c, props: { ...c.props, orientation: "horizontal" } }
          : c,
      ),
    }),
    schema,
    horizontalMessage,
  );
  assert.equal(r3.ok, true);
  schema = r3.data!;
  assert.equal(
    schema.components.find((c) => c.id === "bar-chart-type")?.props.orientation,
    "horizontal",
  );

  const r4 = commitAgentSchemaIncrementally(
    JSON.stringify(agentWithFuel(schema, "vertical")),
    schema,
    verticalMessage,
  );
  assert.equal(r4.ok, true);
  assert.equal(
    r4.data?.components.find((c) => c.id === "bar-chart-type")?.props.orientation,
    "vertical",
  );
});

test("测试 8：横竖向 toolCalls=0 均有警告", () => {
  const baseline = makeFullBaseline("horizontal");
  const horizontalMessage =
    "将卫星类型柱状图改为横向柱状图，其他组件和数据绑定保持不变。";
  const h = commitAgentSchemaIncrementally(
    JSON.stringify({
      ...baseline,
      components: baseline.components.map((c) =>
        c.id === "bar-chart-type"
          ? { ...c, props: { ...c.props, orientation: "horizontal" } }
          : c,
      ),
    }),
    baseline,
    horizontalMessage,
    { toolCalls: 0 },
  );
  assert.ok(h.diagnostics.toolCallWarning);

  const v = commitAgentSchemaIncrementally(
    JSON.stringify(agentWithFuel(baseline, "vertical")),
    baseline,
    verticalMessage,
    { toolCalls: 0 },
  );
  assert.ok(v.diagnostics.toolCallWarning);
});