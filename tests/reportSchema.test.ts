import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  SATELLITE_OPERATIONS_REPORT,
  SATELLITE_OPERATIONS_REPORT_JSON,
} from "../src/examples/reports/satelliteOperationsReport.ts";
import { parseUiSchema } from "../src/schema/uiSchema.ts";
import { GRAPH_VIEW_SATELLITE_LINK_UI_SCHEMA } from "../src/schema/uiSchema.ts";
import type { ReportDocument } from "../src/schema/reportSchema.ts";
import { parseReportDocumentStructure } from "../src/schema/reportSchema.ts";
import { parseReportDocument } from "../src/schema/reportValidator.ts";

function cloneReport(doc: ReportDocument): ReportDocument {
  return JSON.parse(JSON.stringify(doc)) as ReportDocument;
}

describe("Report Schema 校验", () => {
  it("1. 合法 ReportDocument 校验通过", () => {
    const result = parseReportDocument(SATELLITE_OPERATIONS_REPORT_JSON);
    assert.equal(result.success, true);
    if (!result.success) return;
    assert.equal(result.data.type, "business-report");
    assert.equal(result.data.sections.length, 3);
  });

  it("2. metadata.title 缺失时失败", () => {
    const bad = cloneReport(SATELLITE_OPERATIONS_REPORT);
    delete (bad.metadata as { title?: string }).title;
    const result = parseReportDocumentStructure(JSON.stringify(bad));
    assert.equal(result.success, false);
    if (result.success) return;
    assert.ok(result.errors.some((e) => e.includes("metadata.title")));
  });

  it("3. sections 为空时失败", () => {
    const bad = cloneReport(SATELLITE_OPERATIONS_REPORT);
    bad.sections = [];
    const result = parseReportDocumentStructure(JSON.stringify(bad));
    assert.equal(result.success, false);
    if (result.success) return;
    assert.ok(result.errors.some((e) => e.includes("sections")));
  });

  it("4. 重复 section id 时失败", () => {
    const bad = cloneReport(SATELLITE_OPERATIONS_REPORT);
    bad.sections.push({
      ...bad.sections[0],
      title: "重复章节",
    });
    const result = parseReportDocumentStructure(JSON.stringify(bad));
    assert.equal(result.success, false);
    if (result.success) return;
    assert.ok(result.errors.some((e) => e.includes("section id")));
  });

  it("5. 重复 block id 时失败", () => {
    const bad = cloneReport(SATELLITE_OPERATIONS_REPORT);
    bad.sections[0].blocks.push({
      id: bad.sections[0].blocks[0].id,
      type: "divider",
    });
    const result = parseReportDocumentStructure(JSON.stringify(bad));
    assert.equal(result.success, false);
    if (result.success) return;
    assert.ok(result.errors.some((e) => e.includes("block id")));
  });

  it("6. 未知 block type 时失败", () => {
    const bad = JSON.parse(SATELLITE_OPERATIONS_REPORT_JSON) as Record<string, unknown>;
    const sections = bad.sections as Record<string, unknown>[];
    const blocks = sections[0].blocks as Record<string, unknown>[];
    blocks.push({ id: "x-chart", type: "unknown-block" });
    const result = parseReportDocumentStructure(JSON.stringify(bad));
    assert.equal(result.success, false);
    if (result.success) return;
    assert.ok(
      result.errors.some(
        (e) => e.includes("type") || e.includes("discriminator") || e.includes("Invalid"),
      ),
    );
  });

  it("7. 未注册组件类型时失败", () => {
    const bad = cloneReport(SATELLITE_OPERATIONS_REPORT);
    const block = bad.sections[0].blocks.find((b) => b.id === "overview-metric-total");
    assert.ok(block && block.type === "component");
    block.component.type = "report-only-chart";
    const result = parseReportDocument(JSON.stringify(bad));
    assert.equal(result.success, false);
    if (result.success) return;
    assert.ok(
      result.errors.some((e) => e.includes("report-only-chart") && e.includes("未在")),
    );
  });

  it("8. 非法组件 Props 或 bindings 能够定位错误", () => {
    const bad = cloneReport(SATELLITE_OPERATIONS_REPORT);
    const block = bad.sections[0].blocks.find((b) => b.id === "overview-metric-total");
    assert.ok(block && block.type === "component");
    block.component.bindings = {
      data: { source: "satelliteOverview", path: "total" },
    };
    const result = parseReportDocument(JSON.stringify(bad));
    assert.equal(result.success, false);
    if (result.success) return;
    assert.ok(result.errors.some((e) => e.includes("sections.0.blocks")));
    assert.ok(
      result.errors.some(
        (e) => e.includes("bindings") || e.includes("data") || e.includes("metric-card"),
      ),
    );
  });

  it("9. 合法的现有图表组件能够嵌入报告", () => {
    const doc = cloneReport(SATELLITE_OPERATIONS_REPORT);
    doc.sections[2].blocks.push({
      id: "topology-line",
      type: "component",
      component: {
        id: "report-line-trend",
        type: "line-chart",
        props: {
          title: "在轨趋势",
          xField: "time",
          series: [{ field: "total", name: "总数" }],
        },
        bindings: {
          data: { source: "satelliteTrend", path: "rows" },
        },
      },
    });
    const result = parseReportDocument(JSON.stringify(doc));
    assert.equal(result.success, true);
  });

  it("10. 原有 UI Schema 测试不回归", () => {
    const ui = parseUiSchema(JSON.stringify(GRAPH_VIEW_SATELLITE_LINK_UI_SCHEMA));
    assert.equal(ui.success, true);
  });

  it("11. metric-group value:null 与「未提供」占位可通过结构校验", () => {
    const doc = cloneReport(SATELLITE_OPERATIONS_REPORT);
    const metricBlock = doc.sections[0].blocks.find((b) => b.type === "metric-group");
    assert.ok(metricBlock && metricBlock.type === "metric-group");
    metricBlock.items = [
      { label: "在轨总数", value: null, unit: "颗" },
      { label: "正常卫星", value: "未提供", unit: "颗" },
      { label: "异常卫星", value: 12, unit: "颗" },
    ];
    const result = parseReportDocumentStructure(JSON.stringify(doc));
    assert.equal(result.success, true);
    if (!result.success) return;
    const mg = result.data.sections[0].blocks.find((b) => b.type === "metric-group");
    assert.ok(mg && mg.type === "metric-group");
    assert.equal(mg.items[0]?.value, null);
    assert.equal(mg.items[1]?.value, null);
    assert.equal(mg.items[2]?.value, 12);
  });
});