import assert from "node:assert/strict";
import test from "node:test";
import {
  buildBarChartOption,
  normalizeBarOrientation,
  readBarClick,
} from "../src/components/barChartOption.ts";
import { DARK_CHART_TOKENS } from "../src/theme/chartTokens.ts";
import { validateUISchemaSemantics } from "../src/schema/schemaValidator.ts";
import type { UISchema } from "../src/schema/uiSchema.ts";

const points = [
  { category: "通信", value: 2 },
  { category: "侦察", value: 1 },
];

function barSchema(orientation?: string): UISchema {
  const props: Record<string, unknown> = {
    title: "卫星类型分布",
    categoryField: "category",
    valueField: "count",
  };
  if (orientation !== undefined) props.orientation = orientation;
  return {
    version: "1.0",
    title: "测试",
    components: [
      {
        id: "bar-chart-type",
        type: "bar-chart",
        props,
        bindings: { data: { source: "satelliteTypeStats", path: "rows" } },
      },
    ],
  };
}

test("dark tokens 注入时 Tooltip 使用深色背景", () => {
  const option = buildBarChartOption({
    title: "类型",
    points,
    tokens: DARK_CHART_TOKENS,
  });
  const tooltip = option.tooltip;
  assert.equal(tooltip && !Array.isArray(tooltip) && tooltip.backgroundColor, DARK_CHART_TOKENS.tooltipBg);
});

test("不设置 orientation 时按纵向生成坐标轴", () => {
  const option = buildBarChartOption({ title: "类型", points });
  assert.equal(option.xAxis && !Array.isArray(option.xAxis) && option.xAxis.type, "category");
  assert.equal(option.yAxis && !Array.isArray(option.yAxis) && option.yAxis.type, "value");
  assert.equal(normalizeBarOrientation(undefined), "vertical");
});

test("vertical 与 horizontal 坐标轴对调", () => {
  const vertical = buildBarChartOption({ title: "类型", points, orientation: "vertical" });
  const horizontal = buildBarChartOption({ title: "类型", points, orientation: "horizontal" });
  assert.equal(vertical.xAxis && !Array.isArray(vertical.xAxis) && vertical.xAxis.type, "category");
  assert.equal(horizontal.xAxis && !Array.isArray(horizontal.xAxis) && horizontal.xAxis.type, "value");
  assert.equal(horizontal.yAxis && !Array.isArray(horizontal.yAxis) && horizontal.yAxis.type, "category");
});

test("非法 orientation 被语义校验拒绝", () => {
  const result = validateUISchemaSemantics(barSchema("diagonal"));
  assert.equal(result.success, false);
  assert.match(result.errors.join(" "), /orientation/);
});

test("horizontal 是合法值且缺省通过", () => {
  assert.equal(validateUISchemaSemantics(barSchema()).success, true);
  assert.equal(validateUISchemaSemantics(barSchema("vertical")).success, true);
  assert.equal(validateUISchemaSemantics(barSchema("horizontal")).success, true);
});

test("数据更新后 option 使用新数值", () => {
  const option = buildBarChartOption({
    title: "类型",
    points: [{ category: "通信", value: 9 }],
    orientation: "horizontal",
  });
  const series = Array.isArray(option.series) ? option.series[0] : undefined;
  assert.equal(series && "data" in series && Array.isArray(series.data) && series.data.length, 1);
});

test("点击柱子仍返回分类和数值", () => {
  assert.deepEqual(readBarClick({ componentType: "series", seriesType: "bar", name: "通信", value: 9 }), {
    category: "通信",
    value: 9,
  });
  assert.equal(readBarClick({ componentType: "series", seriesType: "line", name: "通信", value: 1 }), undefined);
});
