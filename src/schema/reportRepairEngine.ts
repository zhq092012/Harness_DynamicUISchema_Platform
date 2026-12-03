import type { ReportDocument } from "@/schema/reportSchema";
import { parseReportDocumentStructure } from "@/schema/reportSchema";
import { validateReportDocumentSemantics } from "@/schema/reportValidator";

/** 默认最大修复轮数 */
export const REPORT_REPAIR_MAX_ROUNDS = 3;

/**
 * 报告修复诊断信息。
 */
export interface ReportRepairDiagnostics {
  repairRounds: number;
  repairApplied: boolean;
  repairKinds: string[];
  warnings: string[];
}

/**
 * 浅层规范化：修补常见 Agent 输出错误（不改变业务章节意图）。
 *
 * @param raw - 原始对象
 */
export function normalizeReportDocumentShallow(
  raw: Record<string, unknown>,
): { changed: boolean; value: Record<string, unknown> } {
  const value = { ...raw };
  let changed = false;

  if (value.version !== "1.0") {
    value.version = "1.0";
    changed = true;
  }
  if (value.type !== "business-report") {
    value.type = "business-report";
    changed = true;
  }

  if (value.metadata && typeof value.metadata === "object" && !Array.isArray(value.metadata)) {
    const metadata = { ...(value.metadata as Record<string, unknown>) };
    if (typeof metadata.id !== "string" || !metadata.id.trim()) {
      metadata.id = "report-draft";
      changed = true;
    }
    if (typeof metadata.title !== "string" || !metadata.title.trim()) {
      metadata.title = "业务分析报告";
      changed = true;
    }
    value.metadata = metadata;
  }

  return { changed, value };
}

/**
 * 对 ReportDocument JSON 文本执行有限轮次本地修复并重新校验。
 * 不删除未注册 component block；语义错误原样返回路径。
 *
 * @param rawText - Agent 输出的报告 JSON 文本
 */
export function repairReportDocumentText(rawText: string): {
  ok: boolean;
  text: string;
  data?: ReportDocument;
  errors: string[];
  diagnostics: ReportRepairDiagnostics;
} {
  const diagnostics: ReportRepairDiagnostics = {
    repairRounds: 0,
    repairApplied: false,
    repairKinds: [],
    warnings: [],
  };

  let currentText = rawText;

  for (let round = 0; round < REPORT_REPAIR_MAX_ROUNDS; round += 1) {
    diagnostics.repairRounds = round + 1;

    const structured = parseReportDocumentStructure(currentText);
    if (!structured.success) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(currentText);
      } catch {
        return { ok: false, text: currentText, errors: structured.errors, diagnostics };
      }
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const normalized = normalizeReportDocumentShallow(parsed as Record<string, unknown>);
        if (normalized.changed) {
          diagnostics.repairApplied = true;
          diagnostics.repairKinds.push("normalize-root");
          diagnostics.warnings.push("已自动补齐 version/type/metadata 根字段");
          currentText = JSON.stringify(normalized.value, null, 2);
          continue;
        }
      }
      return { ok: false, text: currentText, errors: structured.errors, diagnostics };
    }

    const semantic = validateReportDocumentSemantics(structured.data);
    if (semantic.success) {
      if (diagnostics.repairApplied) {
        diagnostics.warnings.push("结构层修复后通过语义校验");
      }
      return {
        ok: true,
        text: JSON.stringify(structured.data, null, 2),
        data: structured.data,
        errors: [],
        diagnostics,
      };
    }

    return {
      ok: false,
      text: currentText,
      errors: semantic.errors,
      diagnostics,
    };
  }

  const last = parseReportDocumentStructure(currentText);
  return {
    ok: false,
    text: currentText,
    errors: last.success ? ["报告修复已达轮次上限"] : last.errors,
    diagnostics,
  };
}