<script setup lang="ts">
import { ElButton, ElOption, ElSelect, ElSlider, ElSwitch } from "element-plus";
defineProps<{ time: number; duration: number; playing: boolean; rate: number; loop: boolean; disabled: boolean }>();
const emit = defineEmits<{
  toggle: []; reset: []; step: [direction: -1 | 1]; seek: [time: number]; rate: [rate: number]; loop: [loop: boolean];
}>();
import { playbackRates } from "./useFlightPlayback";
</script>

<template>
  <section class="playback" aria-label="播放控制">
    <div class="playback-buttons">
      <el-button type="primary" :disabled="disabled" @click="emit('toggle')">{{ playing ? "暂停" : "播放" }}</el-button>
      <el-button :disabled="disabled" @click="emit('reset')">重置</el-button>
      <el-button :disabled="disabled" @click="emit('step', -1)">后退一帧</el-button>
      <el-button :disabled="disabled" @click="emit('step', 1)">前进一帧</el-button>
    </div>
    <div class="playback-time">
      <el-slider :model-value="time" :max="Math.max(1, duration)" :step="1" :disabled="disabled"
        :format-tooltip="(value: number) => (value / 1000).toFixed(2) + ' s'" aria-label="播放时间"
        @input="emit('seek', Number($event))" />
      <output>{{ (time / 1000).toFixed(2) }} / {{ (duration / 1000).toFixed(2) }} s</output>
    </div>
    <label class="rate">倍率
      <el-select :model-value="rate" :disabled="disabled" aria-label="播放倍率" @change="emit('rate', Number($event))">
        <el-option v-for="option in playbackRates" :key="option" :value="option" :label="option + '×'" />
      </el-select>
    </label>
    <el-switch :model-value="loop" :disabled="disabled" active-text="循环" aria-label="循环播放"
      @change="emit('loop', Boolean($event))" />
  </section>
</template>

<style scoped>
.playback { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 20px; }
.playback-buttons, .playback-time, .rate { display: flex; gap: 8px; align-items: center; }
.playback-buttons { flex-wrap: wrap; }
.playback-buttons :deep(.el-button + .el-button) { margin-left: 0; }
.playback-time { flex: 1 1 220px; gap: 16px; }
.playback-time output { white-space: nowrap; font-variant-numeric: tabular-nums; }
.rate :deep(.el-select) { width: 84px; }
</style>
