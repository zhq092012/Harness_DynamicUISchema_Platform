<script setup lang="ts">
import { computed, ref, watch } from "vue";

/**
 * SimulationTimeline：仿真时间轴，通过 Schema events 驱动 Action，不直接写 uiState。
 */
export interface SimulationTimelineProps {
  /** 区块标题 */
  title?: string;
  /** 仿真起点（毫秒），绑定 simulationState.startTime */
  startTime?: number;
  /** 仿真终点（毫秒） */
  endTime?: number;
  /** 与 startTime 同义（time-slider Manifest 命名） */
  min?: number;
  /** 与 endTime 同义 */
  max?: number;
  /** 当前时刻（毫秒） */
  currentTime?: number;
  /** 与 currentTime 同义 */
  value?: number;
  /** 是否播放中 */
  isPlaying?: boolean;
  /** 与 isPlaying 同义 */
  playing?: boolean;
  /** 播放倍速 */
  playbackSpeed?: number;
  /** 与 playbackSpeed 同义 */
  speed?: number;
}

const props = withDefaults(defineProps<SimulationTimelineProps>(), {
  title: "仿真时间轴",
  playbackSpeed: 1,
  startTime: 0,
  endTime: 60_000,
  currentTime: 0,
  isPlaying: false,
});

const effectiveStartTime = computed(
  () => props.min ?? props.startTime ?? 0,
);
const effectiveEndTime = computed(() => props.max ?? props.endTime ?? 60_000);
const effectiveCurrentTime = computed(
  () => props.value ?? props.currentTime ?? 0,
);
const effectiveIsPlaying = computed(
  () => props.playing ?? props.isPlaying ?? false,
);
const effectivePlaybackSpeed = computed(
  () => props.speed ?? props.playbackSpeed ?? 1,
);

const emit = defineEmits<{
  /** 用户拖动或输入目标时刻 */
  seek: [payload: { time: number }];
  /** 开始播放 */
  play: [];
  /** 暂停 */
  pause: [];
  /** 修改倍速 */
  "speed-change": [payload: { speed: number }];
  /** 重置到起点并暂停 */
  reset: [];
}>();

/** 可选倍速档位 */
const speedOptions = [0.5, 1, 2, 4] as const;

/** 滑块本地值（拖动时可能领先绑定值） */
const sliderValue = ref(effectiveCurrentTime.value);

watch(effectiveCurrentTime, (value) => {
  sliderValue.value = value;
});

/** 时间跨度（毫秒） */
const spanMs = computed(() =>
  Math.max(1, effectiveEndTime.value - effectiveStartTime.value),
);

/**
 * 将毫秒格式化为 mm:ss。
 *
 * @param ms - 相对起点毫秒
 * @returns 展示文本
 */
function formatOffset(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

const currentLabel = computed(() =>
  formatOffset(effectiveCurrentTime.value - effectiveStartTime.value),
);
const endLabel = computed(() =>
  formatOffset(effectiveEndTime.value - effectiveStartTime.value),
);

/**
 * 滑块 input 事件：仅发出 seek，由 Action 更新共享状态。
 */
function onSliderInput(event: Event): void {
  const target = event.target as HTMLInputElement;
  const value = Number(target.value);
  sliderValue.value = value;
  emit("seek", { time: value });
}

function onPlayClick(): void {
  emit("play");
}

function onPauseClick(): void {
  emit("pause");
}

function onSpeedSelect(event: Event): void {
  const target = event.target as HTMLSelectElement;
  const speed = Number(target.value);
  emit("speed-change", { speed });
}

function onResetClick(): void {
  emit("reset");
}
</script>

<template>
  <article class="simulation-timeline">
    <header class="simulation-timeline__header">
      <h3 class="simulation-timeline__title">{{ title }}</h3>
      <span class="simulation-timeline__clock" role="status">
        {{ currentLabel }} / {{ endLabel }}
      </span>
    </header>

    <input
      class="simulation-timeline__slider"
      type="range"
      :min="effectiveStartTime"
      :max="effectiveEndTime"
      :step="Math.max(1, Math.floor(spanMs / 200))"
      :value="sliderValue"
      :aria-valuetext="currentLabel"
      @input="onSliderInput"
    />

    <div class="simulation-timeline__toolbar" role="group" aria-label="播放控制">
      <button
        type="button"
        class="simulation-timeline__btn"
        :disabled="effectiveIsPlaying"
        @click="onPlayClick"
      >
        播放
      </button>
      <button
        type="button"
        class="simulation-timeline__btn"
        :disabled="!effectiveIsPlaying"
        @click="onPauseClick"
      >
        暂停
      </button>
      <button type="button" class="simulation-timeline__btn" @click="onResetClick">
        重置
      </button>
      <label class="simulation-timeline__speed">
        倍速
        <select :value="effectivePlaybackSpeed" @change="onSpeedSelect">
          <option v-for="s in speedOptions" :key="s" :value="s">{{ s }}×</option>
        </select>
      </label>
    </div>
  </article>
</template>

<style scoped>
.simulation-timeline {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  padding: 1rem 1.25rem;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface);
  color: var(--color-text-primary);
}

.simulation-timeline__header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 1rem;
}

.simulation-timeline__title {
  margin: 0;
  font-size: 1rem;
  font-weight: 600;
  color: var(--color-text-primary);
}

.simulation-timeline__clock {
  font-variant-numeric: tabular-nums;
  font-size: 0.875rem;
  color: var(--color-text-secondary);
}

.simulation-timeline__slider {
  width: 100%;
}

.simulation-timeline__toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem 1rem;
}

.simulation-timeline__btn {
  padding: 0.35rem 0.85rem;
  border: 1px solid var(--color-border-strong);
  border-radius: 6px;
  background: var(--color-surface-muted);
  color: var(--color-text-primary);
  cursor: pointer;
  font-size: 0.875rem;
}

.simulation-timeline__btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.simulation-timeline__speed {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  font-size: 0.875rem;
  margin-left: auto;
}

.simulation-timeline__speed select {
  padding: 0.25rem 0.5rem;
  border-radius: 4px;
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface-muted);
  color: var(--color-text-primary);
}
</style>
