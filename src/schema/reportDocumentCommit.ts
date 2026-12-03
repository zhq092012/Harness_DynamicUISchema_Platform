import { parseReportDocument } from "@/schema/reportValidator";
import {
  repairReportDocumentText,
  type ReportRepairDiagnostics,
} from "@/schema/reportRepairEngine";
import type { ReportDocument } from "@/schema/reportSchema";

/**
 * Agent 报告提交结果。
 */
export interface CommitAgentReportResult {
  ok: boolean;
  data?: ReportDocument;
  reportText: string;
  errors: string[];
  diagnostics: ReportRepairDiagnostics;
  warnings: string[];
}

/**
 * 校验 Agent 报告输出；失败时触发有限轮次本地修复。
 *
 * @param reportText - ReportDocument JSON 文本
 */
export function commitAgentReportDocument(reportText: string): CommitAgentReportResult {
  const firstPass = parseReportDocument(reportText);
  if (firstPass.success) {
    return {
      ok: true,
      data: firstPass.data,
      reportText,
      errors: [],
      diagnostics: {
        repairRounds: 0,
        repairApplied: false,
        repairKinds: [],
        warnings: [],
      },
      warnings: [],
    };
  }

  const repaired = repairReportDocumentText(reportText);
  return {
    ok: repaired.ok,
    data: repaired.data,
    reportText: repaired.text,
    errors: repaired.errors,
    diagnostics: repaired.diagnostics,
    warnings: repaired.diagnostics.warnings,
  };
}