import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_UI_SCHEMA_JSON } from "../src/schema/uiSchema.ts";
import { SATELLITE_OPERATIONS_REPORT_JSON } from "../src/examples/reports/satelliteOperationsReport.ts";
import { resolveHarnessTurnArtifact } from "../src/agent/resolveHarnessTurnArtifact.ts";

test("普通对话：final Markdown 成功", () => {
  const resolved = resolveHarnessTurnArtifact(
    {
      status: "done",
      final: "这是普通回答，包含 **Markdown** 和列表。\n- 一",
    },
    { generationMode: "assistant-chat" },
  );
  assert.equal(resolved.ok, true);
  if (!resolved.ok) return;
  assert.equal(resolved.artifactType, "assistant-message");
  assert.equal(resolved.generationSucceeded, true);
  assert.equal(resolved.assistantMessage?.format, "markdown");
  assert.match(resolved.assistantMessage?.content ?? "", /Markdown/);
});

test("大屏成功：合法 UI Schema", () => {
  const resolved = resolveHarnessTurnArtifact(
    { status: "done", final_answer: DEFAULT_UI_SCHEMA_JSON },
    { generationMode: "situation-dashboard" },
  );
  assert.equal(resolved.ok, true);
  if (!resolved.ok) return;
  assert.equal(resolved.artifactType, "ui-schema");
  assert.equal(resolved.generationSucceeded, true);
});

test("大屏失败有 final：assistant-message fallback", () => {
  const resolved = resolveHarnessTurnArtifact(
    {
      status: "done",
      final: "无法生成合法页面，但可以解释相关设计。",
    },
    { generationMode: "data-dashboard" },
  );
  assert.equal(resolved.ok, true);
  if (!resolved.ok) return;
  assert.equal(resolved.artifactType, "assistant-message");
  assert.equal(resolved.generationSucceeded, false);
  assert.equal(resolved.status, "fallback");
  assert.equal(resolved.fallback?.from, "ui-schema");
});

test("报告失败有 final：fallback 不伪造 ReportDocument", () => {
  const resolved = resolveHarnessTurnArtifact(
    {
      status: "done",
      final: "报告 JSON 不完整，以下为说明。",
    },
    { generationMode: "report", preferBusinessReport: true },
  );
  assert.equal(resolved.ok, true);
  if (!resolved.ok) return;
  assert.equal(resolved.artifactType, "assistant-message");
  assert.equal(resolved.fallback?.from, "business-report");
  assert.equal(resolved.reportDocumentText, undefined);
});

test("报告模式：chat 体无正文，enriched 会话详情含 assistant 时 fallback", () => {
  const refusal =
    "知识库无卫星模板，无法生成 JSON。但若详情同步正文，客户端应展示此说明。";
  const resolved = resolveHarnessTurnArtifact(
    {
      status: "done",
      final_answer: "",
      messages: [{ role: "user", content: "生成卫星运行报告" }],
    },
    {
      generationMode: "report",
      preferBusinessReport: true,
      enrichedBodyForExtract: {
        status: "done",
        messages: [
          { role: "user", content: "生成卫星运行报告" },
          { role: "assistant", content: refusal },
        ],
      },
    },
  );
  assert.equal(resolved.ok, true);
  if (!resolved.ok) return;
  assert.equal(resolved.artifactType, "assistant-message");
  assert.equal(resolved.generationSucceeded, false);
  assert.equal(resolved.fallback?.reason, "report-artifact-missing");
  assert.match(resolved.assistantMessage?.content ?? "", /知识库无卫星模板/);
});

test("报告成功", () => {
  const resolved = resolveHarnessTurnArtifact(
    { status: "done", final_answer: SATELLITE_OPERATIONS_REPORT_JSON },
    { generationMode: "report", preferBusinessReport: true },
  );
  assert.equal(resolved.ok, true);
  if (!resolved.ok) return;
  assert.equal(resolved.artifactType, "business-report");
});

test("产物均无效", () => {
  const resolved = resolveHarnessTurnArtifact(
    { status: "done", final: "", trace: [] },
    { generationMode: "data-dashboard" },
  );
  assert.equal(resolved.ok, false);
});

test("Harness 明确 error 不 fallback 为成功消息", () => {
  const resolved = resolveHarnessTurnArtifact(
    { status: "error", error: "model invocation failed", final: "" },
    { generationMode: "assistant-chat" },
  );
  assert.equal(resolved.ok, false);
  if (resolved.ok) return;
  assert.match(resolved.error, /Harness error/);
});

test("普通对话模式下 fenced JSON 仍按 Markdown 展示路径（不抽 Schema）", () => {
  const body = {
    status: "done",
    final: "示例：\n```json\n{\"components\": []}\n```",
  };
  const resolved = resolveHarnessTurnArtifact(body, { generationMode: "assistant-chat" });
  assert.equal(resolved.ok, true);
  if (!resolved.ok) return;
  assert.equal(resolved.artifactType, "assistant-message");
  assert.match(resolved.assistantMessage?.content ?? "", /components/);
});