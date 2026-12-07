<script setup lang="ts">
import * as echarts from "echarts";
import type { ECharts, EChartsOption } from "echarts";
import {
  computed,
  onMounted,
  onUnmounted,
  ref,
  shallowRef,
  watch,
} from "vue";
import { useTheme } from "@/composables/useTheme";
import {
  chartTokensForResolvedTheme,
  readChartTokensFromDocument,
} from "@/theme/chartTokens";

/**
 * 折线图数据行。
 */
export type LineChartRow = Record<string, unknown>;

/**
 * 单条折线系列配置（由 Schema props 传入）。
 */
export interface LineChartSeriesConfig {
  /** rows 中的数值字段名 */
  field: string;
  /** 图例与系列显示名 */
  name: string;
}

/**
 * LineChart Props（不访问全局 DataSource）。
 */
export interface LineChartProps {
  /** 图表标题 */
  title: string;
  /** 折线图数据行 */
  data: LineChartRow[];
  /** X 轴分类字段名 */
  xField?: string;
  /** 多系列配置 */
  series: LineChartSeriesConfig[];
  /** 是否显示图例 */
  showLegend?: boolean;
  /** 是否显示 Tooltip */
  showTooltip?: boolean;
  /** 是否平滑曲线 */
  smooth?: boolean;
  /** 是否显示折线拐点 */
  showSymbol?: boolean;
  /** 图表高度（像素） */
  height?: number;
  /** X 轴名称 */
  xAxisName?: string;
  /** Y 轴名称 */
  yAxisName?: string;
}

const props = withDefaults(defineProps<LineChartProps>(), {
  xField: "time",
  showLegend: true,
  showTooltip: true,
  smooth: false,
  showSymbol: true,
  height: 280,
  xAxisName: "",
  yAxisName: "",
});

/** 主题变更代次，仅用于触发图表 option 重绘 */
const { themeRevision } = useTheme();

/** 图表容器 */
const chartRoot = ref<HTMLDivElement | null>(null);

/** ECharts 实例 */
const chartInstance = shallowRef<ECharts | null>(null);

let resizeObserver: ResizeObserver | null = null;

/** X 轴刻度文本 */
const xCategories = computed(() =>
  props.data.map((row) => String(row[props.xField] ?? "")),
);

/**
 * 将系列配置与数据行转为 ECharts line series。
 */
const lineSeries = computed(() => {
  return props.series.map((cfg) => {
    const values = props.data.map((row) => {
      const raw = row[cfg.field];
      return typeof raw === "number" ? raw : Number.parseFloat(String(raw ?? 0)) || 0;
    });
    return {
      name: cfg.name,
      type: "line" as const,
      smooth: props.smooth,
      showSymbol: props.showSymbol,
      symbolSize: 6,
      emphasis: { focus: "series" as const },
      data: values,
    };
  });
});

/** 是否配置了 Y 轴名称（用于 grid 留白） */
const hasYAxisName = computed(() => props.yAxisName.trim().length > 0);

/** 是否配置了 X 轴名称（用于 grid 留白） */
const hasXAxisName = computed(() => props.xAxisName.trim().length > 0);

/**
 * 构建 ECharts option。
 */
function currentChartTokens() {
  if (typeof document !== "undefined") {
    return readChartTokensFromDocument(document);
  }
  return chartTokensForResolvedTheme("light");
}

function buildOption(): EChartsOption {
  const tokens = currentChartTokens();
  const gridLeft = hasYAxisName.value ? 64 : 52;
  const gridBottom = props.showLegend ? 40 : hasXAxisName.value ? 40 : 32;

  return {
    color: [...tokens.seriesPalette],
    title: {
      text: props.title,
      left: "left",
      top: 4,
      textStyle: { fontSize: 14, fontWeight: 600, color: tokens.title },
    },
    tooltip: props.showTooltip
      ? {
          trigger: "axis",
          axisPointer: { type: "cross" },
          backgroundColor: tokens.tooltipBg,
          borderColor: tokens.tooltipBorder,
          textStyle: { color: tokens.tooltipText },
        }
      : { show: false },
    legend: props.showLegend
      ? {
          bottom: 0,
          textStyle: { fontSize: 11, color: tokens.legendText },
        }
      : { show: false },
    grid: {
      left: gridLeft,
      right: 24,
      top: 56,
      bottom: gridBottom,
      containLabel: false,
    },
    xAxis: {
      type: "category",
      name: props.xAxisName || undefined,
      nameLocation: "end",
      nameGap: 8,
      nameTextStyle: { fontSize: 11, color: tokens.axisLabel },
      data: xCategories.value,
      boundaryGap: false,
      axisLabel: { color: tokens.axisLabel, fontSize: 11 },
      axisLine: { lineStyle: { color: tokens.axisLine } },
    },
    yAxis: {
      type: "value",
      name: props.yAxisName || undefined,
      nameLocation: "middle",
      nameRotate: 90,
      nameGap: 36,
      nameTextStyle: { fontSize: 11, color: tokens.axisLabel, align: "center" },
      axisLabel: { color: tokens.axisLabel, fontSize: 11 },
      splitLine: { lineStyle: { color: tokens.gridLine } },
    },
    series: lineSeries.value,
  };
}

/** 重绘图表 */
function renderChart(): void {
  const chart = chartInstance.value;
  if (!chart) return;
  chart.setOption(buildOption(), { notMerge: true });
}

/** 初始化 */
function initChart(): void {
  const el = chartRoot.value;
  if (!el) return;
  const chart = echarts.init(el);
  chartInstance.value = chart;
  renderChart();
  resizeObserver = new ResizeObserver(() => chart.resize());
  resizeObserver.observe(el);
}

onMounted(() => initChart());

onUnmounted(() => {
  resizeObserver?.disconnect();
  resizeObserver = null;
  chartInstance.value?.dispose();
  chartInstance.value = null;
});

watch(
  () => [props.data, props.series, props.xField, props.smooth, props.showSymbol, props.showLegend, props.showTooltip, props.title, props.xAxisName, props.yAxisName] as const,
  () => renderChart(),
  { deep: true },
);

/**
 * 监听主题变更代次。
 * 回调不返回清理函数。
 * 作用：主题切换后刷新折线图轴、图例与 Tooltip 配色。
 */
watch(themeRevision, () => {
  renderChart();
});

const canvasStyle = computed(() => ({ height: `${props.height}px` }));
</script>

<template>
  <article class="line-chart">
    <div
      ref="chartRoot"
      class="line-chart__canvas"
      :style="canvasStyle"
      role="img"
      :aria-label="`${title} 折线图`"
    />
  </article>
</template>

<style scoped>
.line-chart {
  width: 100%;
  min-width: 0;
  background: var(--color-surface);
  border-radius: var(--radius-lg);
  padding: var(--space-3) var(--space-3) var(--space-2);
  box-shadow: var(--shadow-sm);
  box-sizing: border-box;
  border: 1px solid var(--color-border-subtle);
}

.line-chart__canvas {
  width: 100%;
  min-height: 200px;
}
</style>