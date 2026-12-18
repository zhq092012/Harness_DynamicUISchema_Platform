<script setup lang="ts">
/**
 * 左侧「案例与批次」面板：选择两个演习案例、新建批次、查看批次状态，
 * 并在同一位置提供 SDK 自检入口（替代原「切换战场」按钮）。
 */
import { computed, ref } from "vue";
import CloudMapSdkCheck from "@/cloudmap/CloudMapSdkCheck.vue";
import { exerciseBattlefields } from "@/cloudmap/cloudMapDemoPreparation";
import type { CloudMapDeepAnalysis } from "@/cloudmap/cloudMapDeepAnalysis";

const props = defineProps<{ deep: CloudMapDeepAnalysis }>();
const {
  boot, bootSource, status, error, busy, runId, presetAnomalies,
  concurrency, stepProgress, createPresetRun, clear,
} = props.deep;

const presetId = ref<string>(exerciseBattlefields[0].id);
const localError = ref("");

const caseOptions = computed(() => exerciseBattlefields.map((exercise) =>
  boot.value?.presets.find((item) => item.id === exercise.id)
  ?? { id: exercise.id, case_name: exercise.name }));
const selectedCase = computed(() => caseOptions.value.find((item) => item.id === presetId.value));
const progressPercent = computed(() => Math.min(100, Math.round(stepProgress.value.percent * 100)));

function statusLabel(value: string): string {
  if (value === "done") return "已完成";
  if (value === "running") return "执行中";
  if (value === "partial") return "部分完成";
  if (value === "error") return "失败";
  if (value === "ready") return "就绪";
  return "待执行";
}

async function create(): Promise<void> {
  localError.value = "";
  if (!presetId.value) { localError.value = "请选择一个演习案例。"; return; }
  try {
    await createPresetRun(presetId.value, selectedCase.value?.case_name || "云图深度分析");
  } catch (cause) {
    localError.value = cause instanceof Error ? cause.message : "创建批次失败";
  }
}
</script>

<template>
  <section class="sdk-setup demo-stack" aria-label="案例与批次">
    <h3>案例与批次</h3>
    <label class="sdk-setup__field">
      <span>案例</span>
      <select v-model="presetId" :disabled="busy || bootSource !== 'server'">
        <option v-for="item in caseOptions" :key="item.id" :value="item.id">{{ item.case_name || item.id }}</option>
      </select>
    </label>
    <label class="sdk-setup__field sdk-setup__field--small">
      <span>并发</span>
      <input v-model.number="concurrency" type="number" min="1" max="12" :disabled="busy" />
    </label>
    <div class="sdk-setup__actions">
      <button type="button" class="demo-primary" :disabled="busy || bootSource !== 'server' || !presetId"
        @click="create">新建批次</button>
      <button type="button" :disabled="!runId" @click="clear">清除批次</button>
    </div>

    <div class="sdk-setup__status">
      <span>批次 <code>{{ runId ? runId.slice(-12) : '未创建' }}</code></span>
      <span>状态 {{ statusLabel(status) }}</span>
      <span>进度 {{ stepProgress.done }} / {{ stepProgress.total }} 步</span>
    </div>
    <div class="sdk-setup__progress" role="progressbar" :aria-valuenow="progressPercent" aria-valuemin="0" aria-valuemax="100">
      <span :style="{ width: progressPercent + '%' }" />
    </div>
    <p v-if="error || localError" class="sdk-setup__error" role="alert">{{ localError || error }}</p>
    <p v-if="presetAnomalies.length" class="sdk-setup__hint">已加载 {{ presetAnomalies.length }} 条预设异常。</p>
    <p v-else class="sdk-setup__hint">{{ bootSource === 'server' ? '选择案例后新建批次即可执行 15 步。' : '未连接联调后端，仅可查看 SDK 自检。' }}</p>
    <CloudMapSdkCheck class="sdk-setup__check" />
  </section>
</template>

<style scoped>
.sdk-setup { display: grid; gap: 8px; min-width: 0; }
.sdk-setup h3 { margin: 0; }
.sdk-setup__field { display: grid; gap: 3px; }
.sdk-setup__field--small { max-width: 110px; }
.sdk-setup__field select, .sdk-setup__field input {
  min-width: 0; width: 100%; font: inherit; padding: 5px;
  color: var(--color-text-primary); background: var(--color-surface-muted);
  border: 1px solid var(--color-border); border-radius: 5px;
}
.sdk-setup__status { display: flex; flex-wrap: wrap; gap: 4px 12px; }
.sdk-setup__progress { height: 5px; border-radius: 4px; background: var(--color-surface-muted); overflow: hidden; }
.sdk-setup__progress span { display: block; height: 100%; background: var(--color-primary); }
.sdk-setup__hint { color: var(--color-text-secondary); margin: 0; }
.sdk-setup__error { color: var(--color-warning, #b8791a); margin: 0; overflow-wrap: anywhere; }
.sdk-setup__actions { display: flex; flex-wrap: wrap; gap: 6px; }
.sdk-setup__actions button {
  font: inherit; color: var(--color-text-primary); background: var(--color-surface);
  border: 1px solid var(--color-border); border-radius: 5px; padding: 4px 8px; cursor: pointer;
}
.sdk-setup__check { border-top: 1px solid var(--color-border); padding-top: 8px; }
code { font-size: 11px; }
</style>
