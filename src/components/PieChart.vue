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
 * 饼图数据行：字段名由 categoryField / valueField 指定。
 */
export type PieChartRow = Record<string, unknown>;

/**
 * segment-click 事件载荷。
 */
export interface PieChartSegmentClickPayload {
  /** 被点击的分类名 */
  category: string;
  /** 该分类对应的数值 */
  value: number;
}

/**
 * PieChart 组件 Props（仅通过 Props 注入数据，不访问全局 DataSource）。
 */
export interface PieChartProps {
  /** 图表标题 */
  title: string;
  /** 饼图数据源 */
  data: PieChartRow[];
  /** 分类字段名 */
  categoryField?: string;
  /** 数值字段名 */
  valueField?: string;
  /** 是否显示图例 */
  showLegend?: boolean;
  /** 是否在扇区上显示标签 */
  showLabel?: boolean;
  /** 标签是否显示百分比（需 showLabel 为 true） */
  showPercentage?: boolean;
  /**
   * 环形图内半径（百分比字符串，如 \"40%\"；0 或 \"0%\" 时为普通饼图）。
   */
  innerRadius?: string | number;
  /** 图表容器高度（像素） */
  height?: number;
}

const props = withDefaults(defineProps<PieChartProps>(), {
  categoryField: "category",
  valueField: "count",
  showLegend: true,
  showLabel: false,
  showPercentage: true,
  innerRadius: 0,
  height: 280,
});

const emit = defineEmits<{
  /** 用户点击扇区时触发 */
  "segment-click": [payload: PieChartSegmentClickPayload];
}>();

/** 主题变更代次，仅用于触发图表 option 重绘 */
const { themeRevision } = useTheme();

/** 图表 DOM 容器 */
const chartRoot = ref<HTMLDivElement | null>(null);

/** ECharts 实例 */
const chartInstance = shallowRef<ECharts | null>(null);

/** ResizeObserver */
let resizeObserver: ResizeObserver | null = null;

/**
 * 将 innerRadius 规范为 ECharts 百分比字符串。
 *
 * @param raw - Props.innerRadius
 * @returns 如 \"0%\" 或 \"40%\"
 */
function normalizeInnerRadius(raw: string | number | undefined): string {
  if (raw === undefined || raw === null || raw === "" || raw === 0 || raw === "0") {
    return "0%";
  }
  if (typeof raw === "number") {
    return `${raw}%`;
  }
  const trimmed = String(raw).trim();
  return trimmed.endsWith("%") ? trimmed : `${trimmed}%`;
}

/**
 * 从 data 提取 { name, value } 序列。
 */
const chartSeriesData = computed(() => {
  return props.data.map((row) => {
    const category = String(row[props.categoryField] ?? "");
    const raw = row[props.valueField];
    const value =
      typeof raw === "number" ? raw : Number.parseFloat(String(raw ?? 0)) || 0;
    return { name: category, value };
  });
});

/**
 * 构建饼图 label formatter。
 *
 * @returns ECharts label formatter 或 undefined
 */
function buildLabelFormatter():
  | ((params: { name: string; value: number; percent?: number }) => string)
  | undefined {
  if (!props.showLabel) {
    return undefined;
  }
  return (params) => {
    const name = params.name ?? "";
    if (props.showPercentage && typeof params.percent === "number") {
      return `${name}\n${params.percent.toFixed(1)}%`;
    }
    return `${name}\n${params.value}`;
  };
}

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
  const inner = normalizeInnerRadius(props.innerRadius);
  const outer = "70%";
  const radius: [string, string] | string = inner === "0%" ? outer : [inner, outer];

  return {
    color: [...tokens.seriesPalette],
    title: {
      text: props.title,
      left: "left",
      textStyle: { fontSize: 14, fontWeight: 600, color: tokens.title },
    },
    tooltip: {
      trigger: "item",
      backgroundColor: tokens.tooltipBg,
      borderColor: tokens.tooltipBorder,
      textStyle: { color: tokens.tooltipText },
      formatter: (p) => {
        const item = p as { name?: string; value?: number; percent?: number };
        const percent =
          typeof item.percent === "number" ? ` (${item.percent.toFixed(1)}%)` : "";
        return `${item.name ?? ""}: ${item.value ?? ""}${percent}`;
      },
    },
    legend: props.showLegend
      ? {
          orient: "horizontal",
          bottom: 0,
          textStyle: { fontSize: 11, color: tokens.legendText },
        }
      : { show: false },
    series: [
      {
        type: "pie",
        radius,
        center: ["50%", "48%"],
        avoidLabelOverlap: true,
        itemStyle: {
          borderRadius: 4,
          borderColor: tokens.pieSliceBorder,
          borderWidth: 2,
        },
        label: {
          show: props.showLabel,
          formatter: buildLabelFormatter() as unknown as string,
          fontSize: 11,
        },
        emphasis: {
          scale: true,
          scaleSize: 6,
        },
        data: chartSeriesData.value,
      },
    ],
  };
}

/**
 * 重绘图表。
 */
function renderChart(): void {
  const chart = chartInstance.value;
  if (!chart) return;
  chart.setOption(buildOption(), { notMerge: true });
}

/**
 * 绑定扇区点击。
 */
function bindChartEvents(chart: ECharts): void {
  chart.off("click");
  chart.on("click", (params) => {
    if (params.componentType !== "series" || params.seriesType !== "pie") {
      return;
    }
    const category = String(params.name ?? "");
    const value =
      typeof params.value === "number"
        ? params.value
        : Number.parseFloat(String(params.value ?? 0)) || 0;
    emit("segment-click", { category, value });
  });
}

/**
 * 初始化 ECharts。
 */
function initChart(): void {
  const el = chartRoot.value;
  if (!el) return;

  const chart = echarts.init(el);
  chartInstance.value = chart;
  bindChartEvents(chart);
  renderChart();

  resizeObserver = new ResizeObserver(() => {
    chart.resize();
  });
  resizeObserver.observe(el);
}

onMounted(() => {
  initChart();
});

onUnmounted(() => {
  resizeObserver?.disconnect();
  resizeObserver = null;
  chartInstance.value?.dispose();
  chartInstance.value = null;
});

watch(chartSeriesData, () => renderChart(), { deep: true });

watch(
  () =>
    [
      props.title,
      props.categoryField,
      props.valueField,
      props.showLegend,
      props.showLabel,
      props.showPercentage,
      props.innerRadius,
      props.height,
    ] as const,
  () => {
    renderChart();
  },
);

/**
 * 监听主题变更代次。
 * 回调不返回清理函数。
 * 作用：主题切换后刷新饼图 Tooltip、图例与扇区描边色。
 */
watch(themeRevision, () => {
  renderChart();
});

/** 画布高度样式 */
const canvasStyle = computed(() => ({
  height: `${props.height}px`,
}));
</script>

<template>
  <article class="pie-chart">
    <div
      ref="chartRoot"
      class="pie-chart__canvas"
      :style="canvasStyle"
      role="img"
      :aria-label="`${title} 饼图`"
    />
  </article>
</template>

<style scoped>
.pie-chart {
  width: 100%;
  min-width: 0;
  background: var(--color-surface);
  border-radius: var(--radius-lg);
  padding: var(--space-3) var(--space-3) var(--space-2);
  box-shadow: var(--shadow-sm);
  box-sizing: border-box;
  border: 1px solid var(--color-border-subtle);
}

.pie-chart__canvas {
  width: 100%;
  min-height: 200px;
}
</style>