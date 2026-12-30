import { shouldPreferBusinessReportIntent } from "../../src/schema/reportIntent.js";

/**
 * 业务侧生成模式（与最终产物类型 HarnessArtifactType 不同）。
 */
export type GenerationMode =
  /** 合并后的 UI Schema 大屏 */
  | "dashboard"
  /** Agent 直接生成独立 HTML */
  | "static-html"
  /** 数据中台大屏，产物是 UI Schema。 */
  | "data-dashboard"
  /** 卫星态势大屏，产物是 UI Schema。与云图场景分开。 */
  | "situation-dashboard"
  /** 业务报告，产物是 ReportDocument。 */
  | "report"
  /** 普通对话，产物是 assistant-message。 */
  | "assistant-chat"
  /** 旧版云图会话与 API 兼容标识，不是 UI 生成模式。 */
  | "cloudmap";

/** 合法 GenerationMode 取值集合。 */
export const GENERATION_MODES: readonly GenerationMode[] = [
  "dashboard",
  "static-html",
  "report",
  "assistant-chat",
] as const;

/**
 * goal 内嵌的显式业务模式标记前缀（后跟 mode 值与 >>>）。
 */
export const HARNESS_GENERATION_MODE_TAG_PREFIX = "<<<HARNESS_GENERATION_MODE:";

/**
 * 生成写入 goal 的业务模式标记行。
 *
 * @param mode - 显式 GenerationMode
 */
export function harnessGenerationModeTag(mode: GenerationMode): string {
  return `${HARNESS_GENERATION_MODE_TAG_PREFIX}${mode}>>>`;
}

/**
 * 解析请求体中的 mode 字段。
 *
 * @param value - 前端或代理传入的原始值
 * @returns 合法模式或 undefined（未传）
 */
export function parseGenerationMode(value: unknown): GenerationMode | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }
  return ([...GENERATION_MODES, "data-dashboard", "situation-dashboard", "cloudmap"] as readonly string[]).includes(trimmed)
    ? (trimmed as GenerationMode)
    : undefined;
}

/**
 * 从用户自然语言推断业务模式（仅在未传显式 mode 时使用）。
 *
 * @param message - 用户原文
 * @returns 推断模式；无法推断时 undefined（走 legacy 页面/报告正则）
 */
export function inferGenerationModeFromMessage(
  message: string,
): GenerationMode | undefined {
  const text = message.trim();
  if (!text) {
    return undefined;
  }
  if (
    /生成页面|建站|仪表盘|监控大屏|做大屏|画个图|单独.*图|只要.*柱状图|只要.*饼图/.test(
      text,
    ) &&
    !/报告/.test(text)
  ) {
    return "data-dashboard";
  }
  if (
    /报告|汇总成文|整理成.*报告|运行情况分析|态势.*报告|卫星态势报告|风险评估|任务执行.*总结|对比.*方案.*报告|business-report/i.test(
      text,
    )
  ) {
    return "report";
  }
  if (
    /态势|轨迹|轨道|仿真|播放|回放|地面站|监视区域|空间分布|graph-view|关系图|通信链路|地图.*卫星/i.test(
      text,
    )
  ) {
    return "situation-dashboard";
  }
  if (/数据中台|指标大盘|运营监控|分类统计|趋势分析|明细表/i.test(text)) {
    return "data-dashboard";
  }
  return undefined;
}

/**
 * 是否应走业务报告 goal 分支。
 * 显式 report 强制为 true；显式两种大屏强制为 false；否则沿用 reportIntent。
 *
 * @param options - 显式 mode 与用户消息
 */
export function resolvePreferBusinessReport(options: {
  generationMode?: GenerationMode;
  message: string;
}): boolean {
  if (options.generationMode === "report") {
    return true;
  }
  if (
    options.generationMode === "data-dashboard" ||
    options.generationMode === "situation-dashboard" ||
    options.generationMode === "dashboard" ||
    options.generationMode === "static-html" ||
    options.generationMode === "assistant-chat" ||
    options.generationMode === "cloudmap"
  ) {
    return false;
  }
  return shouldPreferBusinessReportIntent(options.message);
}
