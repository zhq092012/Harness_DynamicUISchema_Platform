import type { EChartsOption } from "echarts";

/** 柱状图方向。未配置时按纵向处理。 */
export type BarChartOrientation = "vertical" | "horizontal";

/** 柱状图一行已经解析好的分类和数值。 */
export interface BarChartPoint {
  category: string;
  value: number;
}

/** 默认柱色、选中柱色、其余变淡色 */
const BAR_COLOR = "#3b82f6";
const BAR_COLOR_SELECTED = "#f59e0b";
const BAR_COLOR_DIM = "#94a3b8";

/**
 * 把未知方向收成合法值。空值使用纵向。
 *
 * @param orientation - Schema 或 Props 中的方向
 * @returns vertical 或 horizontal
 */
export function normalizeBarOrientation(orientation: unknown): BarChartOrientation {
  return orientation === "horizontal" ? "horizontal" : "vertical";
}

/**
 * 从 ECharts 点击参数读取分类和数值。
 *
 * @param params - 图表 click 事件参数
 * @returns 可交给 category-click 的载荷；不是柱子时返回 undefined
 */
export function readBarClick(params: {
  componentType?: string;
  seriesType?: string;
  name?: unknown;
  value?: unknown;
}): { category: string; value: number } | undefined {
  if (params.componentType !== "series" || params.seriesType !== "bar") {
    return undefined;
  }
  const category = String(params.name ?? "");
  const value =
    typeof params.value === "number"
      ? params.value
      : Number.parseFloat(String(params.value ?? 0)) || 0;
  return { category, value };
}

/**
 * 按方向生成柱状图 option。横向时分类在 Y 轴，数值在 X 轴。
 *
 * @param input - 标题、点位、选中分类和方向
 * @returns ECharts option
 */
export function buildBarChartOption(input: {
  title: string;
  points: BarChartPoint[];
  selectedCategory?: string;
  orientation?: BarChartOrientation;
}): EChartsOption {
  const horizontal = normalizeBarOrientation(input.orientation) === "horizontal";
  const categories = input.points.map((point) => point.category);
  const selected = input.selectedCategory;
  const categoryAxis = {
    type: "category" as const,
    data: categories,
    axisLabel: { color: "#64748b", fontSize: 11 },
    axisLine: { lineStyle: { color: "#e2e8f0" } },
  };
  const valueAxis = {
    type: "value" as const,
    axisLabel: { color: "#64748b", fontSize: 11 },
    splitLine: { lineStyle: { color: "#f1f5f9" } },
  };

  return {
    title: {
      text: input.title,
      left: "left",
      textStyle: { fontSize: 14, fontWeight: 600, color: "#0f172a" },
    },
    grid: { left: horizontal ? 88 : 48, right: 16, top: 48, bottom: 32 },
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    xAxis: horizontal ? valueAxis : categoryAxis,
    yAxis: horizontal ? categoryAxis : valueAxis,
    series: [
      {
        type: "bar",
        data: input.points.map((point) => {
          const isSelected = selected !== undefined && point.category === selected;
          const hasSelection = selected !== undefined && selected !== "";
          let color = BAR_COLOR;
          if (isSelected) color = BAR_COLOR_SELECTED;
          else if (hasSelection) color = BAR_COLOR_DIM;
          return {
            value: point.value,
            itemStyle: {
              color,
              borderRadius: horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0],
            },
          };
        }),
        barMaxWidth: 48,
        emphasis: { itemStyle: { opacity: 0.92 } },
      },
    ],
  };
}
