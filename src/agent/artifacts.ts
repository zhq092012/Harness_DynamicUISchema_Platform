/**
 * 定义Harness 生成产物的类型。
 */
import {
  looksLikeReportDocumentRoot,
  looksLikeUiSchemaRoot,
} from "@/agent/artifactNormalize";
import type { ReportDocument } from "@/schema/reportSchema";
import type { UISchema } from "@/schema/uiSchema";

/**
 * Harness 生成产物类型（与 UI Schema 页面生成并列）。
 * 业务 GenerationMode（data-dashboard 等）映射到此二者之一，勿混用。
 */
/** Harness 单轮响应产物类型 */
export type HarnessArtifactType =
  | "ui-schema"
  | "business-report"
  | "assistant-message";

/** 结构化产物回退到普通消息时的元信息 */
export interface ArtifactFallbackInfo {
  /** 原计划产物类型 */
  from: "ui-schema" | "business-report";
  /** 回退原因码 */
  reason: string;
}

/** 普通 assistant 正文产物 */
export interface AssistantMessageArtifact {
  /** 展示格式 */
  format: "markdown" | "text";
  /** 正文（Markdown 或纯文本） */
  content: string;
}

/** {@link HarnessArtifactType} 的规范别名（文档与跨模块引用） */
export type ArtifactType = HarnessArtifactType;

/**
 * Agent 成功输出的统一产物形态。
 */
export type GeneratedArtifact =
  | {
      type: "ui-schema";
      schema: UISchema;
      text: string;
    }
  | {
      type: "business-report";
      report: ReportDocument;
      text: string;
    }
  | {
      type: "assistant-message";
      message: AssistantMessageArtifact;
    };

/**
 * 根据解析后的 JSON 根对象判断产物类型。
 *
 * @param value - final_answer 解析结果
 */
export function classifyArtifactRoot(value: unknown): HarnessArtifactType | undefined {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  const record = value as Record<string, unknown>;
  // 如果记录的类型是业务报告，则返回业务报告类型
  if (record.type === "business-report" || looksLikeReportDocumentRoot(record)) {
    return "business-report";
  }
  const legacyType = typeof record.type === "string" ? record.type.toLowerCase() : "";
  // 如果记录的类型是业务报告，则返回业务报告类型
  if (legacyType === "report" || legacyType === "business_report") {
    return "business-report";
  }
  if (looksLikeUiSchemaRoot(record)) {
    return "ui-schema";
  }
  return undefined;
}