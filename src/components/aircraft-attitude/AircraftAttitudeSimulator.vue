<script setup lang="ts">
import { computed, defineAsyncComponent, h, onBeforeUnmount, onMounted, ref, useId, watch } from "vue";
import { ElButton } from "element-plus";
import "element-plus/es/components/button/style/css";
import "element-plus/es/components/input-number/style/css";
import "element-plus/es/components/select/style/css";
import "element-plus/es/components/slider/style/css";
import "element-plus/es/components/switch/style/css";
import AircraftModelView from "./AircraftModelView.vue";
import FlightInstrumentPanel from "./FlightInstrumentPanel.vue";
import AttitudeTimelineChart from "./AttitudeTimelineChart.vue";
import FlightPlaybackControls from "./FlightPlaybackControls.vue";
import FlightParameterEditor from "./FlightParameterEditor.vue";
import { connectFlightDataSource, type FlightParameter } from "./flightDataSource";
import { flightPresets, type FlightPreset } from "./mockFlightData";
import type { AircraftFlightDataset, AircraftFlightSample, AircraftSimulatorProps, FlightDataMode } from "./types";
import { useAircraftState } from "./useAircraftState";

const GlobeView = defineAsyncComponent({
  loader: () => import("./AircraftGlobeView.vue"),
  errorComponent: { render: () => h("p", { role: "status" }, "无法加载地球视图。其他视图仍可使用。") },
  onError(error, _retry, fail) { report(error); fail(); },
});
const props = withDefaults(defineProps<AircraftSimulatorProps>(), {
  title: "飞机姿态综合模拟", autoplay: false, loop: false, playbackRate: 1, showControls: true, showAxes: true,
});
const emit = defineEmits<{
  ready: []; error: [message: string]; "sample-change": [sample: AircraftFlightSample];
  "time-change": [time: number]; "playback-change": [state: { playing: boolean; rate: number; loop: boolean }];
  "mode-change": [mode: FlightDataMode]; "parameter-change": [name: FlightParameter, value: number];
}>();
const state = useAircraftState();
const { mode, current, duration, chartSamples, manualRecords, playback, liveSample } = state;
const { currentTime, isPlaying, playbackRate, loop } = playback;
const root = ref<HTMLElement>();
const fullscreen = ref(false);
const fullscreenError = ref("");
const dataError = ref("");
const preset = ref<FlightPreset>("default");
const editorId = useId();
const canChooseExternal = computed(() => Boolean(props.dataset || props.currentSample || props.dataSource || mode.value === "external"));
const canSeek = computed(() => mode.value !== "manual" && !(mode.value === "external" && liveSample.value) && duration.value > 0);
const displayedTime = computed(() => mode.value === "manual" || (mode.value === "external" && liveSample.value)
  ? current.value.sample.timestamp : currentTime.value);
const canEdit = computed(() => mode.value === "manual" && !props.readonly);

function report(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  dataError.value = message;
  emit("error", message);
}

function setDataset(dataset: AircraftFlightDataset) {
  try { state.setDataset(dataset); dataError.value = ""; } catch (error) { report(error); }
}

function setSample(sample: AircraftFlightSample) {
  try { state.setSample(sample); dataError.value = ""; } catch (error) { report(error); }
}

function changeMode(next: FlightDataMode) {
  if (props.dataMode === undefined && !props.readonly) state.setMode(next);
}

watch(() => props.dataMode, next => { if (next) state.setMode(next); }, { immediate: true });
watch(() => props.dataset, value => {
  if (!value) return;
  setDataset(value);
  if (props.currentSample) setSample(props.currentSample);
}, { immediate: true });
watch(() => props.currentSample, (value, previous) => {
  if (value) setSample(value);
  else if (previous) state.clearLive();
}, { immediate: true });
watch(() => props.dataSource, (source, _, onCleanup) => {
  if (!source) return;
  const close = connectFlightDataSource(source, dataset => {
    if (!props.dataset) {
      setDataset(dataset);
      if (props.currentSample) setSample(props.currentSample);
      else if (props.autoplay && mode.value === "external") playback.play();
    }
  }, sample => { if (!props.currentSample) setSample(sample); }, report);
  onCleanup(close);
}, { immediate: true });
watch(() => props.playbackRate, value => playback.setPlaybackRate(value), { immediate: true });
watch(() => props.loop, value => { loop.value = value; }, { immediate: true });
watch(mode, value => emit("mode-change", value));
watch(() => current.value.sample, value => emit("sample-change", structuredClone(value)));
watch(displayedTime, value => emit("time-change", value));
watch([isPlaying, playbackRate, loop], ([playing, rate, repeats]) => emit("playback-change", { playing, rate, loop: repeats }));

function updateParameter(name: FlightParameter, value: number) {
  if (canEdit.value && state.updateParameter(name, value)) emit("parameter-change", name, name === "heading" && value === 360 ? 0 : value);
}

function restoreMock() {
  changeMode("mock");
  if (mode.value === "mock") playback.play();
}

function syncFullscreen() {
  fullscreen.value = document.fullscreenElement === root.value;
}

async function toggleFullscreen() {
  fullscreenError.value = "";
  try {
    if (fullscreen.value) await document.exitFullscreen();
    else await root.value?.requestFullscreen();
  } catch { fullscreenError.value = "当前浏览器无法切换全屏。"; }
}

