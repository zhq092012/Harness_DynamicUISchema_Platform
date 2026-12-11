/**
 * 把风险评估产物投影成 ReportDocument。
 * 只读取 payload 里已经存在的字段，不从正文猜测风险项或分数。
 */
import { reportDocumentSchema, type ReportBlock, type ReportDocument, type ReportSection } from "@/schema/reportSchema";
import type { CloudMapWorkflowArtifact } from "@/cloudmap/cloudMapWorkflowClient";

/**
 * 评估报告投影结果。
 * 有有效评估产物时要么给出可渲染文档，要么说明缺了什么。
 */
export type CloudMapAssessmentReportResult =
  /** 字段足以通过报告结构校验 */
  | {
      /** 是否可渲染。 */
      ok: true;
      /** 交给 ReportRenderer 的文档。 */
      document: ReportDocument;
    }
  /** 产物存在，但字段不足以构成报告 */
  | {
      /** 是否可渲染。 */
      ok: false;
      /** 缺哪些字段，或结构校验失败原因。 */
      message: string;
    };

/**
 * @param artifact - 当前 Run 中仍有效的风险评估产物
 * @returns 报告文档或失败原因
 */
export function buildCloudMapAssessmentReport(artifact: CloudMapWorkflowArtifact): CloudMapAssessmentReportResult {
  const payload = artifact.payload;
  const summary = readString(payload.summary);
  const details = readString(payload.details);
  const confidence = readNumber(payload.confidence);
  const createdAt = readString(payload.createdAt);
  const flags = readRecord(payload.flags);
  const riskLevel = flags ? readString(flags.riskLevel) : null;
  const recommended = flags && typeof flags.isRecommended === "boolean" ? flags.isRecommended : null;
  const assessment = readAssessment(payload.assessment);

  const sections: ReportSection[] = [];
  const scoreSection = assessment ? scoreSectionFrom(artifact.artifactId, assessment, confidence) : confidenceSection(artifact.artifactId, confidence);
  if (scoreSection) {
    sections.push(scoreSection);
  }
  if (assessment) {
    const checks = checkSection(artifact.artifactId, assessment);
    if (checks) {
      sections.push(checks);
    }
    const findings = findingSection(artifact.artifactId, assessment.findings);
    if (findings) {
      sections.push(findings);
    }
  }
  const prose = proseSection(artifact.artifactId, details);
  if (prose) {
    sections.push(prose);
  }
  if (recommended !== null || riskLevel) {
    sections.push(flagSection(artifact.artifactId, riskLevel, recommended));
  }
  if (!summary && sections.length === 0) {
    return { ok: false, message: `评估产物 ${artifact.artifactId} 没有摘要、正文或结构化评估，不能生成报告` };
  }

  const keyFindings = assessment?.findings.flatMap((item) => (item.title ? [item.title] : [])) ?? [];
  const document: ReportDocument = {
    version: "1.0",
    type: "business-report",
    metadata: {
      id: artifact.artifactId,
      title: summary ?? "风险评估",
      subtitle: riskLevel ? `风险等级 ${riskLevel}` : undefined,
      reportDate: createdAt ?? undefined,
      subject: artifact.dataQuality.source,
      tags: artifact.dataQuality.mock ? ["模拟数据"] : undefined,
    },
    summary: summary || assessment?.rationale || keyFindings.length > 0
      ? {
          title: "执行摘要",
          content: summary ?? undefined,
          keyFindings: keyFindings.length > 0 ? keyFindings : undefined,
          conclusion: assessment?.rationale ?? undefined,
        }
      : undefined,
    sections: sections.length > 0 ? sections : [fallbackSection(artifact.artifactId, summary ?? artifact.artifactId)],
  };
  const parsed = reportDocumentSchema.safeParse(document);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues.map((issue) => issue.message).join("；") };
  }
  return { ok: true, document: parsed.data };
}

/** 结构化评估里本渲染器会使用的字段。 */
interface AssessmentFields {
  /** 时空检查。没有 summary 时为 null。 */
  spatiotemporal: { status: string | null; summary: string } | null;
  /** 判据校验。没有 summary 时为 null。 */
  criteria: { status: string | null; summary: string } | null;
  /** 风险项。缺标题和说明的项已去掉。 */
  findings: AssessmentFinding[];
  /** 分数。没有任何数值时为 null。 */
  score: AssessmentScore | null;
  /** 综合评分依据。 */
  rationale: string | null;
}

