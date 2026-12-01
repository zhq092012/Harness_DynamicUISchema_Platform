<script setup lang="ts">
import { computed } from "vue";
import { onMounted, onUnmounted } from "vue";
/**
 * 业务指标展示卡片：企业级后台风格，按 status 着色。
 */

/** 可选状态，影响数值与左侧强调色 */
export type MetricCardStatus = "normal" | "success" | "warning" | "danger";

/**
 * MetricCard 组件入参。
 */
export interface MetricCardProps {
  /** 指标标题 */
  title: string;
  /** 指标数值，可为数字或格式化字符串 */
  value: number | string;
  /** 数值单位，可选 */
  unit?: string;
  /** 状态样式，可选 */
  status?: MetricCardStatus;
}

const props = withDefaults(defineProps<MetricCardProps>(), {
  status: "normal",
});

/** 各 status 对应的强调色（数值与左边条） */
const statusColorMap: Record<MetricCardStatus, string> = {
  normal: "#2563eb",
  success: "#16a34a",
  warning: "#d97706",
  danger: "#dc2626",
};

const accentColor = computed(() => statusColorMap[props.status ?? "normal"]);

/** 拼接展示用数值文本 */
const displayValue = computed(() => {
  const raw = props.value;
  const text = typeof raw === "number" ? raw.toLocaleString("zh-CN") : String(raw);
  return props.unit ? `${text}${props.unit}` : text;
});

onMounted(() => {
  console.log("MetricCard mounted:", props.title);
});

onUnmounted(() => {
  console.log("MetricCard unmounted:", props.title);
});
</script>

<template>
  <article class="metric-card" :style="{ '--accent': accentColor }">
    <header class="metric-card__title">{{ title }}</header>
    <p class="metric-card__value" :aria-label="`${title}: ${displayValue}`">
      {{ displayValue }}
    </p>
  </article>
</template>

<style scoped>
.metric-card {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  padding: 16px 20px 18px 20px;
  background: #ffffff;
  border-radius: 8px;
  border-left: 4px solid var(--accent);
  box-shadow:
    0 1px 2px rgba(15, 23, 42, 0.06),
    0 4px 12px rgba(15, 23, 42, 0.04);
  transition: box-shadow 0.2s ease;
}

.metric-card:hover {
  box-shadow:
    0 2px 4px rgba(15, 23, 42, 0.08),
    0 8px 20px rgba(15, 23, 42, 0.06);
}

.metric-card__title {
  margin: 0 0 10px;
  font-size: 13px;
  font-weight: 500;
  color: #64748b;
  letter-spacing: 0.02em;
}

.metric-card__value {
  margin: 0;
  font-size: 28px;
  font-weight: 600;
  line-height: 1.2;
  color: var(--accent);
  font-variant-numeric: tabular-nums;
}
</style>