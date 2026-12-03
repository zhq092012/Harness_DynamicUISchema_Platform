import {
  componentCatalog,
  registeredComponentTypes,
} from "@/manifests/componentCatalog";
import { validateComponentSemantics } from "@/schema/schemaValidator";
import type {
  ParseReportDocumentResult,
  ReportBlock,
  ReportDocument,
} from "@/schema/reportSchema";
import { parseReportDocumentStructure } from "@/schema/reportSchema";

/**
 * 报告语义校验结果。
 */
export interface ReportSemanticValidationResult {
  success: boolean;
  errors: string[];
  warnings: string[];
}

/**
 * 生成嵌入组件错误的 JSON 路径前缀。
 *
 * @param sectionIndex - 章节下标
 * @param blockIndex - 块下标
 * @param blockId - 块 id（便于 Agent 阅读）
 */
function componentBlockPathPrefix(
  sectionIndex: number,
  blockIndex: number,
  blockId: string,
): string {
  return `sections.${sectionIndex}.blocks.${blockIndex} (id=${blockId}).component`;
}

/**
 * 校验单个 component block：Registry + Manifest 语义（复用 UI Schema 校验链）。
 *
 * @param block - component 类型块
 * @param pathPrefix - 错误路径前缀
 * @returns 错误列表
 */
function validateComponentBlock(
  block: Extract<ReportBlock, { type: "component" }>,
  pathPrefix: string,
): string[] {
  const errors: string[] = [];
  const { component } = block;

  if (!componentCatalog[component.type]) {
    if (component.type === "table") {
      errors.push(
        `${pathPrefix}.type: 组件类型 "table" 未注册；表格组件 Schema type 必须为 "data-table"（见 get_data_table_definition）`,
      );
    } else {
      errors.push(
        `${pathPrefix}.type: 组件类型 "${component.type}" 未在 Manifest 注册`,
      );
    }
  }
  if (!registeredComponentTypes.includes(component.type)) {
    errors.push(
      `${pathPrefix}.type: 组件类型 "${component.type}" 未在 ComponentRegistry 注册`,
    );
  }

  const compErrors = validateComponentSemantics(component);
  for (const message of compErrors) {
    errors.push(`${pathPrefix}: ${message}`);
  }

  return errors;
}

/**
 * 对 ReportDocument 做语义层校验（当前主要为嵌入的 UISchemaComponent）。
 *
 * @param document - 已通过 Zod 的报告对象
 */
export function validateReportDocumentSemantics(
  document: ReportDocument,
): ReportSemanticValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  document.sections.forEach((section, sectionIndex) => {
    section.blocks.forEach((block, blockIndex) => {
      if (block.type !== "component") {
        return;
      }
      const prefix = componentBlockPathPrefix(sectionIndex, blockIndex, block.id);
      errors.push(...validateComponentBlock(block, prefix));
    });
  });

  return {
    success: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * JSON + Zod 结构 + 嵌入组件语义校验。
 *
 * @param raw - 报告 JSON 文本
 */
export function parseReportDocument(raw: string): ParseReportDocumentResult {
  const structured = parseReportDocumentStructure(raw);
  if (!structured.success) {
    return structured;
  }

  const semantic = validateReportDocumentSemantics(structured.data);
  if (!semantic.success) {
    return { success: false, errors: semantic.errors };
  }

  return { success: true, data: structured.data };
}