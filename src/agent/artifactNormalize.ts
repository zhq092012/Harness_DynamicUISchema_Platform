import type { HarnessArtifactType } from "@/agent/artifacts";

/**
 * 常见 Agent 包装层键名（由外到内尝试展开）。
 */
const ARTIFACT_ENVELOPE_KEYS = [
  "artifact",
  "result",
  "data",
  "report",
  "document",
  "businessReport",
  "business_report",
  "output",
] as const;

/**
 * 是否像 ReportDocument 根结构（允许缺少 type/version）。
 *
 * @param record - 候选对象
 */
export function looksLikeReportDocumentRoot(record: Record<string, unknown>): boolean {
  if (!record.metadata || typeof record.metadata !== "object" || Array.isArray(record.metadata)) {
    return false;
  }
  if (!Array.isArray(record.sections) || record.sections.length === 0) {
    return false;
  }
  const meta = record.metadata as Record<string, unknown>;
  return typeof meta.title === "string" && meta.title.trim().length > 0;
}

/**
 * 是否像 UI Schema 根结构。
 *
 * @param record - 候选对象
 */
export function looksLikeUiSchemaRoot(record: Record<string, unknown>): boolean {
  return Array.isArray(record.components);
}

/**
 * 展开一层或多层信封，直到得到可分类根对象。
 *
 * @param value - 原始 JSON
 * @param depth - 当前递归深度
 */
export function unwrapArtifactEnvelope(
  value: unknown,
  depth = 0,
): Record<string, unknown> | undefined {
  if (depth > 4) {
    return undefined;
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  const record = value as Record<string, unknown>;

  if (looksLikeReportDocumentRoot(record) || looksLikeUiSchemaRoot(record)) {
    return record;
  }
  if (record.type === "business-report" || record.type === "ui-schema") {
    return record;
  }

  for (const key of ARTIFACT_ENVELOPE_KEYS) {
    const nested = record[key];
    if (nested && typeof nested === "object" && !Array.isArray(nested)) {
      const unwrapped = unwrapArtifactEnvelope(nested, depth + 1);
      if (unwrapped) {
        return unwrapped;
      }
    }
  }

  return record;
}

/**
 * 为识别出的报告根补齐协议字段（不改变章节内容）。
 *
 * @param record - 报告根对象
 */
export function coerceReportArtifactRoot(
  record: Record<string, unknown>,
): Record<string, unknown> {
  const next = { ...record };
  if (next.type !== "business-report") {
    next.type = "business-report";
  }
  if (next.version !== "1.0") {
    next.version = "1.0";
  }
  if (next.metadata && typeof next.metadata === "object" && !Array.isArray(next.metadata)) {
    const metadata = { ...(next.metadata as Record<string, unknown>) };
    if (typeof metadata.id !== "string" || !metadata.id.trim()) {
      metadata.id = "report-agent-draft";
    }
    next.metadata = metadata;
  }
  return next;
}

/**
 * 在分类前规范化 Agent 根对象：拆信封 + 补齐 report 协议。
 *
 * @param value - final_answer 解析结果
 * @returns 规范化后的根与推断类型
 */
export function normalizeArtifactRootForExtract(value: unknown): {
  root: Record<string, unknown>;
  artifactType: HarnessArtifactType;
  coerced: boolean;
} | undefined {
  const unwrapped = unwrapArtifactEnvelope(value);
  if (!unwrapped) {
    return undefined;
  }

  let coerced = false;
  let root = unwrapped;

  if (root.type === "business-report" || looksLikeReportDocumentRoot(root)) {
    const normalized = coerceReportArtifactRoot(root);
    coerced = normalized !== root || root.type !== "business-report";
    root = normalized;
    return { root, artifactType: "business-report", coerced };
  }

  const type = typeof root.type === "string" ? root.type.toLowerCase() : "";
  if (type === "report" || type === "business_report" || type === "businessreport") {
    const normalized = coerceReportArtifactRoot({ ...root, type: "business-report" });
    coerced = true;
    return { root: normalized, artifactType: "business-report", coerced };
  }

  if (looksLikeUiSchemaRoot(root)) {
    return { root, artifactType: "ui-schema", coerced: false };
  }

  if (root.type === "ui-schema" || (typeof root.title === "string" && looksLikeUiSchemaRoot(root))) {
    return { root, artifactType: "ui-schema", coerced: false };
  }

  return undefined;
}