/** 一条风险发现。 */
interface AssessmentFinding {
  /** 发现 ID，用作块 ID。 */
  findingId: string;
  /** 上游严重度原文。 */
  severity: string | null;
  /** 标题。 */
  title: string | null;
  /** 说明。 */
  description: string | null;
}

/** 评分。 */
interface AssessmentScore {
  /** 最终分。 */
  value: number | null;
  /** 尺度，例如 0-100。 */
  scale: string | null;
  /** 基线分。 */
  baseline: number | null;
  /** 扣分或加分。 */
  adjustments: { reason: string; delta: number }[];
}

/**
 * structuredAssessmentAvailable 为 false 时不读取嵌套结构。
 *
 * @param value - payload.assessment
 */
function readAssessment(value: unknown): AssessmentFields | null {
  const record = readRecord(value);
  if (!record || record.structuredAssessmentAvailable === false) {
    return null;
  }
  const spatiotemporal = readCheck(record.spatiotemporalCheck);
  const criteria = readCheck(record.criteriaValidation);
  const findings = readFindings(record.riskFindings);
  const scoreRecord = readRecord(record.score);
  const score = scoreRecord ? readScore(scoreRecord) : null;
  const rationale = scoreRecord ? readString(scoreRecord.rationale) : null;
  if (!spatiotemporal && !criteria && findings.length === 0 && !score && !rationale) {
    return null;
  }
  return { spatiotemporal, criteria, findings, score, rationale };
}

/**
 * @param value - 检查对象
 */
function readCheck(value: unknown): { status: string | null; summary: string } | null {
  const record = readRecord(value);
  const summary = record ? readString(record.summary) : null;
  if (!record || !summary) {
    return null;
  }
  return { status: readString(record.status), summary };
}

/**
 * @param value - riskFindings
 */
function readFindings(value: unknown): AssessmentFinding[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const findings: AssessmentFinding[] = [];
  value.forEach((item, index) => {
    const record = readRecord(item);
    if (!record) {
      return;
    }
    const title = readString(record.title);
    const description = readString(record.description);
    if (!title && !description) {
      return;
    }
    findings.push({
      findingId: readString(record.findingId) ?? `finding_${index + 1}`,
      severity: readString(record.severity),
      title,
      description,
    });
  });
  return findings;
}

/**
 * @param record - score 对象
 */
function readScore(record: Record<string, unknown>): AssessmentScore | null {
  const value = readNumber(record.value);
  const baseline = readNumber(record.baseline);
  const scale = readString(record.scale);
  const adjustments = Array.isArray(record.adjustments)
    ? record.adjustments.flatMap((item) => {
        const row = readRecord(item);
        const reason = row ? readString(row.reason) : null;
        const delta = row ? readNumber(row.delta) : null;
        return reason && delta !== null ? [{ reason, delta }] : [];
      })
    : [];
  if (value === null && baseline === null && !scale && adjustments.length === 0) {
    return null;
  }
  return { value, baseline, scale, adjustments };
}

/**
 * @param artifactId - 产物 ID，用来生成稳定块 ID
 * @param assessment - 结构化评估
 * @param confidence - 顶层置信度
 */
function scoreSectionFrom(artifactId: string, assessment: AssessmentFields, confidence: number | null): ReportSection | null {
  const blocks: ReportBlock[] = [];
  const items: { label: string; value: number | string; description?: string; status?: "normal" | "success" | "warning" | "danger" }[] = [];
  if (confidence !== null) {
    items.push({ label: "置信度", value: confidence });
  }
  if (assessment.score?.value !== null && assessment.score?.value !== undefined) {
    items.push({ label: "综合评分", value: assessment.score.value, description: assessment.score.scale ?? undefined });
  }
  if (assessment.score?.baseline !== null && assessment.score?.baseline !== undefined) {
    items.push({ label: "评分基线", value: assessment.score.baseline });
  }
  if (items.length > 0) {
    blocks.push({ id: `${artifactId}_score_metrics`, type: "metric-group", title: "评分", items });
  }
  if (assessment.score && assessment.score.adjustments.length > 0) {
    blocks.push({
      id: `${artifactId}_score_adjustments`,
      type: "list",
      ordered: false,
      items: assessment.score.adjustments.map((item) => `${item.reason} ${formatDelta(item.delta)}`),
    });
  }
  if (blocks.length === 0) {
    return null;
  }
  return { id: `${artifactId}_score`, title: "综合评分", blocks };
}

/**
 * 没有结构化分数时，仍展示顶层置信度。
 *
 * @param artifactId - 产物 ID
 * @param confidence - 顶层置信度
 */
