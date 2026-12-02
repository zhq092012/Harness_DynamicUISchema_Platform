import assert from "node:assert/strict";
import test from "node:test";
import { commitAgentSchemaIncrementally } from "../src/schema/schemaIncrementalCommit.ts";
import { repairAgentSchema } from "../src/schema/schemaRepairEngine.ts";
import type { UISchema } from "../src/schema/uiSchema.ts";

const verticalMessage = "将柱状图改回竖向排列";
const horizontalMessage =
  "将卫星类型柱状图改为横向柱状图，其他组件和数据绑定保持不变。";
const deletePieMessage = "删除饼图，保留其他所有组件及交互关系。";
const restorePieMessage =
  "重新增加卫星类型饼图，并恢复它与卫星表格之间的筛选联动。";

function baselinePage(orientation: "horizontal" | "vertical" = "horizontal"): UISchema {
  return {
    version: "1.0",
    title: "卫星态势",
    components: [
      {
        id: "bar-chart-type",
        type: "bar-chart",
        props: {
          title: "卫星类型分布",
          categoryField: "c",
          valueField: "v",
          orientation,
        },
        bindings: { data: { source: "satelliteTypeStats", path: "rows" } },
      },
      {
        id: "pie-chart-type",
        type: "pie-chart",
        props: { title: "占比", categoryField: "c", valueField: "v" },
        bindings: { data: { source: "satelliteTypeStats", path: "rows" } },
      },
      {
        id: "table-satellites",
        type: "data-table",
        props: { title: "列表", rowKey: "id", columns: [{ field: "id", label: "id" }] },
        bindings: { data: { source: "satelliteView", path: "filteredSatellites" } },
      },
    ],
  };
}

function withFuel(agent: UISchema): UISchema {
  return {
    ...agent,
    components: [
      ...agent.components,
      {
        id: "metric-fuel",
        type: "metric-card" as const,
        props: { title: "燃料", unit: "%", status: "warning" as const },
        bindings: { value: { source: "satelliteFuelData", path: "level" } },
      },
    ],
  };
}

test("测试 1：横向改竖向只改 orientation", () => {
  const baseline = baselinePage("horizontal");
  const result = repairAgentSchema({
    baseline,
    agentSchema: withFuel({
      ...baseline,
      components: baseline.components.map((c) =>
        c.id === "bar-chart-type"
          ? { ...c, props: { ...c.props, orientation: "vertical" } }
          : c,
      ),
    }),
    userMessage: verticalMessage,
  });
  assert.equal(result.success, true);
  assert.equal(
    result.schema?.components.find((c) => c.id === "bar-chart-type")?.props.orientation,
    "vertical",
  );
});

test("测试 2：Repair 后无 metric-fuel", () => {
  const baseline = baselinePage("horizontal");
  const agent = withFuel({
    ...baseline,
    components: baseline.components
      .filter((c) => c.id !== "pie-chart-type")
      .map((c) =>
        c.id === "bar-chart-type"
          ? { ...c, props: { ...c.props, orientation: "vertical" } }
          : c,
      ),
  });
  const result = repairAgentSchema({ baseline, agentSchema: agent, userMessage: verticalMessage });
  assert.equal(result.success, true);
  assert.ok(!result.schema?.components.some((c) => c.id === "metric-fuel"));
  assert.ok(result.diagnostics.repairApplied);
});

test("测试 3：Agent 删饼图时 Repair 保留饼图", () => {
  const baseline = baselinePage();
  const agent = withFuel({
    version: "1.0",
    title: "x",
    components: baseline.components.filter((c) => c.type !== "pie-chart"),
  });
  const result = repairAgentSchema({ baseline, agentSchema: agent, userMessage: verticalMessage });
  assert.equal(result.success, true);
  assert.ok(result.schema?.components.some((c) => c.id === "pie-chart-type"));
});

test("测试 4：Repair 后 bindings 保持 baseline", () => {
  const baseline = baselinePage("horizontal");
  const agent = withFuel({
    ...baseline,
    components: baseline.components.map((c) =>
      c.id === "table-satellites"
        ? {
            ...c,
            bindings: { data: { source: "satelliteFuelData", path: "rows" } },
          }
        : c.id === "bar-chart-type"
          ? { ...c, props: { ...c.props, orientation: "vertical" } }
          : c,
    ),
  });
  const result = repairAgentSchema({ baseline, agentSchema: agent, userMessage: verticalMessage });
  assert.equal(result.schema?.components.find((c) => c.id === "table-satellites")?.bindings?.data
    ?.source, "satelliteView");
});

