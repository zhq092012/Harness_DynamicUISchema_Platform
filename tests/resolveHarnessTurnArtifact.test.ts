import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { DEFAULT_UI_SCHEMA_JSON } from "../src/schema/uiSchema.ts";
import { SATELLITE_OPERATIONS_REPORT_JSON } from "../src/examples/reports/satelliteOperationsReport.ts";
import { resolveHarnessTurnArtifact } from "../src/agent/resolveHarnessTurnArtifact.ts";
import { commitAgentReportDocument } from "../src/schema/reportDocumentCommit.ts";
import { summarizeReportBlockTypes } from "../src/runtime/reportRenderUtils.ts";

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

test("A. 仅有 final 的 Markdown 不被当成缺少 final_answer", () => {
  const resolved = resolveHarnessTurnArtifact(
    {
      status: "done",
      error: {},
      final: "这是一个普通 Markdown 回答。",
    },
    { generationMode: "report", preferBusinessReport: true },
  );
  assert.equal(resolved.ok, true);
  if (!resolved.ok) return;
  assert.equal(resolved.artifactType, "assistant-message");
  assert.equal(resolved.assistantTextSource, "final");
  assert.equal(resolved.generationSucceeded, false);
  assert.match(resolved.assistantMessage?.content ?? "", /普通 Markdown/);
});

test("B. final 中的合法 ReportDocument 生成成功", () => {
  const resolved = resolveHarnessTurnArtifact(
    {
      status: "active",
      final: SATELLITE_OPERATIONS_REPORT_JSON,
      messages: [
        { role: "user", content: "更早的问题" },
        { role: "assistant", content: "历史普通回答，不是本轮报告" },
      ],
    },
    { generationMode: "report", preferBusinessReport: true },
  );
  assert.equal(resolved.ok, true);
  if (!resolved.ok) return;
  assert.equal(resolved.artifactType, "business-report");
  assert.equal(resolved.generationSucceeded, true);
  assert.match(resolved.reportDocumentText ?? "", /business-report/);
});

test("C. 报告模式普通 Markdown 走 assistant-message，不伪装成功", () => {
  const resolved = resolveHarnessTurnArtifact(
    {
      status: "done",
      final: "当前数据不可用，但可以给出如下分析：\n\n- 数据链路待检查\n- 建议恢复后再做定量分析",
    },
    { generationMode: "report", preferBusinessReport: true },
  );
  assert.equal(resolved.ok, true);
  if (!resolved.ok) return;
  assert.equal(resolved.artifactType, "assistant-message");
  assert.equal(resolved.assistantMessage?.format, "markdown");
  assert.equal(resolved.fallback?.from, "business-report");
  assert.equal(resolved.reportDocument, undefined);
  assert.equal(resolved.generationSucceeded, false);
});

test("D. 仅一段落的 ReportDocument 可通过校验并被渲染统计", () => {
  const minimal = {
    version: "1.0",
    type: "business-report",
    metadata: { id: "min-report", title: "最小报告" },
    sections: [
      {
        id: "gap",
        title: "数据说明",
        blocks: [
          {
            id: "gap-text",
            type: "paragraph",
            content: "当前没有可引用的业务数值。下一步请恢复数据链路后再做定量分析。",
          },
        ],
      },
    ],
  };
  const committed = commitAgentReportDocument(JSON.stringify(minimal));
  assert.equal(committed.ok, true);
  assert.ok(committed.data);
  if (!committed.data) return;
  assert.equal(summarizeReportBlockTypes(committed.data).paragraph, 1);
});

test("E. final 为说明文字时不采用历史报告", () => {
  const resolved = resolveHarnessTurnArtifact(
    {
      status: "done",
      final: "本轮没有形成报告，只保留这段说明。",
      final_answer: SATELLITE_OPERATIONS_REPORT_JSON,
      messages: [
        { role: "user", content: "上一轮" },
        { role: "assistant", content: SATELLITE_OPERATIONS_REPORT_JSON },
        { role: "user", content: "再生成一份报告" },
        { role: "assistant", content: "本轮没有形成报告，只保留这段说明。" },
      ],
    },
    {
      generationMode: "report",
      preferBusinessReport: true,
      enrichedBodyForExtract: {
        status: "done",
        messages: [
          { role: "assistant", content: SATELLITE_OPERATIONS_REPORT_JSON },
        ],
      },
    },
  );
  assert.equal(resolved.ok, true);
  if (!resolved.ok) return;
  assert.equal(resolved.artifactType, "assistant-message");
  assert.match(resolved.assistantMessage?.content ?? "", /只保留这段说明/);
  assert.equal(resolved.reportDocumentText, undefined);
  assert.equal(resolved.textConflict, "final-preferred");
});

