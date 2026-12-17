<script setup lang="ts">
import { computed } from "vue";

const props = defineProps<{ start: string; end: string }>();

function formatEndpoint(value: string) {
  const instant = new Date(value);
  if (Number.isNaN(instant.getTime())) return { date: "", time: value || "—" };
  const iso = instant.toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 19) };
}

const start = computed(() => formatEndpoint(props.start));
const end = computed(() => formatEndpoint(props.end));
const sameDay = computed(() => Boolean(start.value.date) && start.value.date === end.value.date);
const omitSeconds = computed(() =>
  Boolean(start.value.date && end.value.date) && [start.value.time, end.value.time].every((time) => time.endsWith(":00")),
);

function endpointLabel(endpoint: ReturnType<typeof formatEndpoint>) {
  const time = omitSeconds.value ? endpoint.time.slice(0, 5) : endpoint.time;
  return sameDay.value || !endpoint.date ? time : `${endpoint.date} ${time}`;
}
</script>

<template>
  <span class="time-range">
    <span class="time-range__date">{{ sameDay ? start.date + " · UTC" : "UTC" }}</span>
    <span class="time-range__endpoints" :class="{ 'time-range__endpoints--spanning': !sameDay }">
      <time :datetime="props.start">{{ endpointLabel(start) }}</time>
      <span>至</span>
      <time :datetime="props.end">{{ endpointLabel(end) }}</time>
    </span>
  </span>
</template>

<style scoped>
.time-range {
  display: grid;
  gap: 3px;
  min-width: 0;
  font-size: 11px;
  line-height: 1.4;
  font-variant-numeric: tabular-nums;
}

.time-range__date {
  color: var(--color-text-muted);
}

.time-range__endpoints {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 5px;
  color: var(--color-text-primary);
}

.time-range__endpoints--spanning {
  display: grid;
}
</style>