test("测试 5：删除饼图", () => {
  const baseline = baselinePage();
  const agent = withFuel({
    ...baseline,
    components: baseline.components.filter((c) => c.type !== "pie-chart"),
  });
  const result = commitAgentSchemaIncrementally(
    JSON.stringify(agent),
    baseline,
    deletePieMessage,
  );
  assert.equal(result.ok, true);
  assert.ok(!result.data?.components.some((c) => c.type === "pie-chart"));
});

test("测试 6：恢复饼图", () => {
  const baseline: UISchema = {
    ...baselinePage(),
    components: baselinePage().components.filter((c) => c.type !== "pie-chart"),
  };
  const agent = withFuel({
    ...baseline,
    components: [
      ...baseline.components,
      {
        id: "pie-chart-type",
        type: "pie-chart",
        props: { title: "占比", categoryField: "c", valueField: "v" },
        bindings: { data: { source: "satelliteTypeStats", path: "rows" } },
        events: {
          "segment-click": {
            action: "setSatelliteTypeFilter",
            args: { type: "$event.category" },
          },
        },
      },
    ],
  });
  const result = commitAgentSchemaIncrementally(
    JSON.stringify(agent),
    baseline,
    restorePieMessage,
  );
  assert.equal(result.ok, true);
  assert.ok(result.data?.components.some((c) => c.type === "pie-chart"));
});

test("测试 7：未知 DataSource 不得提交", () => {
  const page: UISchema = {
    version: "1.0",
    title: "x",
    components: [
      {
        id: "metric-fuel",
        type: "metric-card",
        props: { title: "f", unit: "%", status: "warning" },
        bindings: { value: { source: "satelliteFuelData", path: "level" } },
      },
    ],
  };
  const result = commitAgentSchemaIncrementally(JSON.stringify(page), null, "生成页面");
  assert.equal(result.ok, false);
});

test("测试 8：未知 Action 不得提交", () => {
  const baseline = baselinePage();
  const agent: UISchema = {
    ...baseline,
    components: baseline.components.map((c) =>
      c.id === "bar-chart-type"
        ? {
            ...c,
            events: { "category-click": { action: "notARealAction", args: {} } },
          }
        : c,
    ),
  };
  const result = commitAgentSchemaIncrementally(
    JSON.stringify(agent),
    baseline,
    "普通修改页面",
  );
  assert.equal(result.ok, false);
});

test("测试 9：多个柱状图无法确定目标", () => {
  const baseline: UISchema = {
    version: "1.0",
    title: "x",
    components: [
      {
        id: "bar-a",
        type: "bar-chart",
        props: { title: "A", categoryField: "c", valueField: "v" },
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
  const result = repairAgentSchema({
    baseline,
    agentSchema: withFuel(baseline),
    userMessage: verticalMessage,
  });
  assert.equal(result.success, false);
});

test("测试 10：连续横竖修改", () => {
  let schema = baselinePage();
  const h = commitAgentSchemaIncrementally(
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
  assert.equal(h.ok, true);
  schema = h.data!;
  const v = commitAgentSchemaIncrementally(
    JSON.stringify(withFuel(schema)),
    schema,
    verticalMessage,
  );
  assert.equal(v.ok, true);
  assert.equal(
    v.data?.components.find((c) => c.id === "bar-chart-type")?.props.orientation,
    "vertical",
  );
});

test("测试 11：历史非法组件不阻断本轮竖向修补", () => {
  const baseline: UISchema = {
    ...baselinePage("horizontal"),
    components: [
      ...baselinePage("horizontal").components,
      {
        id: "metric-fuel",
        type: "metric-card",
        props: { title: "燃料", unit: "%", status: "warning" },
        bindings: { value: { source: "satelliteFuelData", path: "level" } },
      },
    ],
  };
  const agent = withFuel({
    ...baseline,
    components: baseline.components.map((c) =>
      c.id === "bar-chart-type"
        ? { ...c, props: { ...c.props, orientation: "vertical" } }
        : c,
    ),
  });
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

test("测试 12：Case A 接受正确 Agent 输出", () => {
  const baseline = baselinePage("horizontal");
  const agent: UISchema = {
    ...baseline,
    components: baseline.components.map((c) =>
      c.id === "bar-chart-type"
        ? { ...c, props: { ...c.props, orientation: "vertical" } }
        : c,
    ),
  };
  const result = repairAgentSchema({ baseline, agentSchema: agent, userMessage: verticalMessage });
  assert.equal(result.success, true);
  assert.equal(result.diagnostics.agentOutputAcceptedAsIs, true);
  assert.equal(result.diagnostics.repairApplied, false);
});