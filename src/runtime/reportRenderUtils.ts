import type { ReportBlock, ReportDocument } from "@/schema/reportSchema";

/**
 * 报告各 block type 数量统计（用于测试与诊断）。
 *
 * @param document - 报告文档
 */
export function summarizeReportBlockTypes(
  document: ReportDocument,
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const section of document.sections) {
    for (const block of section.blocks) {
      counts[block.type] = (counts[block.type] ?? 0) + 1;
    }
  }
  return counts;
}

/**
 * 收集报告中所有嵌入的 UISchemaComponent id。
 *
 * @param document - 报告文档
 */
export function collectEmbeddedComponentIds(document: ReportDocument): string[] {
  const ids: string[] = [];
  for (const section of document.sections) {
    for (const block of section.blocks) {
      if (block.type === "component") {
        ids.push(block.component.id);
      }
    }
  }
  return ids;
}

/**
 * 判断 block 是否为整行宽的可视化组件块。
 *
 * @param block - 内容块
 */
export function isFullWidthReportBlock(block: ReportBlock): boolean {
  return block.type === "component";
}