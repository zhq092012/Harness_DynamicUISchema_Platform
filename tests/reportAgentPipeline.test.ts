import assert from "node:assert/strict";
import test from "node:test";
import { extractAgentArtifact } from "../src/agent/extractAgentArtifact.ts";
import {
  coerceReportArtifactRoot,
  looksLikeReportDocumentRoot,
  normalizeArtifactRootForExtract,
} from "../src/agent/artifactNormalize.ts";
import { classifyArtifactRoot } from "../src/agent/artifacts.ts";
import { SATELLITE_OPERATIONS_REPORT_JSON } from "../src/examples/reports/satelliteOperationsReport.ts";
import { businessReportManifest } from "../server/businessReportManifest.ts";
import { composeHarnessGoal } from "../server/composeAgentGoal.ts";
import { commitAgentReportDocument } from "../src/schema/reportDocumentCommit.ts";
import {
  normalizeReportDocumentShallow,
  repairReportDocumentText,
  REPORT_REPAIR_MAX_ROUNDS,
} from "../src/schema/reportRepairEngine.ts";
import {
  shouldPreferBusinessReportIntent,
} from "../src/schema/reportIntent.ts";
import { parseReportDocument } from "../src/schema/reportValidator.ts";
import { DEFAULT_UI_SCHEMA_JSON } from "../src/schema/uiSchema.ts";

test("报告意图进入报告生成路径（goal 含 ReportDocument 约束）", () => {
  const goal = composeHarnessGoal("生成一份卫星运行情况分析报告", null);
  assert.match(goal, /get_business_report_definition/);
  assert.match(goal, /business-report/);
  assert.doesNotMatch(goal, /<<<CURRENT_UI_SCHEMA_DATA>>>/);
});

test("普通 UI Schema 请求仍走原有路径", () => {
  const goal = composeHarnessGoal("生成卫星态势监控页面", null);
  assert.doesNotMatch(goal, /get_business_report_definition/);
});

test("Report Definition Manifest 包含契约与示例", () => {
  assert.equal(businessReportManifest.tool, "get_business_report_definition");
  assert.equal(businessReportManifest.artifactType, "business-report");
  assert.ok(businessReportManifest.example);
});

test("extractAgentArtifact 能提取 ReportDocument", () => {
  const reportObj = JSON.parse(SATELLITE_OPERATIONS_REPORT_JSON) as Record<string, unknown>;
  const extracted = extractAgentArtifact({
    status: "done",
    final_answer: SATELLITE_OPERATIONS_REPORT_JSON,
  });
  assert.equal(extracted.ok, true);
  if (!extracted.ok) return;
  assert.equal(extracted.artifactType, "business-report");
  assert.equal(classifyArtifactRoot(reportObj), "business-report");
});

test("extractAgentArtifact 能提取 UI Schema", () => {
  const extracted = extractAgentArtifact({
    status: "done",
    final_answer: DEFAULT_UI_SCHEMA_JSON,
  });
  assert.equal(extracted.ok, true);
  if (!extracted.ok) return;
  assert.equal(extracted.artifactType, "ui-schema");
});

test("合法 ReportDocument 可通过 commit", () => {
  const committed = commitAgentReportDocument(SATELLITE_OPERATIONS_REPORT_JSON);
  assert.equal(committed.ok, true);
  assert.ok(committed.data);
});

test("无效 version 触发 normalize 修复", () => {
  const bad = JSON.parse(SATELLITE_OPERATIONS_REPORT_JSON) as Record<string, unknown>;
  bad.version = "0.9";
  const repaired = repairReportDocumentText(JSON.stringify(bad));
  assert.equal(repaired.ok, true);
  assert.ok(repaired.diagnostics.repairApplied);
});

