import assert from "node:assert/strict";
import test from "node:test";
import { commitAgentSchemaIncrementally } from "../src/schema/schemaIncrementalCommit.ts";
import { parseUiSchema } from "../src/schema/uiSchema.ts";
import type { UISchema } from "../src/schema/uiSchema.ts";

const horizontalMessage =
  "将卫星类型柱状图改为横向柱状图，其他组件和数据绑定保持不变。";

const deletePieMessage = "删除饼图，保留其他所有组件及交互关系。";

/** 含历史非法绑定的基准页。 */
const baselineWithLegacyError: UISchema = {
  version: "1.0",
  title: "卫星态势",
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
      },
      bindings: {
        data: { source: "satelliteTypeStats", path: "rows" },
      },
    },
    {
      id: "metric-fuel",
      type: "metric-card",
      props: { title: "燃料", unit: "%", status: "warning" },
      bindings: { value: { source: "satelliteFuelData", path: "level" } },
    },
    {
      id: "pie-chart",
      type: "pie-chart",
      props: { title: "占比" },
      bindings: { data: { source: "satelliteTypeStats", path: "rows" } },
    },
  ],
};

test("测试一：历史非法 metric-fuel 不阻断柱状图改横向", () => {
  const next: UISchema = structuredClone(baselineWithLegacyError);
  const bar = next.components.find((component) => component.id === "bar-chart-type")!;
  bar.props = { ...bar.props, orientation: "horizontal" };
  const raw = JSON.stringify(next);
  const result = commitAgentSchemaIncrementally(raw, baselineWithLegacyError, horizontalMessage);
  assert.equal(result.ok, true);
  assert.equal(
    next.components.find((component) => component.id === "bar-chart-type")?.props.orientation,
    "horizontal",
  );
  assert.match(result.diagnostics.preExistingErrors.join(" "), /metric-fuel/);
  assert.equal(result.diagnostics.newIntroducedErrors.length, 0);
  assert.ok(result.warnings.length > 0);
});

test("测试二：本轮给柱状图绑定 satelliteFuelData 应拒绝", () => {
  const next: UISchema = structuredClone(baselineWithLegacyError);
  const bar = next.components.find((component) => component.id === "bar-chart-type")!;
  bar.props = { ...bar.props, orientation: "horizontal" };
  bar.bindings = {
    data: { source: "satelliteFuelData", path: "level" },
  };
  const result = commitAgentSchemaIncrementally(
    JSON.stringify(next),
    baselineWithLegacyError,
    horizontalMessage,
  );
  assert.equal(result.ok, false);
  const joined = result.errors.join(" ");
  assert.ok(
    /satelliteFuelData/.test(joined) || /bindings 发生了变化/.test(joined),
    joined,
  );
});

test("测试三：修改 metric-fuel 本身需通过完整 Manifest 校验", () => {
  const next: UISchema = structuredClone(baselineWithLegacyError);
  const fuel = next.components.find((component) => component.id === "metric-fuel")!;
  fuel.props = { ...fuel.props, title: "燃料余量" };
  const result = commitAgentSchemaIncrementally(
    JSON.stringify(next),
    baselineWithLegacyError,
    "修改燃料卡片标题",
  );
  assert.equal(result.ok, false);
  assert.match(result.errors.join(" "), /metric-fuel|satelliteFuelData/);
});

test("测试四：删除饼图", () => {
  const next: UISchema = {
    ...baselineWithLegacyError,
    components: baselineWithLegacyError.components.filter(
      (component) => component.id !== "pie-chart",
    ),
  };
  const result = commitAgentSchemaIncrementally(
    JSON.stringify(next),
    baselineWithLegacyError,
    deletePieMessage,
  );
  assert.equal(result.ok, true);
  assert.ok(!next.components.some((component) => component.type === "pie-chart"));
});

test("测试五：无基准时仍执行全量语义校验", () => {
  const bad = {
    version: "1.0",
    title: "页",
    components: [
      {
        id: "metric-fuel",
        type: "metric-card",
        props: { title: "燃料", unit: "%", status: "warning" },
        bindings: { value: { source: "satelliteFuelData", path: "level" } },
      },
    ],
  };
  const result = commitAgentSchemaIncrementally(JSON.stringify(bad), null, "生成页面");
  assert.equal(result.ok, false);
  assert.match(result.errors.join(" "), /satelliteFuelData/);
});

test("测试五补充：干净页面全量 parseUiSchema 仍正常", () => {
  const good = {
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
  const parsed = parseUiSchema(JSON.stringify(good));
  assert.equal(parsed.success, true);
});