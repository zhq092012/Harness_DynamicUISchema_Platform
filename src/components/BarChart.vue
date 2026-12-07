<script setup lang="ts">
import * as echarts from "echarts";
import type { ECharts } from "echarts";
import {
  computed,
  onMounted,
  onUnmounted,
  ref,
  shallowRef,
  watch,
} from "vue";
import {
  buildBarChartOption,
  normalizeBarOrientation,
  readBarClick,
  type BarChartOrientation,
} from "@/components/barChartOption";
import { useTheme } from "@/composables/useTheme";
import {
  chartTokensForResolvedTheme,
  readChartTokensFromDocument,
} from "@/theme/chartTokens";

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
  /** 柱状图方向，默认纵向 */
  orientation?: BarChartOrientation;
}

const props = withDefaults(defineProps<BarChartProps>(), {
  orientation: "vertical",
});

const emit = defineEmits<{
  /**
   * 用户点击柱子时触发，由父组件处理联动逻辑。
   */
  "category-click": [payload: BarChartCategoryClickPayload];
}>();

/** 主题变更代次，仅用于触发图表 option 重绘 */
const { themeRevision } = useTheme();

/** 图表 DOM 容器 */
const chartRoot = ref<HTMLDivElement | null>(null);

/** ECharts 实例（非响应式，避免深层代理） */
const chartInstance = shallowRef<ECharts | null>(null);

/** 容器尺寸监听 */
let resizeObserver: ResizeObserver | null = null;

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
function buildOption() {
  const tokens =
    typeof document !== "undefined"
      ? readChartTokensFromDocument(document)
      : chartTokensForResolvedTheme("light");
  return buildBarChartOption({
    title: props.title,
    points: chartSeriesData.value,
    selectedCategory: props.selectedCategory,
    orientation: normalizeBarOrientation(props.orientation),
    tokens,
  });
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
    const payload = readBarClick(params);
    if (!payload) return;
    emit("category-click", payload);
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
  () =>
    [props.categoryField, props.valueField, props.selectedCategory, props.title, props.orientation] as const,
  () => {
    renderChart();
  },
);

/**
 * 监听主题变更代次。
 * 回调不返回清理函数。
 * 作用：主题切换后刷新 ECharts 轴、网格与 Tooltip 配色，不销毁实例。
 */
watch(themeRevision, () => {
  renderChart();
});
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
  background: var(--color-surface);
  border-radius: var(--radius-lg);
  padding: var(--space-3) var(--space-3) var(--space-2);
  box-shadow: var(--shadow-sm);
  box-sizing: border-box;
  border: 1px solid var(--color-border-subtle);
}

.bar-chart__canvas {
  width: 100%;
  height: 280px;
  min-height: 200px;
}
</style>