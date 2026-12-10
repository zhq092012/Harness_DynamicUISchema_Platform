import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { extractAgentArtifact } from "../src/agent/extractAgentArtifact.ts";
import { extractUiSchemaText } from "../src/agent/extractUiSchemaText.ts";
import { readToolNamesFromHarnessTrace } from "../src/agent/harnessResponseDiagnostics.ts";
import { commitAgentReportDocument } from "../src/schema/reportDocumentCommit.ts";
import { repairReportDocumentText } from "../src/schema/reportRepairEngine.ts";
import { SATELLITE_OPERATIONS_REPORT_JSON } from "../src/examples/reports/satelliteOperationsReport.ts";
import {
  HARNESS_REPORT_DONE,
  HARNESS_UI_SCHEMA_DONE,
  buildHarnessReportMessagesFallbackResponse,
  buildHarnessReportObjectFinalAnswerResponse,
  buildHarnessReportTurnsFullContentResponse,
  buildHarnessReportNullMetricTurnsResponse,
  buildHarnessReportTurnsNoJsonResponse,
  buildHarnessReportTurnsStaleTrapResponse,
  buildHarnessStaleReportTrapResponse,
  buildHarnessUiSchemaTurnsResponse,
} from "./fixtures/harnessChatResponses.ts";
import { parseReportDocument } from "../src/schema/reportValidator.ts";

test("Harness 标准 final_answer 可提取 UI Schema", () => {
  const extracted = extractUiSchemaText(HARNESS_UI_SCHEMA_DONE);
  assert.equal(extracted.ok, true);
});

test("Harness 标准 final_answer 可提取 ReportDocument", () => {
  const extracted = extractAgentArtifact(HARNESS_REPORT_DONE, {
    preferBusinessReport: true,
  });
  assert.equal(extracted.ok, true);
  if (!extracted.ok) return;
  assert.equal(extracted.artifactType, "business-report");
  assert.equal(extracted.source, "final_answer");
});

test("messages 回退仅使用本轮 assistant 报告", () => {
  const body = buildHarnessReportMessagesFallbackResponse();
  const extracted = extractAgentArtifact(body, { preferBusinessReport: true });
  assert.equal(extracted.ok, true);
  if (!extracted.ok) return;
  assert.equal(extracted.source, "messages");
});

test("final_answer 对象形式可提取报告", () => {
  const extracted = extractAgentArtifact(buildHarnessReportObjectFinalAnswerResponse(), {
    preferBusinessReport: true,
  });
  assert.equal(extracted.ok, true);
  if (!extracted.ok) return;
  assert.equal(extracted.source, "final_answer_object");
});

test("Tool Manifest 不能当成本轮最终报告", () => {
  const extracted = extractAgentArtifact(buildHarnessStaleReportTrapResponse(), {
    preferBusinessReport: true,
  });
  assert.equal(extracted.ok, false);
});

test("不会从历史 assistant 选取旧报告", () => {
  const body = buildHarnessStaleReportTrapResponse();
  const extracted = extractAgentArtifact(body, { preferBusinessReport: true });
  assert.equal(extracted.ok, false);
  if (extracted.ok) {
    const title = (extracted.artifact as { metadata?: { title?: string } }).metadata?.title;
    assert.notEqual(title, "卫星运行情况报告");
  }
});

test("trace 可读取工具名且不伪造 toolCalls", () => {
  const names = readToolNamesFromHarnessTrace(HARNESS_REPORT_DONE.trace as unknown[]);
  assert.ok(names.includes("get_business_report_definition"));
});

test("未注册组件不得被静默删除", () => {
  const bad = JSON.parse(SATELLITE_OPERATIONS_REPORT_JSON) as Record<string, unknown>;
  const sections = bad.sections as Array<Record<string, unknown>>;
  const blocks = sections[0]!.blocks as Array<Record<string, unknown>>;
  const comp = blocks.find((b) => b.type === "component");
  if (comp && comp.component) {
    (comp.component as Record<string, unknown>).type = "fake-chart-xyz";
  }
  const repaired = repairReportDocumentText(JSON.stringify(bad));
  assert.equal(repaired.ok, false);
  assert.ok(repaired.errors.some((e) => e.includes("未在 Manifest 注册")));
});

test("System Prompt 报告模式不与 UI Schema 最终输出冲突", () => {
  const text = fs.readFileSync(
    new URL("../src/harness/agents/prompts/UI Schema Generator(v1.1).md", import.meta.url),
    "utf8",
  );
  assert.match(text, /十二、最终输出/);
  assert.match(text, /报告模式.*ReportDocument/);
  assert.match(text, /页面模式.*UI Schema/);
  assert.match(text, /HARNESS_ARTIFACT_MODE:business-report/);
  assert.match(text, /REPORT_SESSION_CONTEXT_UI_SCHEMA/);
  assert.doesNotMatch(text, /成功时只输出一份完整的 UI Schema JSON/);
});

