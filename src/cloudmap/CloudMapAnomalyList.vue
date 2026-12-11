<script setup lang="ts">
/**
 * 云图异常列表。
 * 勾选使用 anomalyId。没有坐标的记录仍显示，并标明不能上图。
 */
import { cloudMapAnomalyTypeLabel } from "@/cloudmap/cloudMapAdapter";
import type { CloudMapAnomalyView, CloudMapQueryStatus } from "@/cloudmap/cloudMapTypes";

const props = defineProps<{
  /** 当前页异常。 */
  items: CloudMapAnomalyView[];
  /** 查询状态。 */
  status: CloudMapQueryStatus;
  /** 服务端 total。没有查询上下文时为 null。 */
  total: number | null;
  /** 已选 anomalyId。 */
  selectedIds: readonly string[];
  /** 当前定位的 anomalyId。 */
  focusedId: string | null;
}>();

const emit = defineEmits<{
  /** 切换一条异常的选择。 */
  toggle: [anomalyId: string];
}>();

/**
 * @param id - anomalyId
 */
function isSelected(id: string): boolean {
  return props.selectedIds.includes(id);
}
</script>

<template>
  <section class="cloudmap-list" aria-label="异常列表">
    <header class="cloudmap-list__head">
      <h2>异常对象</h2>
      <p>
        <span v-if="props.status === 'loading'">正在查询</span>
        <span v-else-if="props.status === 'idle'">尚未查询</span>
        <span v-else-if="props.status === 'empty'">没有异常</span>
        <span v-else-if="props.status === 'error'">查询失败</span>
        <span v-else>已返回 {{ props.items.length }} 条<span v-if="props.total !== null"> / 共 {{ props.total }}</span></span>
        · 已选 {{ props.selectedIds.length }}
      </p>
    </header>
    <p v-if="props.status === 'empty'" class="cloudmap-list__empty">当前条件下没有事件或轨迹异常。</p>
    <ul v-else class="cloudmap-list__items">
      <li v-for="item in props.items" :key="item.anomalyId">
        <button
          type="button"
          :class="{ 'is-on': isSelected(item.anomalyId), 'is-focus': props.focusedId === item.anomalyId }"
          @click="emit('toggle', item.anomalyId)"
        >
          <span class="cloudmap-list__type" :data-type="item.anomalyType">
            <i class="cloudmap-list__mark" aria-hidden="true" />
            {{ cloudMapAnomalyTypeLabel(item.anomalyType) }}
          </span>
          <strong>{{ item.title }}</strong>
          <small>{{ item.anomalyId }}</small>
          <span>{{ item.summary || item.observedAt || "无摘要" }}</span>
          <span class="cloudmap-list__meta">
            <span v-if="item.entity?.callsign">{{ item.entity.callsign }}</span>
            <span v-if="item.entity?.aircraftType">{{ item.entity.aircraftType }}</span>
            <span v-if="item.scores.threatScore !== null">威胁 {{ item.scores.threatScore }}</span>
            <span v-if="item.scores.threatLevel">{{ item.scores.threatLevel }}</span>
            <span v-if="typeof item.location === 'string'">地名 {{ item.location }}</span>
            <span v-if="item.anomalyType === 'TRAJECTORY' && item.trackPoints.length < 2">单点，不连线</span>
            <span v-else-if="item.geometry">轨迹线</span>
            <span v-if="!item.display.mapRenderable" class="cloudmap-list__offmap">无坐标，仅列表</span>
          </span>
        </button>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.cloudmap-list {
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--color-surface);
  color: var(--color-text-primary);
}
.cloudmap-list__head {
  padding: 10px 12px 0;
}
.cloudmap-list h2 {
  margin: 0;
  font-size: 14px;
}
.cloudmap-list__head p,
.cloudmap-list__empty {
  margin: 4px 0 0;
  color: var(--color-text-secondary);
  font-size: 12px;
}
.cloudmap-list__items {
  list-style: none;
  margin: 8px 0 0;
  padding: 0 8px 8px;
}
.cloudmap-list button {
  width: 100%;
  text-align: left;
  display: grid;
  gap: 2px;
  border: 1px solid transparent;
  background: var(--color-surface-muted);
  color: inherit;
  border-radius: 4px;
  padding: 8px;
  margin-bottom: 6px;
  cursor: pointer;
}
.cloudmap-list button.is-on {
  border-color: var(--color-primary);
  box-shadow: inset 3px 0 0 var(--color-primary);
}
.cloudmap-list button.is-focus {
  background: var(--color-surface-active);
}
.cloudmap-list__type {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  width: fit-content;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--color-warning-surface);
  color: #854d0e;
  font-size: 12px;
  line-height: 18px;
  font-weight: 650;
}
.cloudmap-list__type[data-type="TRAJECTORY"] {
  background: var(--color-danger-surface);
  color: #991b1b;
}
.cloudmap-list__mark {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: #facc15;
  box-shadow: inset 0 0 0 1px #713f12;
}
.cloudmap-list__type[data-type="TRAJECTORY"] .cloudmap-list__mark {
  background: #b91c1c;
  box-shadow: inset 0 0 0 1px #fff;
}
.cloudmap-list small,
.cloudmap-list span {
  color: var(--color-text-secondary);
  font-size: 12px;
}
.cloudmap-list__type {
  color: #854d0e;
}
.cloudmap-list__type[data-type="TRAJECTORY"] {
  color: #991b1b;
}
.cloudmap-list__meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 10px;
}
.cloudmap-list__offmap {
  color: var(--color-danger);
}
</style>
