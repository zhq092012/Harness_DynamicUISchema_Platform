<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from "vue";
import type { Feature, FeatureCollection } from "geojson";
import CloudMapMapView from "@/cloudmap/CloudMapMapView.vue";
import SimulationTimeline from "@/components/SimulationTimeline.vue";
import { demoAnomalies, demoEvidence } from "@/cloudmap/cloudMapDemo";
import type { DemoBounds } from "@/cloudmap/cloudMapDemoPreparation";

const props = defineProps<{
  selectedIds: string[];
  regionId: string | null;
  anomalyIds?: string[];
  area?: { id: string; name: string; bounds: DemoBounds };
}>();
const collapsed = defineModel<boolean>("collapsed", { required: true });
const emit = defineEmits<{ anomaly: [id: string]; region: [id: string] }>();

export type DemoRegion = { id: string; name: string; ring: [number, number][] };
const staticRegions: DemoRegion[] = [
  { id: "AREA-A", name: "A 区 · 浮标样本区", ring: [[-33.42, 29.38], [-32.16, 29.38], [-32.16, 29.92], [-33.42, 29.92], [-33.42, 29.38]] },
  { id: "AREA-B", name: "B 区 · 测绘样本区", ring: [[-33.12, 29.97], [-32.08, 29.97], [-32.08, 30.43], [-33.12, 30.43], [-33.12, 29.97]] },
];
const anomalies = computed(() => props.anomalyIds ? demoEvidence(props.anomalyIds) : demoAnomalies);
const regionDefinitions = computed<DemoRegion[]>(() => {
  const visible = staticRegions.filter((region) => anomalies.value.some((item) => item.regionId === region.id));
  if (!props.area) return visible;
  const { id, name, bounds: { west, south, east, north } } = props.area;
  return [{ id, name, ring: [[west, south], [east, south], [east, north], [west, north], [west, south]] }, ...visible];
});
const map = ref<InstanceType<typeof CloudMapMapView> | null>(null);
defineExpose({
  fitArea() {
    const bounds = props.area?.bounds;
    if (bounds) void map.value?.fitBounds([[bounds.west, bounds.south], [bounds.east, bounds.north]]);
  },
});

const regions = computed<FeatureCollection>(() => ({ type: "FeatureCollection", features: regionDefinitions.value.map(({ id, name, ring }) => ({
  type: "Feature", properties: { id, name, areaType: "monitoring" }, geometry: { type: "Polygon", coordinates: [ring] },
})) }));
const tracks = computed<FeatureCollection>(() => ({ type: "FeatureCollection", features: anomalies.value.flatMap((item): Feature[] => {
  const segments = item.segments?.map((segment) => segment.map((point) => point.coordinate)) ?? (item.track ? [item.track] : []);
  return segments.map((coordinates, index) => ({
    type: "Feature", id: `${item.id}-${index}`, properties: { id: item.id, name: item.name, kind: "track" },
    geometry: { type: "LineString", coordinates },
  }));
}) }));
const timeSamples = computed(() => anomalies.value.flatMap((item) => item.segments?.flat() ?? []));
const start = computed(() => timeSamples.value.length ? Math.min(...timeSamples.value.map((item) => item.time)) : 0);
const end = computed(() => timeSamples.value.length ? Math.max(...timeSamples.value.map((item) => item.time)) : 0);
const time = ref(start.value);
const speed = ref(1);
const playing = ref(false);
let frame = 0;
let previous = 0;

function tick(now: number) {
  if (!playing.value) return;
  if (previous) time.value = Math.min(end.value, time.value + (now - previous) * 120 * speed.value);
  previous = now;
  if (time.value < end.value) frame = requestAnimationFrame(tick);
  else pause();
}
function play() {
  if (playing.value) return;
  if (time.value >= end.value) time.value = start.value;
  playing.value = true;
  previous = 0;
  frame = requestAnimationFrame(tick);
}
function pause() {
  cancelAnimationFrame(frame);
  playing.value = false;
}
function reset() {
  pause();
  time.value = start.value;
}
watch(collapsed, (value) => { if (value) pause(); });
watch(() => anomalies.value.map((item) => item.id).join(","), reset);
onUnmounted(pause);

