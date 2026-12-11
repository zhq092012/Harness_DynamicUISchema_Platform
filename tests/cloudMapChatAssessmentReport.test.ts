/**
 * 云图问答评估轮次 → ReportDocument。
 */
import assert from "node:assert/strict";
import test from "node:test";
import { buildCloudMapChatAssessmentReportForItem } from "../src/cloudmap/cloudMapChatAssessmentReport.ts";
import type { CloudMapAgentTurn } from "../src/cloudmap/cloudMapAgentSession.ts";

function assessmentTurn(assistantMessage: string): CloudMapAgentTurn {
  return {
    turnId: "t_assess",
    userMessage: "生成评估方案",
    selectedContext: null,
    assistantMessage,
    rawResponse: null,
    status: "success",
    error: null,
    createdAt: "",
  };
}

test("评估 details 各章节进入检查结论与风险发现", () => {
  const text = [
    "--- item 1 ---",
    "summary: 红方制空防御体系研判",
    "confidence: 87.0",
    "details:",
    "时空冲突检测结果：",
    "- 东南方向存在15分钟响应盲区；",
    "",
    "判据逻辑校验报告：",
    "- 判据与兵力配置一致性：合理；",
    "",
    "风险评估报告：",
    "- 单点故障风险：指挥链路依赖战神-3系统；",
    "",
    "综合评分依据：",
    "- 综合评分：87.0（最高分，推荐方案）",
    "pruned: false",
    "riskLevel: HIGH",
    "isRecommended: true",
  ].join("\n");
  const result = buildCloudMapChatAssessmentReportForItem(assessmentTurn(text), "1_1");
  assert.equal(result?.ok, true);
  if (!result?.ok) {
    return;
  }
  const titles = result.document.sections.map((section) => section.title);
  assert.equal(titles.includes("检查结论"), true);
  assert.equal(titles.includes("风险发现"), true);
  assert.equal(titles.includes("评估原文"), true);
  const prose = result.document.sections.find((section) => section.title === "评估原文");
  assert.ok((prose?.blocks.length ?? 0) >= 2);
});

test("评估 item 经工作流投影后可在 ReportRenderer 使用", () => {
  const text = [
    "--- item 1 ---",
    "sourceNodeId: n1",
    "summary: 红方方案综合评估",
    "confidence: 76.0",
    "details:",
    "时空冲突检测结果：窗口偏紧。",
    "pruned: false",
    "riskLevel: 高",
    "isRecommended: true",
  ].join("\n");
  const result = buildCloudMapChatAssessmentReportForItem(assessmentTurn(text), "1_1");
  assert.equal(result?.ok, true);
  if (!result?.ok) {
    return;
  }
  assert.equal(result.document.type, "business-report");
  assert.match(result.document.metadata.title ?? "", /红方方案综合评估/);
  assert.equal(result.document.sections.some((section) => section.title === "评估原文"), true);
});