test("未注册 component 类型不得静默删除", () => {
  const bad = JSON.parse(SATELLITE_OPERATIONS_REPORT_JSON) as Record<string, unknown>;
  const sections = bad.sections as Array<Record<string, unknown>>;
  const blocks = sections[0]!.blocks as Array<Record<string, unknown>>;
  const compBlock = blocks.find((b) => b.type === "component");
  if (compBlock && typeof compBlock.component === "object") {
    (compBlock.component as Record<string, unknown>).type = "fake-chart-xyz";
  }
  const repaired = repairReportDocumentText(JSON.stringify(bad));
  assert.equal(repaired.ok, false);
  assert.ok(repaired.errors.some((e) => e.includes("未在 Manifest 注册")));
});

test("Repair 超限后返回错误", () => {
  const repaired = repairReportDocumentText('{"type":"ui-page"}');
  assert.equal(repaired.ok, false);
  assert.ok(repaired.diagnostics.repairRounds <= REPORT_REPAIR_MAX_ROUNDS);
});

test("未注册组件被语义校验识别", () => {
  const bad = JSON.parse(SATELLITE_OPERATIONS_REPORT_JSON) as Record<string, unknown>;
  const sections = bad.sections as Array<Record<string, unknown>>;
  const blocks = sections[0]!.blocks as Array<Record<string, unknown>>;
  const compBlock = blocks.find((b) => b.type === "component");
  if (compBlock && typeof compBlock.component === "object") {
    (compBlock.component as Record<string, unknown>).type = "fake-chart-xyz";
  }
  const result = parseReportDocument(JSON.stringify(bad));
  assert.equal(result.success, false);
  if (result.success) return;
  assert.ok(result.errors.some((e) => e.includes("未在 Manifest 注册")));
});

test("无效 DataSource 被识别", () => {
  const bad = JSON.parse(SATELLITE_OPERATIONS_REPORT_JSON) as Record<string, unknown>;
  const sections = bad.sections as Array<Record<string, unknown>>;
  for (const section of sections) {
    const blocks = section.blocks as Array<Record<string, unknown>>;
    for (const block of blocks) {
      if (block.type === "component" && block.component) {
        const comp = block.component as Record<string, unknown>;
        comp.bindings = { data: { source: "satelliteFuelData", path: "rows" } };
      }
    }
  }
  const result = parseReportDocument(JSON.stringify(bad));
  assert.equal(result.success, false);
});

test("报告意图识别不会误判普通建站", () => {
  assert.equal(shouldPreferBusinessReportIntent("生成监控大屏"), false);
  assert.equal(
    shouldPreferBusinessReportIntent("生成卫星运行情况分析报告"),
    true,
  );
  assert.equal(shouldPreferBusinessReportIntent("生成一个卫星态势报告"), true);
});

test("缺少 type 但有 metadata+sections 时识别为报告", () => {
  const raw = JSON.parse(SATELLITE_OPERATIONS_REPORT_JSON) as Record<string, unknown>;
  delete raw.type;
  assert.equal(looksLikeReportDocumentRoot(raw), true);
  assert.equal(classifyArtifactRoot(raw), "business-report");
  const extracted = extractAgentArtifact({
    status: "done",
    final_answer: JSON.stringify(raw),
  });
  assert.equal(extracted.ok, true);
  if (!extracted.ok) return;
  assert.equal(extracted.artifactType, "business-report");
});

test("report 信封可展开并补齐 type", () => {
  const inner = JSON.parse(SATELLITE_OPERATIONS_REPORT_JSON) as Record<string, unknown>;
  delete inner.type;
  delete inner.version;
  const wrapped = { result: { report: inner } };
  const normalized = normalizeArtifactRootForExtract(wrapped);
  assert.ok(normalized);
  assert.equal(normalized!.artifactType, "business-report");
  assert.equal(normalized!.root.type, "business-report");
  const coerced = coerceReportArtifactRoot(inner);
  assert.equal(coerced.version, "1.0");
});

test("normalizeReportDocumentShallow 不伪造 type", () => {
  const { value, changed } = normalizeReportDocumentShallow({
    version: 1,
    type: "report",
  } as unknown as Record<string, unknown>);
  assert.equal(changed, true);
  assert.equal(value.type, "business-report");
  assert.equal(value.version, "1.0");
});