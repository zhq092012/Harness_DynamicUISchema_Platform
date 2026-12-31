<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import * as echarts from "echarts";
import { useTheme } from "@/composables/useTheme";
import { normalizeRoll } from "./attitudeMath";
import type { AircraftFlightSample } from "./types";

const props = defineProps<{ samples: AircraftFlightSample[]; time: number; seekable: boolean }>();
const emit = defineEmits<{ seek: [time: number] }>();
const { themeRevision } = useTheme();
const host = ref<HTMLDivElement>();
const group = ref<"attitude" | "performance" | "position">("attitude");
type Field = { name: string; value: (sample: AircraftFlightSample) => number; axis?: number; continuous?: boolean };
const groups: Record<typeof group.value, { units: string[]; fields: Field[] }> = {
  attitude: { units: ["姿态 °", "航向 °"], fields: [
    { name: "俯仰", value: sample => sample.attitude.pitch },
    { name: "滚转", value: sample => sample.attitude.roll, continuous: true },
    { name: "航向（连续角）", value: sample => sample.attitude.heading, axis: 1, continuous: true },
  ] },
  performance: { units: ["m", "m/s"], fields: [
    { name: "高度", value: sample => sample.position.altitude },
    { name: "速度", value: sample => sample.speed, axis: 1 },
  ] },
  position: { units: ["°"], fields: [
    { name: "纬度", value: sample => sample.position.latitude },
    { name: "经度（连续角）", value: sample => sample.position.longitude, continuous: true },
  ] },
};

const lines = computed(() => groups[group.value].fields.map(field => {
  let lastRaw: number | undefined;
  let angle = 0;
  const data = props.samples.map(sample => {
    const raw = field.value(sample);
    angle = field.continuous && lastRaw !== undefined ? angle + normalizeRoll(raw - lastRaw) : raw;
    lastRaw = raw;
    return [sample.timestamp, angle];
  });
  return { ...field, data };
}));
let chart: echarts.ECharts | undefined;
let observer: ResizeObserver | undefined;
let markerTimer: ReturnType<typeof setTimeout> | undefined;
const colors = ["#258ed7", "#d48a26", "#1aab87"];

function nearestIndex() {
  const samples = props.samples;
  if (!samples.length) return -1;
  let left = 0;
  let right = samples.length - 1;
  while (left < right) {
    const middle = Math.floor((left + right) / 2);
    if (samples[middle].timestamp < props.time) left = middle + 1;
    else right = middle;
  }
  if (left > 0 && props.time - samples[left - 1].timestamp < samples[left].timestamp - props.time) return left - 1;
  return left;
}

function indicator(data: number[][], index: number) {
  const point = data[index];
  return {
    markPoint: { silent: true, symbol: "circle", symbolSize: 8, label: { show: false },
      data: point ? [{ coord: point }] : [] },
  };
}

function playhead() {
  return {
    id: "playhead", type: "line" as const, data: [], silent: true,
    markLine: { silent: true, symbol: "none", label: { show: false }, lineStyle: { color: "#8e9fb3" },
      data: props.samples.length ? [{ xAxis: props.time }] : [] },
  };
}

function updateIndicator() {
  markerTimer = undefined;
  const index = nearestIndex();
  chart?.setOption({
    series: [...lines.value.map(({ data, name }) => ({ id: name, ...indicator(data, index) })), playhead()],
  }, { silent: true });
}

function scheduleIndicator() {
  if (markerTimer === undefined) markerTimer = setTimeout(updateIndicator, 100);
}

function updateChart(reset: boolean) {
  if (!chart || !host.value) return;
  if (markerTimer !== undefined) clearTimeout(markerTimer);
  markerTimer = undefined;
  const index = nearestIndex();
  const styles = getComputedStyle(host.value);
  const text = styles.getPropertyValue("--color-text-primary").trim() || "#98acc0";
  const border = styles.getPropertyValue("--color-border").trim() || "#526477";
  const axis = { axisLabel: { color: text }, nameTextStyle: { color: text }, splitLine: { lineStyle: { color: border } } };
  chart.setOption({
    color: colors,
    animation: false,
    textStyle: { color: text },
    grid: { top: 40, left: 58, right: groups[group.value].units.length === 2 ? 56 : 24, bottom: 54 },
    legend: { top: 5, textStyle: { color: text }, data: lines.value.map(line => line.name) },
    tooltip: { trigger: "axis", axisPointer: { label: { formatter: ({ value }: { value: string | number }) => `${(Number(value) / 1000).toFixed(2)} s` } } },
    dataZoom: reset ? [{ type: "inside" }, { type: "slider", height: 16, bottom: 6, textStyle: { color: text } }] : undefined,
    xAxis: { ...axis, type: "value", min: 0, axisLabel: { color: text, formatter: (time: number) => `${+(time / 1000).toFixed(2)} s` } },
    yAxis: groups[group.value].units.map(unit => ({ ...axis, type: "value", name: unit, scale: true })),
    series: [...lines.value.map(({ name, data, axis }) => ({
      id: name, name, data, type: "line" as const, yAxisIndex: axis ?? 0, showSymbol: data.length < 2, symbolSize: 5,
      ...indicator(data, index),
    })), playhead()],
  }, { replaceMerge: ["series", "yAxis"], notMerge: reset });
}

function jump(event: { offsetX: number; offsetY: number }) {
  if (!props.seekable || !chart?.containPixel({ gridIndex: 0 }, [event.offsetX, event.offsetY])) return;
  const time = chart.convertFromPixel({ xAxisIndex: 0 }, event.offsetX);
  if (typeof time === "number" && Number.isFinite(time)) emit("seek", time);
}

watch([group, themeRevision], () => updateChart(true));
watch(() => props.samples, () => updateChart(false));
watch(() => props.time, scheduleIndicator);
onMounted(() => {
  chart = echarts.init(host.value!, undefined, { devicePixelRatio: Math.min(window.devicePixelRatio || 1, 1.75) });
  chart.getZr().on("click", jump);
  updateChart(true);
  observer = new ResizeObserver(() => chart?.resize());
  observer.observe(host.value!);
});
onBeforeUnmount(() => {
  if (markerTimer !== undefined) clearTimeout(markerTimer);
  observer?.disconnect();
  chart?.getZr().off("click", jump);
  chart?.dispose();
  chart = undefined;
});
</script>

<template>
  <div class="aircraft-view-tools">
    <label>分析指标
      <select v-model="group">
        <option value="attitude">姿态角</option>
        <option value="performance">高度与速度</option>
        <option value="position">经纬度</option>
      </select>
    </label>
  </div>
  <div ref="host" class="aircraft-canvas" aria-label="飞行参数时序图"></div>
  <p class="aircraft-view-readout">
    {{ seekable ? "点击绘图区跳转 · 滚轮缩放" : "显示当前会话的采样记录" }} · {{ samples.length }} 个采样
  </p>
</template>