test("App 报告 Agent 失败不得加载示例并标记 success", () => {
  const app = fs.readFileSync(new URL("../src/App.vue", import.meta.url), "utf8");
  assert.doesNotMatch(
    app,
    /shouldPreferBusinessReportIntent\(message\)[\s\S]{0,400}SATELLITE_OPERATIONS_REPORT_JSON[\s\S]{0,200}generateStatus\.value = "success"/,
  );
});

test("业务报告定义 HTTP Manifest tool 名称正确", async () => {
  const { businessReportManifest } = await import("../server/businessReportManifest.ts");
  assert.equal(businessReportManifest.tool, "get_business_report_definition");
});

test("合法报告 commit 仍通过", () => {
  assert.equal(commitAgentReportDocument(SATELLITE_OPERATIONS_REPORT_JSON).ok, true);
});

test("turns[].fullContent 可提取 ReportDocument", () => {
  const extracted = extractAgentArtifact(buildHarnessReportTurnsFullContentResponse(), {
    preferBusinessReport: true,
  });
  assert.equal(extracted.ok, true);
  if (!extracted.ok) return;
  assert.equal(extracted.artifactType, "business-report");
  assert.equal(extracted.source, "turns");
});

test("报告模式优先从 final_answer 字符串解析（说明文字 + 围栏）", () => {
  const wrapped = "说明段落。\n```json\n" + SATELLITE_OPERATIONS_REPORT_JSON + "\n```";
  const extracted = extractAgentArtifact(
    { status: "done", final_answer: wrapped, messages: [] },
    { preferBusinessReport: true },
  );
  assert.equal(extracted.ok, true);
  if (!extracted.ok) return;
  assert.equal(extracted.artifactType, "business-report");
});

test("报告模式纯说明文字提取失败时错误提及 ReportDocument", () => {
  const extracted = extractAgentArtifact(
    {
      status: "done",
      final_answer: "知识库无相关内容，无法生成报告。",
      messages: [],
    },
    { preferBusinessReport: true },
  );
  assert.equal(extracted.ok, false);
  if (extracted.ok) return;
  assert.match(extracted.error, /ReportDocument/);
  assert.doesNotMatch(extracted.error, /不能当作 UI Schema/);
});

test("未闭合的 json 围栏在报告模式下给出截断提示", () => {
  const extracted = extractAgentArtifact(
    {
      status: "done",
      final_answer: "说明。\n```json\n{\"version\":\"1.0\",\"type\":\"business-report\"",
      messages: [],
    },
    { preferBusinessReport: true },
  );
  assert.equal(extracted.ok, false);
  if (extracted.ok) return;
  assert.match(extracted.error, /未闭合|截断/);
});

test("turns[] 多个 turn 时取最新已完成 assistant", () => {
  const extracted = extractAgentArtifact(buildHarnessReportTurnsStaleTrapResponse(), {
    preferBusinessReport: true,
  });
  assert.equal(extracted.ok, false);
});

test("turns[] 最新 turn 无有效 JSON 时失败", () => {
  const extracted = extractAgentArtifact(buildHarnessReportTurnsNoJsonResponse(), {
    preferBusinessReport: true,
  });
  assert.equal(extracted.ok, false);
});

test("turns[] 可提取 UI Schema", () => {
  const extracted = extractAgentArtifact(buildHarnessUiSchemaTurnsResponse());
  assert.equal(extracted.ok, true);
  if (!extracted.ok) return;
  assert.equal(extracted.artifactType, "ui-schema");
  assert.equal(extracted.source, "turns");
});

test("报告 JSON 通过 parseReportDocument", () => {
  const extracted = extractAgentArtifact(buildHarnessReportTurnsFullContentResponse(), {
    preferBusinessReport: true,
  });
  assert.equal(extracted.ok, true);
  if (!extracted.ok) return;
  const parsed = parseReportDocument(extracted.artifactText);
  assert.equal(parsed.success, true);
});

test("metric-group value:null 的报告可提取并通过 commit", () => {
  const body = buildHarnessReportNullMetricTurnsResponse();
  const extracted = extractAgentArtifact(body, { preferBusinessReport: true });
  assert.equal(extracted.ok, true);
  if (!extracted.ok) return;
  assert.equal(extracted.source, "turns");
  const committed = commitAgentReportDocument(extracted.artifactText);
  assert.equal(committed.ok, true);
});

test("无效组件 type=table 被语义诊断", () => {
  const bad = JSON.parse(SATELLITE_OPERATIONS_REPORT_JSON) as Record<string, unknown>;
  const sections = bad.sections as Array<Record<string, unknown>>;
  const blocks = sections[0]!.blocks as Array<Record<string, unknown>>;
  const compBlock = blocks.find((b) => b.type === "component");
  if (compBlock && compBlock.component) {
    (compBlock.component as Record<string, unknown>).type = "table";
  }
  const result = parseReportDocument(JSON.stringify(bad));
  assert.equal(result.success, false);
  if (result.success) return;
  assert.ok(result.errors.some((e) => e.includes("data-table")));
});

test("合法 data-table 可嵌入报告", () => {
  const result = parseReportDocument(SATELLITE_OPERATIONS_REPORT_JSON);
  assert.equal(result.success, true);
});