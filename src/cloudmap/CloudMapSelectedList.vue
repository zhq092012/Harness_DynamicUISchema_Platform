<script setup lang="ts">
/**
 * 已选异常条。
 * 地图页和分析页共用，按 anomalyId 展示当前选择。
 */
import { cloudMapAnomalyTypeLabel } from "@/cloudmap/cloudMapAdapter";
import type { CloudMapAnomalyView } from "@/cloudmap/cloudMapTypes";

const props = defineProps<{
  /** 当前勾选的 anomalyId，顺序与选择一致。 */
  selectedIds: readonly string[];
  /** 当前查询结果，用来取标题。不在结果里的 ID 仍显示 ID。 */
  anomalies: readonly CloudMapAnomalyView[];
  /** 已冻结后不能从这条列表里取消。 */
  frozen: boolean;
}>();

const emit = defineEmits<{
  /** 取消一条尚未冻结的选择。 */
  remove: [anomalyId: string];
}>();

/**
 * @param anomalyId - 已选 ID
 */
function findAnomaly(anomalyId: string): CloudMapAnomalyView | undefined {
  return props.anomalies.find((item) => item.anomalyId === anomalyId);
}

/**
 * @param anomalyId - 已选 ID
 */
function typeLabel(anomalyId: string): string {
  const item = findAnomaly(anomalyId);
  return item ? cloudMapAnomalyTypeLabel(item.anomalyType) : "异常";
}
</script>

<template>
  <section v-if="props.selectedIds.length > 0" class="picked" aria-label="已选择异常">
    <header>
      <strong>已选择 {{ props.selectedIds.length }} 条</strong>
      <span>{{ props.frozen ? "已写入分析快照" : "确认前可以取消" }}</span>
    </header>
    <ul>
      <li v-for="anomalyId in props.selectedIds" :key="anomalyId">
        <span class="picked__type" :data-type="findAnomaly(anomalyId)?.anomalyType">
          {{ typeLabel(anomalyId) }}
        </span>
        <span class="picked__name">{{ findAnomaly(anomalyId)?.title || anomalyId }}</span>
        <code>{{ anomalyId }}</code>
        <button v-if="!props.frozen" type="button" @click="emit('remove', anomalyId)">取消</button>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.picked {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
}
.picked header {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  color: var(--color-text-secondary);
  font-size: 12px;
}
.picked strong {
  color: var(--color-text-primary);
  font-size: 13px;
}
.picked ul {
  display: flex;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
  overflow-x: auto;
}
.picked li {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  padding: 4px 8px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  background: var(--color-surface-muted);
  font-size: 12px;
}
.picked__type {
  color: #854d0e;
  font-weight: 650;
}
.picked__type[data-type="TRAJECTORY"] {
  color: #991b1b;
}
.picked__name {
  color: var(--color-text-primary);
}
.picked code {
  color: var(--color-text-muted);
  font-size: 11px;
}
.picked button {
  border: 0;
  background: transparent;
  color: var(--color-primary);
  cursor: pointer;
  padding: 0;
}
</style>
