<script setup lang="ts">
/**
 * 云图地图。
 * 复用 Map2D 的业务点和轨迹图层。要素 id 是 anomalyId。
 * 没有可画坐标时不传空壳点。
 */
import { computed } from "vue";
import Map2D from "@/components/Map2D.vue";
import type { CloudMapAnomalyView } from "@/cloudmap/cloudMapTypes";
import type { FeatureCollection } from "geojson";

const props = defineProps<{
  /** 事件点。 */
  points: FeatureCollection;
  /** 轨迹线。 */
  tracks: FeatureCollection;
  /** 已选 anomalyId，用于高亮。 */
  selectedIds: readonly string[];
  /** 有真实坐标时的相机中心。没有时地图用默认视口。 */
  focusCenter: [number, number] | null;
  /** 无坐标的异常数量，用来说明列表里为什么有点不在地图上。 */
  unmappedCount: number;
  /** 当前异常，供侧栏摘要。 */
  anomalies: readonly CloudMapAnomalyView[];
  /** 当前焦点。 */
  focusedId: string | null;
}>();

const emit = defineEmits<{
  /** 点击地图上的异常。 */
  "select-anomaly": [anomalyId: string];
}>();

/**
 * 计算地图中心。
 * 返回焦点坐标；没有可画异常时用 [0, 20] 作为视口，不代表异常位置。
 * 作用：避免在没有坐标时把相机停在某一条编造的业务点上。
 */
const center = computed((): [number, number] => props.focusCenter ?? [0, 20]);

/**
 * 计算当前焦点异常。
 * 返回匹配的记录或 null。
 * 作用：地图旁展示详情。
 */
const focused = computed(() => props.anomalies.find((item) => item.anomalyId === props.focusedId) ?? null);

/**
 * @param payload - Map2D 点击。云图要素的 id 即 anomalyId。
 */
function onFeatureClick(payload: { id: string }): void {
  emit("select-anomaly", payload.id);
}
</script>

<template>
  <section class="cloudmap-map" aria-label="云图地图">
    <Map2D
      title="云图异常"
      fill
      :center="center"
      :zoom="props.focusCenter ? 5 : 2"
      :min-zoom="1"
      :max-zoom="12"
      :geojson="props.points"
      :tracks="props.tracks"
      :selected-feature-ids="[...props.selectedIds]"
      enable-business-feature-click
      show-business-points
      show-point-labels
      show-satellite-tracks
      @feature-click="onFeatureClick"
    />
    <p class="cloudmap-map__note">
      地图 {{ props.points.features.length }} 个事件点，{{ props.tracks.features.length }} 条轨迹。
      <span v-if="props.unmappedCount">{{ props.unmappedCount }} 条没有坐标，只在列表中。</span>
    </p>
    <aside v-if="focused" class="cloudmap-map__detail">
      <strong>{{ focused.title }}</strong>
      <span>{{ focused.anomalyId }}</span>
      <span>{{ focused.source.system }} / {{ focused.source.recordId }}</span>
      <span v-if="typeof focused.location === 'string'">位置：{{ focused.location }}</span>
    </aside>
  </section>
</template>

<style scoped>
.cloudmap-map {
  min-width: 0;
  min-height: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cloudmap-map :deep(.map-2d--fill) {
  flex: 1 1 auto;
  min-height: 0;
  height: auto;
}
.cloudmap-map__note,
.cloudmap-map__detail {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: 12px;
}
.cloudmap-map__detail {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px 10px;
  background: var(--color-surface-raised);
}
.cloudmap-map__detail strong {
  color: var(--color-text-primary);
}
</style>
