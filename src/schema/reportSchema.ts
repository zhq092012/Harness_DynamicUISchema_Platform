/**
 * 报告 Schema。
 */
import { z } from "zod";
import { uiSchemaComponentSchema } from "@/schema/uiSchema";

/**
 * 报告元信息（必填 id、title）。
 */
export const reportMetadataSchema = z.object({
  /** 报告唯一标识 */
  id: z.string().min(1, "metadata.id 不能为空"),
  /** 报告标题 */
  title: z.string().min(1, "metadata.title 不能为空"),
  subtitle: z.string().optional(),
  reportNo: z.string().optional(),
  reportDate: z.string().optional(),
  author: z.string().optional(),
  organization: z.string().optional(),
  subject: z.string().optional(),
  tags: z.array(z.string()).optional(),
});

/**
 * 执行摘要（整段可选）。
 */
export const reportSummarySchema = z.object({
  title: z.string().optional(),
  content: z.string().optional(),
  keyFindings: z.array(z.string().min(1)).optional(),
  conclusion: z.string().optional(),
});

/** 段落块 */
const reportParagraphBlockSchema = z.object({
  id: z.string().min(1, "block.id 不能为空"),
  type: z.literal("paragraph"),
  content: z.string().min(1, "paragraph.content 不能为空"),
});

/** 列表块 */
const reportListBlockSchema = z.object({
  id: z.string().min(1),
  type: z.literal("list"),
  ordered: z.boolean(),
  items: z.array(z.string().min(1)).min(1, "list.items 至少一项"),
});

/** 提示块 */
const reportCalloutBlockSchema = z.object({
  id: z.string().min(1),
  type: z.literal("callout"),
  tone: z.enum(["info", "success", "warning", "danger"]),
  title: z.string().optional(),
  content: z.string().min(1),
});

/** 缺失指标常见占位文案（解析时归一为 null） */
const METRIC_MISSING_VALUE_LABELS = new Set([
  "未提供",
  "未给出",
  "数据缺失",
  "N/A",
  "n/a",
  "—",
  "-",
]);

/**
 * metric-group 指标值：允许 string | number | null。
 * `undefined` 与上表占位文案在 Zod 预处理阶段归一为 null。
 */
const reportMetricValueSchema = z.preprocess((val) => {
  if (val === undefined) {
    return null;
  }
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed || METRIC_MISSING_VALUE_LABELS.has(trimmed)) {
      return null;
    }
  }
  return val;
}, z.union([z.string(), z.number(), z.null()]));

/** metric-group 单项 */
export const reportMetricItemSchema = z.object({
  label: z.string().min(1),
  /** null 表示数据缺失（禁止用 0 冒充） */
  value: reportMetricValueSchema,
  unit: z.string().optional(),
  description: z.string().optional(),
  status: z.enum(["normal", "success", "warning", "danger"]).optional(),
});

/** 指标组块 */
const reportMetricGroupBlockSchema = z.object({
  id: z.string().min(1),
  type: z.literal("metric-group"),
  title: z.string().optional(),
  items: z.array(reportMetricItemSchema).min(1, "metric-group.items 至少一项"),
});

/**
 * 嵌入既有 UI Schema 组件实例（复用 props / bindings / events 协议）。
 */
const reportComponentBlockSchema = z.object({
  id: z.string().min(1),
  type: z.literal("component"),
  component: uiSchemaComponentSchema,
});

/** 分隔线块 */
const reportDividerBlockSchema = z.object({
  id: z.string().min(1),
  type: z.literal("divider"),
});

const reportTableBlockSchema = z.object({
  id: z.string().min(1),
  type: z.literal("table"),
  caption: z.string().min(1),
  headers: z.array(z.string().min(1)).min(1),
  rows: z.array(z.array(z.string())).min(1),
}).refine((table) => table.rows.every((row) => row.length === table.headers.length), {
  path: ["rows"], message: "表格行与表头的列数不一致",
});

