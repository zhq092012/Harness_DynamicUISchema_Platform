<script setup lang="ts">
/**
 * 云图地图。
 * 复用 Map2D 的业务点和轨迹图层。要素 id 是 anomalyId。
 * 没有可画坐标时不传空壳点。
 */
import { computed, nextTick, ref, useId } from "vue";
import Map2D from "@/components/Map2D.vue";
import CloudMapClickPopup from "@/cloudmap/CloudMapClickPopup.vue";
import type { CloudMapAnomalyView } from "@/cloudmap/cloudMapTypes";
import type { FeatureCollection } from "geojson";

const props = defineProps<{
  /** 事件点。 */
  points: FeatureCollection;
  /** 轨迹线。 */
  tracks: FeatureCollection;
  regions?: FeatureCollection;
  selectedRegionId?: string | null;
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
  "select-region": [regionId: string];
}>();

const collapsed = defineModel<boolean>("collapsed", { required: true });
const contentId = useId();
const expandButton = ref<HTMLButtonElement | null>(null);
const collapseButton = ref<HTMLButtonElement | null>(null);
const map = ref<InstanceType<typeof Map2D> | null>(null);
defineExpose({
  async fitBounds(bounds: [[number, number], [number, number]]) {
    if (collapsed.value) collapsed.value = false;
    await nextTick();
    map.value?.fitBounds(bounds);
  },
});

async function setCollapsed(value: boolean): Promise<void> {
  collapsed.value = value;
  await nextTick();
  (value ? expandButton.value : collapseButton.value)?.focus();
}

/**
 * 计算地图中心。
 * 返回焦点坐标；没有可画异常时用 [0, 20] 作为视口，不代表异常位置。
 * 作用：避免在没有坐标时把相机停在某一条编造的业务点上。
 */
const center = computed((): [number, number] => props.focusCenter ?? [0, 20]);

/**
 * @param anomalyId - 地图点击的要素
 */
function popupAnomaly(anomalyId: string): CloudMapAnomalyView | null {
  return props.anomalies.find((item) => item.anomalyId === anomalyId) ?? null;
}

/**
 * @param payload - Map2D 点击。云图要素的 id 即 anomalyId。
 */
function onFeatureClick(payload: { id: string }): void {
  emit("select-anomaly", payload.id);
}
</script>

<template>
  <section class="cloudmap-map" aria-label="云图地图">
    <button
      v-if="collapsed"
      ref="expandButton"
      type="button"
      class="cloudmap-map__toggle cloudmap-map__toggle--rail"
      aria-label="展开云图地图"
      :aria-controls="contentId"
      :aria-expanded="false"
      @click="setCollapsed(false)"
    >
      <span aria-hidden="true">‹</span>
      <span class="cloudmap-map__rail-label">云图地图</span>
    </button>
    <div v-show="!collapsed" :id="contentId" class="cloudmap-map__content">
      <Map2D
        ref="map"
        title="云图地图"
        fill
        :center="center"
        :zoom="props.focusCenter ? 6 : 2"
        :min-zoom="1"
        :max-zoom="12"
        :geojson="props.points"
        :tracks="props.tracks"
        :regions="props.regions"
        :show-regions="Boolean(props.regions?.features.length)"
        :selected-region-id="props.selectedRegionId"
        :selected-feature-ids="[...props.selectedIds]"
        enable-business-feature-click
        show-business-points
        show-point-labels
        show-satellite-tracks
        @feature-click="onFeatureClick"
        @region-click="emit('select-region', $event.regionId)"
      >
        <template #header-actions>
          <button
            ref="collapseButton"
            type="button"
            class="cloudmap-map__toggle"
            aria-label="收起云图地图"
            :aria-controls="contentId"
            :aria-expanded="true"
            @click="setCollapsed(true)"
          >
            收起地图
          </button>
        </template>
        <template #popup="{ id }">
          <slot name="popup" :id="id">
            <CloudMapClickPopup :anomaly="popupAnomaly(id)" :anomaly-id="id" />
          </slot>
        </template>
      </Map2D>
      <div v-if="$slots.timeline" class="cloudmap-map__timeline">
        <slot name="timeline" />
      </div>
      <p class="cloudmap-map__note">
        <slot name="note">
          地图 {{ props.points.features.length }} 个点位，{{ props.tracks.features.length }} 条轨迹。
          <span v-if="props.unmappedCount">另有 {{ props.unmappedCount }} 条未写出坐标，仅显示在结果图中。</span>
        </slot>
      </p>
    </div>
  </section>
</template>

<style scoped>
.cloudmap-map {
  height: 100%;
}
.cloudmap-map__content {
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
.cloudmap-map__timeline {
  flex: 0 0 auto;
}
.cloudmap-map__note {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: 12px;
}
.cloudmap-map__toggle {
  height: 24px;
  padding: 0 8px;
  border: 1px solid var(--color-border-strong);
  border-radius: 6px;
  background: var(--color-surface);
  color: var(--color-text-primary);
  font-size: 12px;
  white-space: nowrap;
  cursor: pointer;
}
.cloudmap-map__toggle:hover {
  border-color: var(--color-primary);
  color: var(--color-primary);
}
.cloudmap-map__toggle--rail {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  width: calc(100% - 12px);
  height: auto;
  margin: 8px 6px;
  padding: 6px 0 8px;
}
.cloudmap-map__toggle--rail > [aria-hidden] {
  font-size: 16px;
  line-height: 1;
}
.cloudmap-map__rail-label {
  writing-mode: vertical-rl;
  letter-spacing: 0.1em;
}
</style>
