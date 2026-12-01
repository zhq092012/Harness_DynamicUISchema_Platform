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

/**
 * 柱状图数据行：字段名由 categoryField / valueField 指定。
 */
export type BarChartRow = Record<string, unknown>;

/**
 * category-click 事件载荷。
 */
export interface BarChartCategoryClickPayload {
  /** 被点击的分类名 */
  category: string;
  /** 该分类对应的数值 */
  value: number;
}

/**
 * BarChart 组件 Props。
 */
export interface BarChartProps {
  /** 图表标题 */
  title: string;
  /** 柱状图数据源（仅通过 Props 注入，不访问全局 DataSource） */
  data: BarChartRow[];
  /** 分类字段名 */
  categoryField: string;
  /** 数值字段名 */
  valueField: string;
  /** 需要高亮显示的分类，可选 */
  selectedCategory?: string;
}

const props = defineProps<BarChartProps>();

const emit = defineEmits<{
  /**
   * 用户点击柱子时触发，由父组件处理联动逻辑。
   */
  "category-click": [payload: BarChartCategoryClickPayload];
}>();

/** 图表 DOM 容器 */
const chartRoot = ref<HTMLDivElement | null>(null);

/** ECharts 实例（非响应式，避免深层代理） */
const chartInstance = shallowRef<ECharts | null>(null);

/** 容器尺寸监听 */
let resizeObserver: ResizeObserver | null = null;

/** 默认柱色与选中柱色 */
const BAR_COLOR = "#3b82f6";
const BAR_COLOR_SELECTED = "#f59e0b";
const BAR_COLOR_DIM = "#94a3b8";

/**
 * 从 data 行中提取分类与数值序列。
 */
const chartSeriesData = computed(() => {
  return props.data.map((row) => {
    const category = String(row[props.categoryField] ?? "");
    const raw = row[props.valueField];
    const value =
      typeof raw === "number" ? raw : Number.parseFloat(String(raw ?? 0)) || 0;
    return { category, value };
  });
});

/**
 * 构建 ECharts option。
 */
function buildOption(): EChartsOption {
  const categories = chartSeriesData.value.map((d) => d.category);
  const values = chartSeriesData.value.map((d) => d.value);
  const selected = props.selectedCategory;

  return {
    title: {
      text: props.title,
      left: "left",
      textStyle: { fontSize: 14, fontWeight: 600, color: "#0f172a" },
    },
    grid: { left: 48, right: 16, top: 48, bottom: 32 },
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    xAxis: {
      type: "category",
      data: categories,
      axisLabel: { color: "#64748b", fontSize: 11 },
      axisLine: { lineStyle: { color: "#e2e8f0" } },
    },
    yAxis: {
      type: "value",
      axisLabel: { color: "#64748b", fontSize: 11 },
      splitLine: { lineStyle: { color: "#f1f5f9" } },
    },
    series: [
      {
        type: "bar",
        data: values.map((value, index) => {
          const category = categories[index];
          const isSelected = selected !== undefined && category === selected;
          const hasSelection = selected !== undefined && selected !== "";

          let color = BAR_COLOR;
          if (isSelected) {
            color = BAR_COLOR_SELECTED;
          } else if (hasSelection) {
            color = BAR_COLOR_DIM;
          }

          return {
            value,
            itemStyle: {
              color,
              borderRadius: [4, 4, 0, 0],
            },
          };
        }),
        barMaxWidth: 48,
        emphasis: {
          itemStyle: { opacity: 0.92 },
        },
      },
    ],
  };
}

/**
 * 将最新 option 应用到图表。
 */
function renderChart(): void {
  const chart = chartInstance.value;
  if (!chart) return;
  chart.setOption(buildOption(), { notMerge: true });
}

/**
 * 绑定柱子点击：仅 emit，不在组件内处理业务。
 */
function bindChartEvents(chart: ECharts): void {
  chart.off("click");
  chart.on("click", (params) => {
    if (params.componentType !== "series" || params.seriesType !== "bar") {
      return;
    }
    const category = String(params.name ?? "");
    const value =
      typeof params.value === "number"
        ? params.value
        : Number.parseFloat(String(params.value ?? 0)) || 0;
    emit("category-click", { category, value });
  });
}

/**
 * 初始化 ECharts 与 ResizeObserver。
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

watch(
  chartSeriesData,
  () => {
    renderChart();
  },
  { deep: true },
);

watch(
  () => [props.categoryField, props.valueField, props.selectedCategory, props.title] as const,
  () => {
    renderChart();
  },
);
</script>

<template>
  <article class="bar-chart">
    <div ref="chartRoot" class="bar-chart__canvas" role="img" :aria-label="`${title} 柱状图`" />
  </article>
</template>

<style scoped>
.bar-chart {
  width: 100%;
  min-width: 0;
  background: #fff;
  border-radius: 8px;
  padding: 12px 12px 8px;
  box-shadow:
    0 1px 2px rgba(15, 23, 42, 0.06),
    0 4px 12px rgba(15, 23, 42, 0.04);
  box-sizing: border-box;
}

.bar-chart__canvas {
  width: 100%;
  height: 280px;
  min-height: 200px;
}
</style>