/**
 * 报告内容块 discriminated union（第一版）。
 */
export const reportBlockSchema = z.discriminatedUnion("type", [
  reportParagraphBlockSchema,
  reportListBlockSchema,
  reportCalloutBlockSchema,
  reportMetricGroupBlockSchema,
  reportComponentBlockSchema,
  reportDividerBlockSchema,
  reportTableBlockSchema,
]);

/** 报告章节 */
export const reportSectionSchema = z.object({
  id: z.string().min(1, "section.id 不能为空"),
  title: z.string().min(1, "section.title 不能为空"),
  description: z.string().optional(),
  blocks: z.array(reportBlockSchema).min(1, "section.blocks 至少包含一个 block"),
});

/**
 * ReportDocument / Business Report 根结构（与 UI Schema 独立）。
 */
export const reportDocumentSchema = z
  .object({
    version: z.literal("1.0"),
    type: z.literal("business-report"),
    metadata: reportMetadataSchema,
    summary: reportSummarySchema.optional(),
    sections: z.array(reportSectionSchema).min(1, "sections 不能为空"),
    settings: z.record(z.string(), z.unknown()).optional(),
  })
  .superRefine((doc, ctx) => {
    const sectionIds = new Set<string>();
    doc.sections.forEach((section, sectionIndex) => {
      if (sectionIds.has(section.id)) {
        ctx.addIssue({
          code: "custom",
          message: `section id "${section.id}" 重复`,
          path: ["sections", sectionIndex, "id"],
        });
      } else {
        sectionIds.add(section.id);
      }
    });

    const blockIds = new Map<string, string>();
    doc.sections.forEach((section, sectionIndex) => {
      section.blocks.forEach((block, blockIndex) => {
        if (blockIds.has(block.id)) {
          ctx.addIssue({
            code: "custom",
            message: `block id "${block.id}" 重复（已与 ${blockIds.get(block.id)} 冲突）`,
            path: ["sections", sectionIndex, "blocks", blockIndex, "id"],
          });
        } else {
          blockIds.set(block.id, `sections.${sectionIndex}.blocks.${blockIndex}`);
        }
      });
    });
  });

export type ReportMetadata = z.infer<typeof reportMetadataSchema>;
export type ReportSummary = z.infer<typeof reportSummarySchema>;
export type ReportMetricItem = z.infer<typeof reportMetricItemSchema>;
export type ReportBlock = z.infer<typeof reportBlockSchema>;
export type ReportSection = z.infer<typeof reportSectionSchema>;
/** 业务报告文档根类型 */
export type ReportDocument = z.infer<typeof reportDocumentSchema>;

export interface ParseReportDocumentSuccess {
  success: true;
  data: ReportDocument;
}

export interface ParseReportDocumentFailure {
  success: false;
  errors: string[];
}

export type ParseReportDocumentResult =
  | ParseReportDocumentSuccess
  | ParseReportDocumentFailure;

/**
 * 将 Zod issue 格式化为带 JSON 路径的错误文案。
 *
 * @param path - Zod 路径片段
 * @param message - 错误说明
 */
function formatZodPathError(path: PropertyKey[], message: string): string {
  const pathText =
    path.length > 0 ? path.map((segment) => String(segment)).join(".") : "root";
  return `${pathText}: ${message}`;
}

/**
 * 仅 JSON + Zod 结构校验（不含 component Manifest 语义）。
 *
 * @param raw - JSON 文本
 */
export function parseReportDocumentStructure(
  raw: string,
): ParseReportDocumentResult {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (e) {
    const message = e instanceof Error ? e.message : "JSON 解析失败";
    return { success: false, errors: [`JSON 格式错误: ${message}`] };
  }

  const result = reportDocumentSchema.safeParse(json);
  if (!result.success) {
    const errors = result.error.issues.map((issue) =>
      formatZodPathError(issue.path, issue.message),
    );
    return { success: false, errors };
  }

  return { success: true, data: result.data };
}