const center = computed<[number, number]>(() => {
  const region = regionDefinitions.value.find((item) => item.id === props.regionId);
  if (region) return [(region.ring[0][0] + region.ring[2][0]) / 2, (region.ring[0][1] + region.ring[2][1]) / 2];
  const item = anomalies.value.find((entry) => entry.id === props.selectedIds[0]);
  const bounds = props.area?.bounds;
  return item?.coordinate ?? (bounds ? [(bounds.west + bounds.east) / 2, (bounds.south + bounds.north) / 2] : [-32.72, 29.9]);
});

const points = computed<FeatureCollection>(() => ({
  type: "FeatureCollection",
  features: anomalies.value.flatMap((item): Feature[] => {
    let coordinate = item.coordinate;
    if (item.segments) {
      const segment = item.segments.find((samples) => time.value >= samples[0].time && time.value <= samples[samples.length - 1].time);
      if (!segment) return [];
      const after = segment.findIndex((sample) => sample.time >= time.value);
      const next = segment[after];
      const before = segment[Math.max(0, after - 1)];
      const ratio = before.time === next.time ? 0 : (time.value - before.time) / (next.time - before.time);
      coordinate = [before.coordinate[0] + ratio * (next.coordinate[0] - before.coordinate[0]),
        before.coordinate[1] + ratio * (next.coordinate[1] - before.coordinate[1])];
    }
    return [{ type: "Feature", properties: { id: item.id, name: item.name, kind: "event", marker: "event" },
      geometry: { type: "Point", coordinates: coordinate } }];
  }),
}));
const observationTime = computed(() => new Date(time.value).toISOString().slice(11, 19) + " UTC");
const inGap = computed(() => timeSamples.value.length > 0
  && !anomalies.value.some((item) => item.segments?.some((segment) =>
    time.value >= segment[0].time && time.value <= segment[segment.length - 1].time)));
const displayName = (id: string) => anomalies.value.find((item) => item.id === id)?.name ?? id;
</script>

<template>
  <CloudMapMapView ref="map" v-model:collapsed="collapsed" :points="points" :tracks="tracks" :regions="regions"
    :selected-region-id="regionId" :selected-ids="selectedIds" :focus-center="center" :unmapped-count="0"
    :anomalies="[]" :focused-id="null" @select-anomaly="emit('anomaly', $event)" @select-region="emit('region', $event)">
    <template #popup="{ id }"><strong>{{ displayName(id) }}</strong></template>
    <template #timeline v-if="start < end">
      <SimulationTimeline title="轨迹回放" :start-time="start" :end-time="end" :current-time="time"
        :is-playing="playing" :playback-speed="speed" @play="play" @pause="pause" @reset="reset"
        @seek="time = $event.time" @speed-change="speed = $event.speed" />
    </template>
    <template #note>
      <template v-if="start < end">{{ observationTime }} · {{ inGap ? "观测缺口" : "演示样本" }} · </template>
      {{ regions.features.length }} 个区域，{{ anomalies.filter((item) => item.segments || item.track).length }} 条轨迹
    </template>
  </CloudMapMapView>
</template>

<style scoped>
:deep(.simulation-timeline) {
  padding: 0.5rem 0.65rem; gap: 0.35rem;
  background: var(--color-surface); border-color: var(--color-border);
}
:deep(.simulation-timeline__title), :deep(.simulation-timeline__clock), :deep(.simulation-timeline__speed) {
  color: var(--color-text-primary);
}
:deep(.simulation-timeline__btn), :deep(.simulation-timeline__speed select) {
  color: var(--color-text-primary); background: var(--color-surface-muted); border-color: var(--color-border);
}
</style>
