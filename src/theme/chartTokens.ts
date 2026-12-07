import type { ResolvedTheme } from "@/theme/themeState";

/** ECharts 配色所需的语义 Token 快照（与 theme.css 中 --chart-* 对应） */
export interface ChartThemeTokens {
  /** 主轴/分类轴标签文字色 */
  axisLabel: string;
  /** 坐标轴线色 */
  axisLine: string;
  /** 网格分割线色 */
  gridLine: string;
  /** 图表标题文字色 */
  title: string;
  /** 图例文字色 */
  legendText: string;
  /** Tooltip 背景 */
  tooltipBg: string;
  /** Tooltip 文字 */
  tooltipText: string;
  /** Tooltip 边框 */
  tooltipBorder: string;
  /** 默认柱/线系列主色 */
  seriesPrimary: string;
  /** 选中柱高亮色 */
  barSelected: string;
  /** 未选中柱变淡色 */
  barDim: string;
  /** 饼图扇区描边（与表面色一致） */
  pieSliceBorder: string;
  /** 折线/饼图系列色板 */
  seriesPalette: [string, string, string, string, string];
}

/** Light 主题下图表 Token 默认值（与 theme.css 保持同步，供 Node 单测与首屏回退） */
export const LIGHT_CHART_TOKENS: ChartThemeTokens = {
  axisLabel: "#64748b",
  axisLine: "#e2e8f0",
  gridLine: "#f1f5f9",
  title: "#0f172a",
  legendText: "#64748b",
  tooltipBg: "#ffffff",
  tooltipText: "#0f172a",
  tooltipBorder: "#e2e8f0",
  seriesPrimary: "#3b82f6",
  barSelected: "#f59e0b",
  barDim: "#94a3b8",
  pieSliceBorder: "#ffffff",
  seriesPalette: ["#3b82f6", "#10b981", "#f59e0b", "#8b5cf6", "#ec4899"],
};

/** Dark 主题下图表 Token 默认值 */
export const DARK_CHART_TOKENS: ChartThemeTokens = {
  axisLabel: "#94a3b8",
  axisLine: "#334155",
  gridLine: "#1e293b",
  title: "#e2e8f0",
  legendText: "#94a3b8",
  tooltipBg: "#1e293b",
  tooltipText: "#e2e8f0",
  tooltipBorder: "#475569",
  seriesPrimary: "#60a5fa",
  barSelected: "#fbbf24",
  barDim: "#64748b",
  pieSliceBorder: "#111827",
  seriesPalette: ["#60a5fa", "#34d399", "#fbbf24", "#a78bfa", "#f472b6"],
};

const TOKEN_CSS_MAP: Record<keyof ChartThemeTokens, string | null> = {
  axisLabel: "--chart-axis-label",
  axisLine: "--chart-axis",
  gridLine: "--chart-grid",
  title: "--chart-title",
  legendText: "--chart-legend-text",
  tooltipBg: "--chart-tooltip-bg",
  tooltipText: "--chart-tooltip-text",
  tooltipBorder: "--chart-tooltip-border",
  seriesPrimary: "--chart-color-1",
  barSelected: "--chart-bar-selected",
  barDim: "--chart-bar-dim",
  pieSliceBorder: "--color-surface",
  seriesPalette: null,
};

/**
 * 按解析主题返回静态图表 Token 快照。
 *
 * @param resolved - light 或 dark
 */
export function chartTokensForResolvedTheme(resolved: ResolvedTheme): ChartThemeTokens {
  return resolved === "dark" ? DARK_CHART_TOKENS : LIGHT_CHART_TOKENS;
}

/**
 * 从文档根上的 CSS 变量读取图表 Token；缺失时回退到 Light 默认值。
 *
 * @param doc - 浏览器 document
 */
export function readChartTokensFromDocument(doc: Document): ChartThemeTokens {
  const base = chartTokensForResolvedTheme(
    doc.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light",
  );
  if (typeof doc.defaultView === "undefined" || doc.defaultView === null) {
    return base;
  }
  const styles = doc.defaultView.getComputedStyle(doc.documentElement);
  const readVar = (name: string, fallback: string): string => {
    const value = styles.getPropertyValue(name).trim();
    return value.length > 0 ? value : fallback;
  };

  const palette: ChartThemeTokens["seriesPalette"] = [
    readVar("--chart-color-1", base.seriesPalette[0]),
    readVar("--chart-color-2", base.seriesPalette[1]),
    readVar("--chart-color-3", base.seriesPalette[2]),
    readVar("--chart-color-4", base.seriesPalette[3]),
    readVar("--chart-color-5", base.seriesPalette[4]),
  ];

  return {
    axisLabel: readVar(TOKEN_CSS_MAP.axisLabel!, base.axisLabel),
    axisLine: readVar(TOKEN_CSS_MAP.axisLine!, base.axisLine),
    gridLine: readVar(TOKEN_CSS_MAP.gridLine!, base.gridLine),
    title: readVar(TOKEN_CSS_MAP.title!, base.title),
    legendText: readVar(TOKEN_CSS_MAP.legendText!, base.legendText),
    tooltipBg: readVar(TOKEN_CSS_MAP.tooltipBg!, base.tooltipBg),
    tooltipText: readVar(TOKEN_CSS_MAP.tooltipText!, base.tooltipText),
    tooltipBorder: readVar(TOKEN_CSS_MAP.tooltipBorder!, base.tooltipBorder),
    seriesPrimary: readVar(TOKEN_CSS_MAP.seriesPrimary!, base.seriesPrimary),
    barSelected: readVar(TOKEN_CSS_MAP.barSelected!, base.barSelected),
    barDim: readVar(TOKEN_CSS_MAP.barDim!, base.barDim),
    pieSliceBorder: readVar(TOKEN_CSS_MAP.pieSliceBorder!, base.pieSliceBorder),
    seriesPalette: palette,
  };
}