onMounted(() => {
  document.addEventListener("fullscreenchange", syncFullscreen);
  if (props.autoplay) playback.play();
  emit("ready");
});
onBeforeUnmount(() => {
  playback.pause();
  document.removeEventListener("fullscreenchange", syncFullscreen);
  if (fullscreen.value) void document.exitFullscreen().catch(() => {});
});
defineExpose({
  play: playback.play, pause: playback.pause, reset: playback.reset, seek: playback.seek,
  setPlaybackRate: playback.setPlaybackRate, setDataset, setSample,
});
</script>

<template>
  <section ref="root" class="aircraft-simulator" :aria-label="title">
    <header class="simulator-header">
      <h2>{{ title }}</h2>
      <div class="simulator-tools">
        <label>数据模式
          <select :value="mode" :disabled="dataMode !== undefined || readonly"
            @change="changeMode(($event.target as HTMLSelectElement).value as FlightDataMode)">
            <option value="mock">Mock 演示</option>
            <option value="manual">手动编辑</option>
            <option v-if="canChooseExternal" value="external">外部数据</option>
          </select>
        </label>
        <label v-if="mode === 'mock'">演示数据集
          <select v-model="preset" :disabled="readonly" @change="state.setPreset(preset)">
            <option v-for="(name, key) in flightPresets" :key="key" :value="key">{{ name }}</option>
          </select>
        </label>
        <el-button @click="toggleFullscreen">{{ fullscreen ? "退出全屏" : "全屏" }}</el-button>
      </div>
    </header>
    <p v-if="fullscreenError || dataError" class="simulator-error" role="status">{{ fullscreenError || dataError }}</p>
    <div class="simulator-grid">
      <section class="simulator-card">
        <h3>三维飞机姿态</h3>
        <AircraftModelView :attitude="current.sample.attitude" :quaternion="current.quaternion" :model-url="modelUrl"
          :model-to-body="modelToBody" :show-axes="showAxes" @error="emit('error', $event)" />
      </section>
      <section class="simulator-card">
        <h3>飞行姿态仪表盘</h3>
        <FlightInstrumentPanel :sample="current.sample" />
      </section>
      <section class="simulator-card">
        <h3>地理空间飞行展示</h3>
        <GlobeView :sample="current.sample" :quaternion="current.quaternion" :samples="chartSamples" :model-url="modelUrl"
          :model-to-body="modelToBody" @error="emit('error', $event)" />
      </section>
      <section class="simulator-card">
        <h3>姿态时序分析</h3>
        <AttitudeTimelineChart :samples="chartSamples" :time="displayedTime" :seekable="canSeek"
          @seek="playback.pause(); playback.seek($event)" />
      </section>
    </div>
    <div v-if="showControls" class="simulator-card">
      <FlightPlaybackControls :time="currentTime" :duration="duration" :playing="isPlaying" :rate="playbackRate"
        :loop="loop" :disabled="!canSeek" @toggle="isPlaying ? playback.pause() : playback.play()"
        @reset="playback.reset()" @step="state.step($event)" @seek="playback.pause(); playback.seek($event)"
        @rate="playback.setPlaybackRate($event)" @loop="loop = $event" />
    </div>
    <div v-if="showControls && !readonly" class="simulator-card">
      <FlightParameterEditor :id="editorId" :sample="current.sample" :enabled="canEdit" :count="manualRecords.length"
        @update="updateParameter" @restore="state.restoreManual()" @clear="state.clearManual()" @mock="restoreMock" />
    </div>
  </section>
</template>

<style scoped>
.aircraft-simulator { display: grid; gap: 12px; min-width: 0; color: var(--color-text-primary); container-type: inline-size; }
.aircraft-simulator:fullscreen { background: var(--color-surface); box-sizing: border-box; padding: 16px; overflow: auto; align-content: start; }
.simulator-header, .simulator-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
.simulator-header { justify-content: space-between; }
.simulator-header h2 { margin: 0; font-size: 21px; }
.simulator-tools select, .simulator-card :deep(select) { background: var(--color-surface); color: inherit; border: 1px solid var(--color-border); border-radius: 5px; padding: 5px 6px; }
.simulator-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.simulator-card { border-radius: 8px; padding: 12px; min-width: 0; border: 1px solid var(--color-border); background: var(--color-surface-raised); }
.simulator-card h3 { font-size: 15px; margin: 0 0 8px; }
.simulator-card :deep(.aircraft-canvas) { height: 248px; min-width: 0; width: 100%; border-radius: 6px; overflow: hidden; }
.simulator-card :deep(.aircraft-canvas > canvas) { width: 100%; height: 100%; display: block; }
.simulator-card :deep(.aircraft-view-tools) { display: flex; flex-wrap: wrap; min-height: 33px; gap: 6px 9px; align-items: center; margin-block-end: 6px; font-size: 12px; }
.simulator-card :deep(.aircraft-view-tools button) { color: inherit; border: 1px solid var(--color-border); border-radius: 5px; padding: 4px 7px; background: var(--color-surface); cursor: pointer; }
.simulator-card :deep(.aircraft-view-tools button:hover) { background: var(--color-surface-hover); }
.simulator-card :deep(.aircraft-view-readout) { margin: 7px 0 0; font-size: 12px; font-variant-numeric: tabular-nums; color: var(--color-text-muted); }
.simulator-card :deep(.aircraft-view-message) { position: absolute; top: 8px; left: 8px; margin: 0; padding: 5px 8px; border-radius: 4px; background: #142d42; color: #f1f7ff; font-size: 12px; }
.simulator-error { margin: 0; color: var(--color-text-primary); }
@container (max-width: 760px) { .simulator-grid { grid-template-columns: minmax(0, 1fr); } }
</style>
