/**
 * 云图 Agent 评估 item.details 正文 → 工作流形 assessment 对象（仅识别 Agent 写明的章节标题）。
 */

/** Agent 评估 details 中可能出现的章节标题。 */
const SECTION_HEADERS = [
  { key: "spatiotemporal", title: "时空冲突检测结果" },
  { key: "criteria", title: "判据逻辑校验报告" },
  { key: "risk", title: "风险评估报告" },
  { key: "score", title: "综合评分依据" },
] as const;

/**
 * 按「标题：」拆分 details，返回标题到正文（含列表行）。
 *
 * @param details - item details 字段全文
 */
export function splitChatAssessmentDetailSections(details: string): Map<string, string> {
  const map = new Map<string, string>();
  if (!details.trim()) {
    return map;
  }
  const titles = SECTION_HEADERS.map((item) => item.title);
  const pattern = new RegExp(`(?:^|\\n)(${titles.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})[：:]`, "g");
  const hits: Array<{ title: string; start: number; headerEnd: number }> = [];
  let match = pattern.exec(details);
  while (match) {
    hits.push({ title: match[1] ?? "", start: match.index, headerEnd: pattern.lastIndex });
    match = pattern.exec(details);
  }
  for (let index = 0; index < hits.length; index += 1) {
    const current = hits[index];
    const next = hits[index + 1];
    if (!current) {
      continue;
    }
    const body = details.slice(current.headerEnd, next?.start ?? details.length).trim();
    map.set(current.title, body);
  }
  return map;
}

/**
 * 从「综合评分依据」段提取数值评分。
 *
 * @param scoreSection - 综合评分依据正文
 */
function readScoreValue(scoreSection: string): number | null {
  const match = scoreSection.match(/综合评分[：:]\s*([\d.]+)/);
  if (!match?.[1]) {
    return null;
  }
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : null;
}

/**
 * 把风险评估段的列表行转成 riskFindings（标题取「-」后冒号前短语）。
 *
 * @param riskSection - 风险评估报告正文
 */
function readRiskFindings(riskSection: string): Array<Record<string, unknown>> {
  const findings: Array<Record<string, unknown>> = [];
  const lines = riskSection.split("\n").map((line) => line.trim()).filter(Boolean);
  for (const line of lines) {
    if (!line.startsWith("-")) {
      continue;
    }
    const body = line.replace(/^-\s*/, "");
    const split = body.split(/[：:]/);
    const title = split[0]?.trim() ?? body.slice(0, 40);
    const description = split.length > 1 ? split.slice(1).join("：").trim() : body;
    findings.push({
      findingId: `chat_${findings.length + 1}`,
      title,
      description,
      severity: null,
    });
  }
  return findings;
}

/**
 * 将 Agent 写明的评估章节映射为 buildCloudMapAssessmentReport 可消费的 assessment。
 *
 * @param details - 完整 details 正文
 */
export function parseChatAssessmentDetailsToPayloadAssessment(
  details: string,
): Record<string, unknown> | null {
  const sections = splitChatAssessmentDetailSections(details);
  if (sections.size === 0) {
    return null;
  }
  const spatiotemporal = sections.get("时空冲突检测结果");
  const criteria = sections.get("判据逻辑校验报告");
  const risk = sections.get("风险评估报告");
  const score = sections.get("综合评分依据");
  const scoreValue = score ? readScoreValue(score) : null;
  const riskFindings = risk ? readRiskFindings(risk) : [];
  return {
    structuredAssessmentAvailable: true,
    spatiotemporalCheck: spatiotemporal
      ? { status: "REVIEW", summary: spatiotemporal }
      : undefined,
    criteriaValidation: criteria
      ? { status: "REVIEW", summary: criteria }
      : undefined,
    riskFindings,
    score: score || scoreValue !== null
      ? {
        value: scoreValue,
        scale: "0-100",
        rationale: score ?? undefined,
      }
      : undefined,
  };
}