test("G. final 与 final_answer 相同只采用一份；空 final 回退 final_answer", () => {
  const same = resolveHarnessTurnArtifact(
    { status: "done", final: "同一段回答", final_answer: "同一段回答" },
    { generationMode: "assistant-chat" },
  );
  assert.equal(same.ok, true);
  if (!same.ok) return;
  assert.equal(same.assistantTextSource, "final");
  assert.equal(same.textConflict, undefined);
  assert.equal(same.assistantMessage?.content, "同一段回答");

  const emptyFinal = resolveHarnessTurnArtifact(
    { status: "done", final: "  ", final_answer: "改用 final_answer" },
    { generationMode: "assistant-chat" },
  );
  assert.equal(emptyFinal.ok, true);
  if (!emptyFinal.ok) return;
  assert.equal(emptyFinal.assistantTextSource, "final_answer");
  assert.equal(emptyFinal.assistantMessage?.content, "改用 final_answer");

  const parts = resolveHarnessTurnArtifact(
    { status: "done", final: [{ text: "第一段" }, { text: "第二段" }] },
    { generationMode: "report", preferBusinessReport: true },
  );
  assert.equal(parts.ok, true);
  if (!parts.ok) return;
  assert.match(parts.assistantMessage?.content ?? "", /第一段/);
  assert.match(parts.assistantMessage?.content ?? "", /第二段/);
});

test("H. 三种旧模式的合法产物仍走结构化成功", () => {
  const data = resolveHarnessTurnArtifact(
    { status: "done", final_answer: DEFAULT_UI_SCHEMA_JSON },
    { generationMode: "data-dashboard" },
  );
  assert.equal(data.ok, true);
  if (data.ok) assert.equal(data.artifactType, "ui-schema");

  const situation = resolveHarnessTurnArtifact(
    { status: "done", final: DEFAULT_UI_SCHEMA_JSON },
    { generationMode: "situation-dashboard" },
  );
  assert.equal(situation.ok, true);
  if (situation.ok) {
    assert.equal(situation.artifactType, "ui-schema");
    assert.equal(situation.generationSucceeded, true);
  }

  const report = resolveHarnessTurnArtifact(
    { status: "done", final_answer: SATELLITE_OPERATIONS_REPORT_JSON },
    { generationMode: "report", preferBusinessReport: true },
  );
  assert.equal(report.ok, true);
  if (report.ok) assert.equal(report.artifactType, "business-report");
});

test("适配器先识别 assistant-message，再处理非 2xx", () => {
  const source = fs.readFileSync(
    new URL("../src/agent/httpAgentAdapter.ts", import.meta.url),
    "utf8",
  );
  const generateStart = source.indexOf("async generatePage");
  const generateBody = source.slice(generateStart);
  const assistantAt = generateBody.indexOf('artifactType === "assistant-message"');
  const notOkAt = generateBody.indexOf("if (!response.ok)");
  assert.ok(assistantAt > 0);
  assert.ok(notOkAt > assistantAt);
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
import { extractStaticHtml, buildSandboxedHtmlPreview } from "../src/agent/staticHtml.ts";

test("静态 HTML 模式提取完整文档，拒绝普通回答和截断文档", () => {
  const html = '<!doctype html><html><head><title>测试</title></head><body><h1>完成</h1></body></html>';
  const result = resolveHarnessTurnArtifact({ status: "done", final: `\`\`\`html\n${html}\n\`\`\`` }, { generationMode: "static-html" });
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.assistantMessage?.content, html);
  assert.equal(resolveHarnessTurnArtifact({ status: "done", final: "无法生成" }, { generationMode: "static-html" }).ok, false);
  assert.equal(extractStaticHtml("<html><body>截断"), null);
  assert.match(buildSandboxedHtmlPreview(html), /Content-Security-Policy/);
  assert.match(buildSandboxedHtmlPreview(html), /connect-src 'none'/);
});
