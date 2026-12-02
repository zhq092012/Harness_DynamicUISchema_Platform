import assert from "node:assert/strict";
import test from "node:test";
import { validateIncrementalEdit } from "../src/schema/schemaDiff.ts";
import type { UISchema } from "../src/schema/uiSchema.ts";

const previous: UISchema = {
  version: "1.0",
  title: "卫星态势",
  components: [
    {
      id: "bar-chart-type",
      type: "bar-chart",
      props: { title: "卫星类型分布", categoryField: "category", valueField: "count" },
      bindings: {
        data: { source: "satelliteTypeStats", path: "rows" },
        selectedCategory: { source: "uiState", path: "selectedType" },
      },
      events: {
        "category-click": { action: "setSatelliteTypeFilter", args: { type: "$event.category" } },
      },
    },
    {
      id: "pie-type",
      type: "pie-chart",
      props: { title: "占比" },
      bindings: { data: { source: "satelliteTypeStats", path: "rows" } },
    },
    {
      id: "total",
      type: "metric-card",
      props: { title: "总数", unit: "颗", status: "normal" },
      bindings: { value: { source: "satelliteOverview", path: "total" } },
    },
  ],
};

test("横向柱状图只改 orientation", () => {
  const next: UISchema = structuredClone(previous);
  next.components[0].props = { ...next.components[0].props, orientation: "horizontal" };
  const result = validateIncrementalEdit(
    previous,
    next,
    "将卫星类型柱状图改为横向柱状图，其他组件和数据绑定保持不变。",
  );
  assert.equal(result.ok, true);
});

test("横向修改如果改掉绑定则拒绝", () => {
  const next: UISchema = structuredClone(previous);
  next.components[0].props = { ...next.components[0].props, orientation: "horizontal", title: "新标题" };
  const result = validateIncrementalEdit(
    previous,
    next,
    "将卫星类型柱状图改为横向柱状图，其他组件和数据绑定保持不变。",
  );
  assert.equal(result.ok, false);
});

test("删除饼图并保留其他组件", () => {
  const next: UISchema = {
    ...previous,
    components: previous.components.filter((component) => component.type !== "pie-chart"),
  };
  const result = validateIncrementalEdit(previous, next, "删除饼图，保留其他所有组件及交互关系。");
  assert.equal(result.ok, true);
});

test("删除饼图时连带删除其他组件会被拒绝", () => {
  const next: UISchema = {
    ...previous,
    components: previous.components.filter((component) => component.type === "bar-chart"),
  };
  const result = validateIncrementalEdit(previous, next, "删除饼图，保留其他所有组件及交互关系。");
  assert.equal(result.ok, false);
  assert.match(result.errors.join(" "), /total/);
});
