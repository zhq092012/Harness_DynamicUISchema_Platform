import { componentCatalog } from "@/manifests/componentCatalog";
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
 * 移除未注册组件类型的 component block（保留其余章节内容）。
 *
 * @param document - 已通过 Zod 的报告
 */
export function stripUnknownComponentBlocks(document: ReportDocument): {
  changed: boolean;
  document: ReportDocument;
  removedPaths: string[];
} {
  const removedPaths: string[] = [];
  let changed = false;

  const sections = document.sections.map((section, sectionIndex) => {
    const blocks = section.blocks.filter((block, blockIndex) => {
      if (block.type !== "component") {
        return true;
      }
      const known = Boolean(componentCatalog[block.component.type]);
      if (!known) {
        removedPaths.push(
          `sections.${sectionIndex}.blocks.${blockIndex} (id=${block.id}).component.type=${block.component.type}`,
        );
        changed = true;
        return false;
      }
      return true;
    });
    if (blocks.length === 0 && section.blocks.length > 0) {
      removedPaths.push(`sections.${sectionIndex}: 全部嵌入组件无效，保留空章节占位`);
      changed = true;
      return {
        ...section,
        blocks: [
          {
            id: `${section.id}-placeholder`,
            type: "paragraph" as const,
            content: "（嵌入组件因类型未注册已移除，请根据 Manifest 重新生成图表块。）",
          },
        ],
      };
    }
    return { ...section, blocks };
  });

  if (!changed) {
    return { changed: false, document, removedPaths };
  }

  return {
    changed: true,
    document: { ...document, sections },
    removedPaths,
  };
}

/**
 * 对 ReportDocument JSON 文本执行有限轮次本地修复并重新校验。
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
          currentText = JSON.stringify(normalized.value, null, 2);
          continue;
        }
      }
      return { ok: false, text: currentText, errors: structured.errors, diagnostics };
    }

    const semantic = validateReportDocumentSemantics(structured.data);
    if (semantic.success) {
      return {
        ok: true,
        text: JSON.stringify(structured.data, null, 2),
        data: structured.data,
        errors: [],
        diagnostics,
      };
    }

    const stripped = stripUnknownComponentBlocks(structured.data);
    if (stripped.changed) {
      diagnostics.repairApplied = true;
      diagnostics.repairKinds.push("strip-unknown-components");
      diagnostics.warnings.push(
        `已移除未注册组件块：${stripped.removedPaths.join("；")}`,
      );
      currentText = JSON.stringify(stripped.document, null, 2);
      continue;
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