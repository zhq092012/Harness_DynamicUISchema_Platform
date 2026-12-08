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
  // 如果记录的 metadata 不是对象，则返回 false
  if (!record.metadata || typeof record.metadata !== "object" || Array.isArray(record.metadata)) {
    return false;
  }
  // 如果记录的 sections 不是数组，则返回 false
  if (!Array.isArray(record.sections) || record.sections.length === 0) {
    return false;
  }
  // 如果记录的 metadata 的 title 不是字符串，则返回 false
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

  // 如果记录是业务报告或 UI Schema，则返回记录
  if (looksLikeReportDocumentRoot(record) || looksLikeUiSchemaRoot(record)) {
    return record;
  }
  // 如果记录的类型是业务报告或 UI Schema，则返回记录
  if (record.type === "business-report" || record.type === "ui-schema") {
    return record;
  }

  // 遍历常见 Agent 包装层键名
  for (const key of ARTIFACT_ENVELOPE_KEYS) {
    // 获取嵌套记录
    const nested = record[key];
    if (nested && typeof nested === "object" && !Array.isArray(nested)) {
      // 展开一层或多层信封，直到得到可分类根对象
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
  // 如果记录的类型不是业务报告，则补齐业务报告类型
  if (next.type !== "business-report") {
    next.type = "business-report";
  } // 如果记录的版本不是 1.0，则补齐版本
  if (next.version !== "1.0") {
    next.version = "1.0";
  } // 如果记录的 metadata 是对象，则补齐 metadata
  if (next.metadata && typeof next.metadata === "object" && !Array.isArray(next.metadata)) {
    // 获取 metadata 对象
    const metadata = { ...(next.metadata as Record<string, unknown>) };
    if (typeof metadata.id !== "string" || !metadata.id.trim()) {
      // 如果 metadata 的 id 不是字符串，则补齐 id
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
  // 展开一层或多层信封，直到得到可分类根对象
  const unwrapped = unwrapArtifactEnvelope(value);
  // 如果展开失败，则返回 undefined
  if (!unwrapped) {
    return undefined;
  }

  // 是否补齐协议
  let coerced = false;
  // 根对象
  let root = unwrapped;

  // 如果根对象的类型是业务报告或 looksLikeReportDocumentRoot(root)) {
  if (root.type === "business-report" || looksLikeReportDocumentRoot(root)) {
    const normalized = coerceReportArtifactRoot(root);
    coerced = normalized !== root || root.type !== "business-report";
    root = normalized;
    return { root, artifactType: "business-report", coerced };
  }

  // 获取根对象的类型
  const type = typeof root.type === "string" ? root.type.toLowerCase() : "";
  // 如果根对象的类型是报告，则补齐业务报告类型
  if (type === "report" || type === "business_report" || type === "businessreport") {
    // 补齐业务报告类型
    const normalized = coerceReportArtifactRoot({ ...root, type: "business-report" });
    // 是否补齐协议
    coerced = true;
    return { root: normalized, artifactType: "business-report", coerced };
  }

  // 如果根对象是 UI Schema，则返回根对象
  if (looksLikeUiSchemaRoot(root)) {
    return { root, artifactType: "ui-schema", coerced: false };
  }

  // 如果根对象的类型是 UI Schema，则返回根对象
  if (root.type === "ui-schema" || (typeof root.title === "string" && looksLikeUiSchemaRoot(root))) {
    return { root, artifactType: "ui-schema", coerced: false };
  }

  // 返回 undefined
  return undefined;
}