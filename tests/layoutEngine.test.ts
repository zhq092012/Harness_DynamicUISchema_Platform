import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  LEGACY_DEFAULT_PAGE_COLUMNS,
  LEGACY_GRID_GAP_PX,
  resolveComponentLayoutItem,
  resolveEffectivePageLayout,
  resolveSchemaLayout,
  usesLegacyFullWidthRow,
} from "@/runtime/layoutEngine";
import { validateUILayoutSemantics } from "@/runtime/layoutValidation";
import { commitAgentSchemaIncrementally } from "@/schema/schemaIncrementalCommit";
import {
  DEFAULT_UI_SCHEMA,
  parseUiSchema,
  parseUiSchemaStructure,
  type UISchema,
} from "@/schema/uiSchema";
import { validateFullPageSemantics } from "@/schema/schemaRepairEngine";
import { validateUISchemaSemantics } from "@/schema/schemaValidator";

describe("UI Schema Layout Protocol", () => {
  it("相邻指标卡与图表分行，同类组件仍按列跨度并排", () => {
    const schema: UISchema = {
      version: "1.0", title: "指标与图表", layout: { columns: 4 },
      components: [
        { id: "metric", type: "metric-card", props: { title: "馆藏", value: 1200 }, layout: { columnSpan: 1 } },
        { id: "bar", type: "bar-chart", props: { title: "借阅", categoryField: "category", valueField: "count" }, layout: { columnSpan: 2 } },
        { id: "pie", type: "pie-chart", props: { title: "占比", categoryField: "category", valueField: "count" }, layout: { columnSpan: 2 } },
        { id: "metric2", type: "metric-card", props: { title: "总数", value: 90 }, layout: { columnSpan: 1 } },
      ],
    };
    const items = resolveSchemaLayout(schema).itemsById;
    assert.equal(items.metric.style.gridColumn, "span 1");
    assert.equal(items.bar.style.gridColumn, "1 / span 2");
    assert.equal(items.pie.style.gridColumn, "span 2");
    assert.equal(items.metric2.style.gridColumn, "1 / span 1");
  });
  it("1.0 Schema 无 layout 时解析通过与语义校验通过", () => {
    const parsed = parseUiSchema(JSON.stringify(DEFAULT_UI_SCHEMA));
    assert.equal(parsed.success, true);
    if (!parsed.success) return;
    assert.equal(parsed.data.layout, undefined);
    assert.equal(validateUISchemaSemantics(parsed.data).success, true);
  });

  it("1.0 默认栅格：4 列固定与 LEGACY gap", () => {
    const resolved = resolveSchemaLayout(DEFAULT_UI_SCHEMA);
    assert.equal(resolved.page.mode, "fixed-columns");
    assert.equal(resolved.page.columns, LEGACY_DEFAULT_PAGE_COLUMNS);
    assert.equal(resolved.page.gapCss, `${LEGACY_GRID_GAP_PX}px`);
    assert.equal(
      resolved.page.gridTemplateColumns,
      `repeat(${LEGACY_DEFAULT_PAGE_COLUMNS}, minmax(0, 1fr))`,
    );
    const bar = resolved.itemsById["satellite-type-bar"];
    assert.ok(bar?.legacyFullRow);
    assert.equal(bar?.style.gridColumn, "1 / -1");
    const metric = resolved.itemsById["satellite-total"];
    assert.equal(metric?.legacyFullRow, false);
    assert.equal(metric?.style.gridColumn, undefined);
  });

  it("合法页面 layout 与组件 columnSpan", () => {
    const schema: UISchema = {
      version: "1.0",
      title: "栅格测试",
      layout: { columns: 4, gap: 16 },
      components: [
        {
          id: "m1",
          type: "metric-card",
          props: { title: "A", unit: "x", status: "normal" },
          bindings: { value: { source: "satelliteOverview", path: "total" } },
          layout: { columnSpan: 2, minHeight: 120 },
        },
        {
          id: "chart",
          type: "bar-chart",
          props: {
            title: "图",
            categoryField: "category",
            valueField: "count",
          },
          bindings: {
            data: { source: "satelliteTypeStats", path: "rows" },
          },
          layout: { columnSpan: 4, rowSpan: 2 },
        },
      ],
    };
    const parsed = parseUiSchema(JSON.stringify(schema));
    assert.equal(parsed.success, true);
    const resolved = resolveSchemaLayout(schema, 800);
    assert.equal(resolved.page.mode, "fixed-columns");
    assert.equal(resolved.page.columns, 4);
    assert.equal(resolved.itemsById.m1.style.gridColumn, "span 2");
    assert.equal(resolved.itemsById.m1.style.minHeight, "120px");
    assert.equal(resolved.itemsById.chart.style.gridColumn, "span 4");
    assert.equal(resolved.itemsById.chart.style.gridRow, "span 2");
    assert.equal(resolved.itemsById.chart.legacyFullRow, false);
  });

  it("缺省 layout fallback 与显式 layout 覆盖整行回退", () => {
    assert.equal(
      usesLegacyFullWidthRow({
        id: "b",
        type: "bar-chart",
        props: { title: "t", categoryField: "c", valueField: "v" },
      }),
      true,
    );
    assert.equal(
      usesLegacyFullWidthRow({
        id: "b",
        type: "bar-chart",
        props: { title: "t", categoryField: "c", valueField: "v" },
        layout: { columnSpan: 2 },
      }),
      false,
    );
  });

  it("非法 columnSpan 超过页面 columns 时 parseUiSchema 失败", () => {
    const raw = JSON.stringify({
      version: "1.0",
      title: "bad span",
      layout: { columns: 3 },
      components: [
        {
          id: "m1",
          type: "metric-card",
          props: { title: "A", unit: "x", status: "normal" },
          bindings: { value: { source: "satelliteOverview", path: "total" } },
          layout: { columnSpan: 5 },
        },
      ],
    });
    const parsed = parseUiSchema(raw);
    assert.equal(parsed.success, false);
    if (parsed.success) return;
    assert.match(parsed.errors.join(" "), /columnSpan/);
    assert.match(parsed.errors.join(" "), /m1/);
  });

  it("非法 Zod：列数为 0 时结构校验失败", () => {
    const raw = JSON.stringify({
      version: "1.0",
      title: "bad cols",
      layout: { columns: 0 },
      components: [
        {
          id: "m1",
          type: "metric-card",
          props: { title: "A", unit: "x", status: "normal" },
        },
      ],
    });
    const parsed = parseUiSchema(raw);
    assert.equal(parsed.success, false);
  });

  it("断点：容器宽度变化导致有效列数变化", () => {
    const page = {
      columns: 2,
      gap: 8,
      breakpoints: [
        { minWidth: 600, columns: 4 },
        { minWidth: 900, columns: 6 },
      ],
    };
    const narrow = resolveEffectivePageLayout(page, 500);
    assert.equal(narrow.columns, 2);
    const medium = resolveEffectivePageLayout(page, 650);
    assert.equal(medium.columns, 4);
    const wide = resolveEffectivePageLayout(page, 1200);
    assert.equal(wide.columns, 6);
    assert.equal(wide.gapCss, "8px");
  });

  it("重复断点 minWidth 记入 pageErrors，Renderer 仍可 resolve", () => {
    const schema: UISchema = {
      version: "1.0",
      title: "dup bp",
      layout: {
        columns: 2,
        breakpoints: [
          { minWidth: 640, columns: 3 },
          { minWidth: 640, columns: 4 },
        ],
      },
      components: [
        {
          id: "m1",
          type: "metric-card",
          props: { title: "A", unit: "x", status: "normal" },
          bindings: { value: { source: "satelliteOverview", path: "total" } },
        },
      ],
    };
    const resolved = resolveSchemaLayout(schema);
    assert.ok(resolved.pageErrors.some((e) => e.includes("重复")));
    assert.equal(resolved.page.mode, "fixed-columns");
  });

  it("bindings/events/props 字段在带 layout 的 Schema 解析后保留", () => {
    const schema: UISchema = {
      version: "1.0",
      title: "保留绑定",
      layout: { columns: 3 },
      components: [
        {
          id: "satellite-type-bar",
          type: "bar-chart",
          props: {
            title: "类型",
            categoryField: "category",
            valueField: "count",
          },
          bindings: {
            data: { source: "satelliteTypeStats", path: "rows" },
          },
          events: {
            "category-click": {
              action: "setSatelliteTypeFilter",
              args: { type: "$event.category" },
            },
          },
          layout: { columnSpan: 3 },
        },
      ],
    };
    const parsed = parseUiSchema(JSON.stringify(schema));
    assert.equal(parsed.success, true);
    if (!parsed.success) return;
    const comp = parsed.data.components[0];
    assert.deepEqual(comp.bindings?.data, {
      source: "satelliteTypeStats",
      path: "rows",
    });
    assert.equal(comp.events?.["category-click"]?.action, "setSatelliteTypeFilter");
    assert.equal(comp.layout?.columnSpan, 3);
  });

  it("Schema 增量提交：仅追加 layout 字段不破坏修复流程", () => {
    const baseline = structuredClone(DEFAULT_UI_SCHEMA);
    const next = structuredClone(DEFAULT_UI_SCHEMA);
    next.layout = { columns: 6, gap: 12 };
    next.components[0].layout = { columnSpan: 2 };
    const result = commitAgentSchemaIncrementally(
      JSON.stringify(next),
      baseline,
      "为页面增加栅格布局，不改变数据绑定。",
    );
    assert.equal(result.ok, true);
    assert.equal(result.data?.layout?.columns, 6);
  });

  it("运行时 span 钳制：fixed 4 列但 Agent 绕过校验时用警告", () => {
    const schema: UISchema = {
      version: "1.0",
      title: "clamp",
      layout: { columns: 4 },
      components: [
        {
          id: "m1",
          type: "metric-card",
          props: { title: "A", unit: "x", status: "normal" },
          layout: { columnSpan: 6 },
        },
      ],
    };
    const item = resolveComponentLayoutItem(schema.components[0], {
      mode: "fixed-columns",
      columns: 4,
      gapCss: "14px",
      gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
    });
    assert.equal(item.style.gridColumn, "span 4");
    assert.ok(item.layoutWarnings.some((w) => w.includes("钳制")));
  });

  it("SchemaRenderer 等效 pageStyle：固定列栅格的 CSS Grid 字符串", () => {
    const schema: UISchema = {
      version: "1.0",
      title: "css",
      layout: { columns: 3, gap: 20 },
      components: [
        {
          id: "m1",
          type: "metric-card",
          props: { title: "A", unit: "x", status: "normal" },
          bindings: { value: { source: "satelliteOverview", path: "total" } },
        },
      ],
    };
    const resolved = resolveSchemaLayout(schema, 800);
    assert.deepEqual(
      {
        display: "grid",
        gridTemplateColumns: resolved.page.gridTemplateColumns,
        gap: resolved.page.gapCss,
      },
      {
        display: "grid",
        gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
        gap: "20px",
      },
    );
    assert.equal(resolved.itemsById.m1.style.gridColumn, undefined);
  });

  it("断点乱序配置仍匹配最大 minWidth", () => {
    const page = {
      columns: 1,
      breakpoints: [
        { minWidth: 900, columns: 6 },
        { minWidth: 600, columns: 4 },
      ],
    };
    assert.equal(resolveEffectivePageLayout(page, 1000).columns, 6);
    assert.equal(resolveEffectivePageLayout(page, 700).columns, 4);
    assert.equal(resolveEffectivePageLayout(page, 400).columns, 1);
  });

  it("窄断点下列数减少时运行时钳制 columnSpan", () => {
    const schema: UISchema = {
      version: "1.0",
      title: "responsive clamp",
      layout: {
        columns: 6,
        breakpoints: [{ minWidth: 800, columns: 2 }],
      },
      components: [
        {
          id: "m1",
          type: "metric-card",
          props: { title: "A", unit: "x", status: "normal" },
          bindings: { value: { source: "satelliteOverview", path: "total" } },
          layout: { columnSpan: 4 },
        },
      ],
    };
    const belowBp = resolveSchemaLayout(schema, 700);
    assert.equal(belowBp.page.columns, 6);
    assert.equal(belowBp.itemsById.m1.style.gridColumn, "span 4");
    const aboveBp = resolveSchemaLayout(schema, 900);
    assert.equal(aboveBp.page.columns, 2);
    assert.equal(aboveBp.itemsById.m1.style.gridColumn, "span 2");
    assert.ok(aboveBp.itemsById.m1.layoutWarnings.some((w) => w.includes("钳制")));
  });

  it("parseUiSchemaStructure 通过但布局语义失败时 validateUILayoutSemantics / parseUiSchema 拒绝", () => {
    const raw = JSON.stringify({
      version: "1.0",
      title: "结构过布局不过",
      layout: { columns: 2 },
      components: [
        {
          id: "m1",
          type: "metric-card",
          props: { title: "A", unit: "x", status: "normal" },
          bindings: { value: { source: "satelliteOverview", path: "total" } },
          layout: { columnSpan: 3 },
        },
      ],
    });
    const structured = parseUiSchemaStructure(raw);
    assert.equal(structured.success, true);
  if (!structured.success) return;
    assert.ok(validateUILayoutSemantics(structured.data).length > 0);
    assert.equal(parseUiSchema(raw).success, false);
    assert.ok(validateFullPageSemantics(structured.data).some((e) => e.includes("columnSpan")));
  });

  it("增量提交拒绝 columnSpan 超过 layout.columns 的 Agent 页", () => {
    const baseline = structuredClone(DEFAULT_UI_SCHEMA);
    const next = structuredClone(DEFAULT_UI_SCHEMA);
    next.layout = { columns: 2 };
    next.components[0].layout = { columnSpan: 4 };
    const result = commitAgentSchemaIncrementally(
      JSON.stringify(next),
      baseline,
      "调整栅格布局。",
    );
    assert.equal(result.ok, false);
    assert.ok(result.errors.join(" ").includes("columnSpan"));
  });

  it("空 layout 对象与仅 minHeight 不触发整行回退取消", () => {
    const schema: UISchema = {
      version: "1.0",
      title: "minH",
      components: [
        {
          id: "chart",
          type: "bar-chart",
          props: { title: "t", categoryField: "c", valueField: "v" },
          layout: { minHeight: 80 },
        },
      ],
    };
    const item = resolveSchemaLayout(schema).itemsById.chart;
    assert.equal(item.legacyFullRow, true);
    assert.equal(item.style.gridColumn, "1 / -1");
    assert.equal(item.style.minHeight, "80px");
  });

  it("未知组件类型：layout 仍可解析，由 Renderer 展示未注册错误", () => {
    const schema: UISchema = {
      version: "1.0",
      title: "unknown",
      layout: { columns: 2 },
      components: [
        {
          id: "ghost",
          type: "not-a-real-component",
          props: {},
          layout: { columnSpan: 1 },
        },
      ],
    };
    const resolved = resolveSchemaLayout(schema);
    assert.equal(resolved.itemsById.ghost.style.gridColumn, "span 1");
    const sem = validateUISchemaSemantics(schema);
    assert.equal(sem.success, false);
    assert.match(sem.errors.join(" "), /ghost/);
  });
});
