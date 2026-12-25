<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from "vue";
import { bbox } from "@turf/turf";
import type { FeatureCollection, Point } from "geojson";
import Map2D from "@/components/Map2D.vue";
import SimulationTimeline from "@/components/SimulationTimeline.vue";
import { parseMapReplay, replayPoint, replayTracks } from "../../shared/mapReplay";

const props = withDefaults(defineProps<{ input: unknown; mapHeight?: number }>(), { mapHeight: 280 });
const replay = computed(() => parseMapReplay(props.input));
const segments = computed(() => replay.value.segments ?? []);
const tracks = computed(() => replayTracks(segments.value));
const regions = computed<FeatureCollection | undefined>(() => {
  const source = replay.value.data?.regions;
  return source && { ...source, features: source.features.map(feature => ({ ...feature, properties: feature.properties ?? null })) };
});
const start = computed(() => segments.value.length ? Math.min(...segments.value.map(segment => segment.times[0])) : 0);
const end = computed(() => segments.value.length ? Math.max(...segments.value.map(segment => segment.times.at(-1)!)) : 0);
const current = ref(0);
const speed = ref(1);
const playing = ref(false);
const map = ref<InstanceType<typeof Map2D> | null>(null);
let frame = 0;
let lastFrame = 0;
const bounds = computed<[[number, number], [number, number]] | undefined>(() => {
  if (!segments.value.length) return;
  const [west, south, east, north] = bbox({ type: "FeatureCollection",
    features: [...tracks.value.features, ...(regions.value?.features ?? [])] });
  return [[west, south], [east, north]];
});
const center = computed<[number, number]>(() => {
  const extent = bounds.value;
  if (!extent) return [0, 0];
  return [(extent[0][0] + extent[1][0]) / 2, (extent[0][1] + extent[1][1]) / 2];
});
const markers = computed<FeatureCollection<Point>>(() => ({
  type: "FeatureCollection",
  features: segments.value.flatMap((segment, index) => {
    const coordinate = replayPoint(segment, current.value);
    return coordinate ? [{
      type: "Feature", id: index, properties: { id: `replay-${index}`, name: segment.name },
      geometry: { type: "Point", coordinates: coordinate },
    }] : [];
  }),
}));

function pause() {
  playing.value = false;
  cancelAnimationFrame(frame);
}

function tick(now: number) {
  if (!playing.value) return;
  const elapsed = now - lastFrame;
  if (elapsed >= 50) {
    current.value = Math.min(end.value, current.value + elapsed * speed.value);
    lastFrame = now;
  }
  if (current.value >= end.value) pause();
  else frame = requestAnimationFrame(tick);
}

function play() {
  if (playing.value) return;
  if (current.value >= end.value) current.value = start.value;
  lastFrame = performance.now();
  playing.value = true;
  frame = requestAnimationFrame(tick);
}

function reset() {
  pause();
  current.value = start.value;
}

watch(replay, reset, { immediate: true });
watch([bounds, map], async ([extent, instance]) => {
  await nextTick();
  if (extent && instance && instance === map.value) instance.fitBounds(extent);
}, { flush: "post" });
onUnmounted(pause);
</script>

<template>
  <p v-if="replay.error" role="alert">{{ replay.error }}</p>
  <section v-else class="map-replay" aria-label="多段轨迹回放">
    <Map2D ref="map" title="轨迹与区域" :height="mapHeight" :center="center" :zoom="10" :min-zoom="0" :max-zoom="16"
      :tracks="tracks" :geojson="markers" :regions="regions" :show-regions="!!regions"
      :show-world-boundary="false" :show-world-fill="false" />
    <ul class="map-replay__legend" aria-label="轨迹分段颜色">
      <li v-for="(segment, index) in segments" :key="index">
        <span :style="{ background: segment.color }" />{{ segment.name }}
      </li>
    </ul>
    <p v-if="!replay.hasTimes">GeoJSON 未提供时间，按顶点顺序回放。</p>
    <SimulationTimeline title="轨迹时间轴" :start-time="start" :end-time="end" :current-time="current"
      :is-playing="playing" :playback-speed="speed" @play="play" @pause="pause"
      @reset="reset" @seek="current = $event.time" @speed-change="speed = $event.speed" />
  </section>
</template>

<style scoped>
.map-replay { display: grid; gap: 8px; }
.map-replay__legend { display: flex; flex-wrap: wrap; gap: 6px 12px; list-style: none; margin: 0; padding: 0; }
.map-replay__legend li { display: flex; align-items: center; gap: 5px; }
.map-replay__legend span { width: 16px; height: 3px; border-radius: 2px; }
</style>
