<script setup lang="ts">
/**
 * 地图点击处的异常详情。
 * 只展示这条记录已有的字段。
 */
import { computed } from "vue";
import { cloudMapAnomalyTypeLabel } from "@/cloudmap/cloudMapAdapter";
import type { CloudMapAnomalyView } from "@/cloudmap/cloudMapTypes";

const props = defineProps<{
  /** 点击到的异常。当前列表里找不到时为 null。 */
  anomaly: CloudMapAnomalyView | null;
  /** 地图要素上的 anomalyId。 */
  anomalyId: string;
}>();

/**
 * 计算最后一个带航向的采样点。
 * 返回航向角度；没有采样航向时为 null。
 * 作用：悬浮框显示飞机朝向，不补造航向。
 */
const heading = computed(() => {
  const item = props.anomaly;
  if (!item) {
    return null;
  }
  const point = [...item.trackPoints].reverse().find((sample) => typeof sample.heading === "number");
  return point ? point.heading : null;
});
</script>

<template>
  <article v-if="props.anomaly" class="cloudmap-popup">
    <p class="cloudmap-popup__type">{{ cloudMapAnomalyTypeLabel(props.anomaly.anomalyType) }}</p>
    <h3>{{ props.anomaly.title }}</h3>
    <p>{{ props.anomalyId }}</p>
    <p v-if="props.anomaly.summary">{{ props.anomaly.summary }}</p>
    <p v-if="props.anomaly.entity && (props.anomaly.entity.callsign || props.anomaly.entity.aircraftType)">
      {{ props.anomaly.entity.callsign }} {{ props.anomaly.entity.aircraftType }}
    </p>
    <p v-if="heading !== null">航向 {{ heading }}</p>
    <p v-if="props.anomaly.scores.threatScore !== null">
      威胁 {{ props.anomaly.scores.threatScore }} {{ props.anomaly.scores.threatLevel }}
    </p>
    <p v-if="typeof props.anomaly.location === 'string'">地名 {{ props.anomaly.location }}</p>
    <p>{{ props.anomaly.source.system }} / {{ props.anomaly.source.recordId }}</p>
    <p>{{ props.anomaly.source.mock ? "模拟数据" : "未标记为模拟" }}</p>
  </article>
  <p v-else>{{ props.anomalyId }}</p>
</template>

<style scoped>
.cloudmap-popup h3,
.cloudmap-popup p {
  margin: 0 0 4px;
}
.cloudmap-popup h3 {
  font-size: 14px;
  clear: both;
}
.cloudmap-popup p,
.cloudmap-popup__type {
  color: var(--color-text-secondary);
  font-size: 12px;
  line-height: 1.4;
}
.cloudmap-popup__type {
  color: var(--color-primary);
  font-weight: 650;
}
</style>
