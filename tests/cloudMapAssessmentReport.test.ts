/**
 * 风险评估产物投影为 ReportDocument。
 */
import assert from "node:assert/strict";
import test from "node:test";
import { buildCloudMapAssessmentReport } from "../src/cloudmap/cloudMapAssessmentReport.ts";
import { readCloudMapCandidateCard, sortCloudMapCandidateCards } from "../src/cloudmap/cloudMapCandidateView.ts";
import type { CloudMapWorkflowArtifact } from "../src/cloudmap/cloudMapWorkflowClient.ts";

function artifactCard(candidateId: string, payload: Record<string, unknown>): CloudMapWorkflowArtifact {
  const row = artifact({ candidateId, ...payload });
  return { ...row, artifactId: `art_${candidateId}`, candidateId };
}

function artifact(payload: Record<string, unknown>): CloudMapWorkflowArtifact {
  return {
    artifactId: "art_assessment_1",
    artifactType: "RISK_ASSESSMENT",
    stage: "RISK_ASSESSMENT",
    candidateId: null,
    recordStatus: "ACTIVE",
    payload,
    dataQuality: { mock: true, source: "get_cloudmap_risk_assessment" },
  };
}

test("结构化评估变成评分、检查、风险和原文，不从正文拆风险项", () => {
  const result = buildCloudMapAssessmentReport(artifact({
    summary: "精确打击聚焦方案，存在数据链冗余不足",
    confidence: 76,
    details: "时空冲突检测结果：\n原文第一段。\n\n综合评分依据：\n原文第二段。",
    createdAt: "2026-12-11T00:00:00.000Z",
    flags: { riskLevel: "MEDIUM", isRecommended: true },
    assessment: {
      structuredAssessmentAvailable: true,
      spatiotemporalCheck: { status: "REVIEW", summary: "接力窗口可能断裂" },
      criteriaValidation: { status: "PASS", summary: "双源识别自洽" },
      riskFindings: [
        { findingId: "risk_datalink", severity: "MEDIUM", title: "数据链冗余不足", description: "备用链路未部署" },
      ],
      score: {
        value: 76,
        scale: "0-100",
        baseline: 81,
        adjustments: [{ reason: "数据链冗余不足", delta: -3 }],
        rationale: "基线 81，扣减后 76。",
      },
    },
  }));
  assert.equal(result.ok, true);
  if (!result.ok) {
    return;
  }
  assert.equal(result.document.type, "business-report");
  assert.equal(result.document.metadata.title, "精确打击聚焦方案，存在数据链冗余不足");
  assert.equal(result.document.summary?.conclusion, "基线 81，扣减后 76。");
  const titles = result.document.sections.map((section) => section.title);
  assert.deepEqual(titles, ["综合评分", "检查结论", "风险发现", "评估原文", "评估标记"]);
  const prose = result.document.sections.find((section) => section.title === "评估原文");
  assert.equal(prose?.blocks.length, 2);
  const findings = result.document.sections.find((section) => section.title === "风险发现");
  assert.equal(findings?.blocks.length, 1);
});

test("声明没有结构化评估时，正文保持段落，不生成风险发现", () => {
  const result = buildCloudMapAssessmentReport(artifact({
    summary: "只有正文的评估",
    details: "风险1-这只是原文，不是结构化发现。",
    assessment: { structuredAssessmentAvailable: false, riskFindings: [{ title: "不应出现", description: "忽略" }] },
  }));
  assert.equal(result.ok, true);
  if (!result.ok) {
    return;
  }
  assert.equal(result.document.sections.some((section) => section.title === "风险发现"), false);
  assert.equal(result.document.sections.some((section) => section.title === "评估原文"), true);
});

test("候选按 candidateId 排序，剪枝和推荐都保留", () => {
  const cards = [
    artifactCard("cand_intent_strike", { summary: "实战", flags: { pruned: false, isRecommended: null, riskLevel: "HIGH", weaponMismatch: false, weaponMismatchNotes: [], pruneReason: null } }),
    artifactCard("cand_intent_pruned", { summary: "边境管控", flags: { pruned: true, pruneReason: "低于 40%", isRecommended: null, riskLevel: "LOW", weaponMismatch: true, weaponMismatchNotes: ["用途不匹配"], } }),
    artifactCard("cand_intent_1", { summary: "侦察", priorStep: { agent: "制空作战参谋", summary: "中间结果", confidence: 75, details: "参谋全文" }, flags: { pruned: false, isRecommended: true, riskLevel: "MEDIUM", weaponMismatch: false, weaponMismatchNotes: [], pruneReason: null } }),
  ].map((item) => readCloudMapCandidateCard(item));
  const sorted = sortCloudMapCandidateCards(cards).map((card) => card.candidateId);
  assert.deepEqual(sorted, ["cand_intent_1", "cand_intent_pruned", "cand_intent_strike"]);
  const pruned = cards.find((card) => card.candidateId === "cand_intent_pruned");
  assert.equal(pruned?.pruned, true);
  assert.equal(pruned?.weaponMismatchNotes[0], "用途不匹配");
  const recommended = cards.find((card) => card.candidateId === "cand_intent_1");
  assert.equal(recommended?.isRecommended, true);
  assert.equal(recommended?.priorStep?.agent, "制空作战参谋");
});

test("没有摘要、正文和结构时不能生成报告", () => {
  const result = buildCloudMapAssessmentReport(artifact({ assessment: { structuredAssessmentAvailable: false } }));
  assert.equal(result.ok, false);
});