function confidenceSection(artifactId: string, confidence: number | null): ReportSection | null {
  if (confidence === null) {
    return null;
  }
  return {
    id: `${artifactId}_confidence`,
    title: "综合评分",
    blocks: [{ id: `${artifactId}_confidence_metrics`, type: "metric-group", title: "评分", items: [{ label: "置信度", value: confidence }] }],
  };
}

/**
 * @param artifactId - 产物 ID
 * @param assessment - 结构化评估
 */
function checkSection(artifactId: string, assessment: AssessmentFields): ReportSection | null {
  const blocks: ReportBlock[] = [];
  if (assessment.spatiotemporal) {
    blocks.push(checkCallout(`${artifactId}_spatiotemporal`, "时空冲突检测", assessment.spatiotemporal));
  }
  if (assessment.criteria) {
    blocks.push(checkCallout(`${artifactId}_criteria`, "判据逻辑校验", assessment.criteria));
  }
  if (blocks.length === 0) {
    return null;
  }
  return { id: `${artifactId}_checks`, title: "检查结论", blocks };
}

/**
 * @param id - 块 ID
 * @param label - 检查名称
 * @param check - 状态和说明
 */
function checkCallout(id: string, label: string, check: { status: string | null; summary: string }): ReportBlock {
  return {
    id,
    type: "callout",
    tone: check.status === "PASS" ? "success" : "warning",
    title: check.status ? `${label} · ${check.status}` : label,
    content: check.summary,
  };
}

/**
 * @param artifactId - 产物 ID
 * @param findings - 风险项
 */
function findingSection(artifactId: string, findings: AssessmentFinding[]): ReportSection | null {
  if (findings.length === 0) {
    return null;
  }
  return {
    id: `${artifactId}_findings`,
    title: "风险发现",
    blocks: findings.map((item, index) => ({
      id: `${artifactId}_finding_${index + 1}`,
      type: "callout" as const,
      tone: findingTone(item.severity),
      title: item.title ?? item.findingId,
      content: [item.description, item.severity ? `严重度 ${item.severity}` : null].filter((part): part is string => Boolean(part)).join("\n") || item.title || item.findingId,
    })),
  };
}

/**
 * @param severity - 上游严重度
 */
function findingTone(severity: string | null): "info" | "warning" | "danger" {
  if (severity === "HIGH" || severity === "CRITICAL") {
    return "danger";
  }
  if (severity === "MEDIUM") {
    return "warning";
  }
  return "info";
}

/**
 * 原文按空行拆成段落，保留上游文字，不解释成新的风险项。
 *
 * @param artifactId - 产物 ID
 * @param details - 评估正文
 */
function proseSection(artifactId: string, details: string | null): ReportSection | null {
  if (!details) {
    return null;
  }
  const parts = details.split(/\n{2,}/).map((part) => part.trim()).filter((part) => part.length > 0);
  if (parts.length === 0) {
    return null;
  }
  return {
    id: `${artifactId}_prose`,
    title: "评估原文",
    blocks: parts.map((content, index) => ({ id: `${artifactId}_prose_${index + 1}`, type: "paragraph" as const, content })),
  };
}

/**
 * @param artifactId - 产物 ID
 * @param riskLevel - 风险等级原文
 * @param recommended - 业务推荐标记
 */
function flagSection(artifactId: string, riskLevel: string | null, recommended: boolean | null): ReportSection {
  const items = [
    riskLevel ? `风险等级 ${riskLevel}` : null,
    recommended === null ? null : recommended ? "业务推荐：是" : "业务推荐：否",
  ].filter((item): item is string => Boolean(item));
  return {
    id: `${artifactId}_flags`,
    title: "评估标记",
    blocks: [{ id: `${artifactId}_flag_list`, type: "list", ordered: false, items }],
  };
}

/**
 * @param artifactId - 产物 ID
 * @param content - 仅有的摘要
 */
function fallbackSection(artifactId: string, content: string): ReportSection {
  return {
    id: `${artifactId}_summary`,
    title: "评估摘要",
    blocks: [{ id: `${artifactId}_summary_text`, type: "paragraph", content }],
  };
}

/**
 * @param delta - 分数变化
 */
function formatDelta(delta: number): string {
  return delta > 0 ? `+${delta}` : String(delta);
}

/**
 * @param value - 任意 JSON 值
 */
function readRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

/**
 * @param value - 任意 JSON 值
 */
function readString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

/**
 * @param value - 任意 JSON 值
 */
function readNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
