<script setup lang="ts">
/**
 * 左侧「案例与批次」面板：选择两个演习案例、新建批次、查看批次状态，
 * 并在同一位置提供 SDK 自检入口（替代原「切换战场」按钮）。
 */
import { computed, ref, watch } from "vue";
import CloudMapSdkCheck from "@/cloudmap/CloudMapSdkCheck.vue";
import { exerciseBattlefields } from "@/cloudmap/cloudMapDemoPreparation";
import type { CloudMapDeepAnalysis } from "@/cloudmap/cloudMapDeepAnalysis";
import { businessJson } from "@/cloudmap/businessApi";
import type { CloudMapHandoffPayload } from "../../shared/cloudmapHandoff.ts";

const props = defineProps<{
  deep: CloudMapDeepAnalysis;
  permissions?: string[];
  handoff?: CloudMapHandoffPayload | null;
  handoffCreating?: boolean;
  handoffError?: string;
}>();
const emit = defineEmits<{ "create-handoff": [] }>();
const {
  boot, bootSource, status, error, busy, runId,
  concurrency, stepProgress, createPresetRun, clear,
} = props.deep;

const presetId = ref<string>(exerciseBattlefields[0].id);
const localError = ref("");
const history = ref<Array<{ runId: string; createdAt: number }>>([]);
const restoring = ref(false);
const creating = ref(false);
const mayExecute = computed(() => !props.permissions || props.permissions.includes("execute"));

const caseOptions = computed(() => props.permissions ? boot.value?.presets ?? [] : exerciseBattlefields.map((exercise) =>
  boot.value?.presets.find((item) => item.id === exercise.id)
  ?? { id: exercise.id, case_name: exercise.name }));
watch(caseOptions, choices => {
  if (!choices.some(choice => choice.id === presetId.value)) presetId.value = choices[0]?.id ?? "";
});
watch(runId, async (_id, _old, onCleanup) => {
  if (!props.permissions) return;
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  try {
    const result = await businessJson<{ runs: typeof history.value }>("/api/business/runs", { signal: controller.signal });
    history.value = result.runs;
  } catch (cause) {
    if (!controller.signal.aborted) localError.value = cause instanceof Error ? cause.message : "无法加载批次";
  }
}, { immediate: true });
const selectedCase = computed(() => caseOptions.value.find((item) => item.id === presetId.value));
const progressPercent = computed(() => Math.min(100, Math.round(stepProgress.value.percent * 100)));

function statusLabel(value: string): string {
  if (value === "done") return "已完成";
  if (value === "busy" || value === "running") return "执行中";
  if (value === "partial") return "部分完成";
  if (value === "error") return "失败";
  if (value === "ready") return "就绪";
  return "待执行";
}

async function create(): Promise<void> {
  if (creating.value || restoring.value) return;
  localError.value = "";
  if (!presetId.value) { localError.value = "请选择一个演习案例。"; return; }
  creating.value = true;
  try {
    await createPresetRun(presetId.value, selectedCase.value?.case_name || "云图深度分析");
  } catch (cause) {
    localError.value = cause instanceof Error ? cause.message : "创建批次失败";
  } finally {
    creating.value = false;
  }
}

async function openRun(event: Event) {
  const id = (event.target as HTMLSelectElement).value;
  if (!id || id === runId.value || restoring.value) return;
  restoring.value = true;
  localError.value = "";
  try {
    await props.deep.restore(id);
  } catch (cause) {
    localError.value = cause instanceof Error ? cause.message : "无法恢复批次";
  } finally {
    restoring.value = false;
  }
}
</script>

<template>
  <section class="sdk-setup demo-stack" aria-label="案例与批次">
    <h3>案例与批次</h3>
    <section v-if="handoff" class="sdk-setup__handoff" aria-label="输入异常信息">
      <strong>输入异常信息（来自云图）</strong>
      <small>用户 {{ handoff.username || handoff.userId || '云图用户' }} · {{ handoff.anomalyIds.length }} 条异常 ID</small>
      <ul>
        <li v-for="item in handoff.anomalies" :key="item.id">
          <span>{{ item.id }}</span>
          <em v-if="item.object || item.desc">{{ item.object }}<template v-if="item.desc">：{{ item.desc }}</template></em>
        </li>
      </ul>
      <p v-if="handoff.detailStatus !== 'ready'" class="sdk-setup__hint">{{ handoff.warnings.join('；') }}</p>
      <button type="button" class="demo-primary" :disabled="busy || creating || restoring || handoffCreating || bootSource !== 'server'"
        @click="emit('create-handoff')">
        {{ handoffCreating ? '创建中…' : '以云图输入异常新建批次' }}
      </button>
      <p v-if="handoffError" class="sdk-setup__error" role="alert">{{ handoffError }}</p>
    </section>
    <div v-if="!handoff && mayExecute" class="sdk-setup__fields">
      <label class="sdk-setup__field">
        <span>案例</span>
        <select v-model="presetId" :disabled="busy || bootSource !== 'server'">
          <option v-for="item in caseOptions" :key="item.id" :value="item.id">{{ item.case_name || item.id }}</option>
        </select>
      </label>
      <label class="sdk-setup__concurrency">
        <span>并发</span>
        <input v-model.number="concurrency" type="number" min="1" max="12" :disabled="busy" />
      </label>
      <div class="sdk-setup__actions">
        <button type="button" class="sdk-setup__primary" :disabled="busy || creating || restoring || bootSource !== 'server' || !presetId"
          @click="create">新建批次</button>
        <button type="button" class="ep-btn--danger is-plain" :disabled="!runId || busy || restoring" @click="clear">{{ permissions ? '关闭批次' : '清除批次' }}</button>
      </div>
    </div>

    <div v-if="runId" class="sdk-setup__run">
      <div class="sdk-setup__run-head">
        <span class="sdk-setup__state" :data-status="status"><i aria-hidden="true" />{{ statusLabel(status) }}</span>
        <span class="sdk-setup__run-step">{{ stepProgress.done }} / {{ stepProgress.total }} 步</span>
      </div>
      <div v-if="status === 'busy'" class="sdk-setup__progress" role="progressbar"
        :aria-valuenow="progressPercent" aria-valuemin="0" aria-valuemax="100">
        <span :style="{ width: progressPercent + '%' }" />
      </div>
      <small class="sdk-setup__run-id" :title="runId">批次 #{{ runId.slice(-8) }}</small>
    </div>

    <label v-if="!handoff && permissions && history.length" class="sdk-setup__history">
      <span>历史批次</span>
      <select :value="runId" :disabled="busy || creating || restoring || bootSource !== 'server'" @change="openRun">
        <option value="">选择批次</option>
        <option v-for="item in history" :key="item.runId" :value="item.runId">
          {{ new Date(item.createdAt).toLocaleTimeString('zh-CN', { hour12: false }) }} · #{{ item.runId.slice(-8) }}
        </option>
      </select>
    </label>

    <p v-if="error || localError" class="sdk-setup__error" role="alert">{{ localError || error }}</p>
    <p v-else-if="!handoff && !permissions" class="sdk-setup__hint">{{ bootSource === 'server' ? `选择案例后新建批次即可执行 ${stepProgress.total} 步。` : '未连接联调后端，仅可查看 SDK 自检。' }}</p>
    <CloudMapSdkCheck v-if="!permissions" class="sdk-setup__check" />
  </section>
</template>

<style scoped>
.sdk-setup { display: grid; gap: 14px; min-width: 0; }
.sdk-setup h3 {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--color-text-title);
  padding-bottom: 10px;
  border-bottom: 1px solid var(--color-border-subtle);
}
.sdk-setup__fields { display: grid; gap: 10px; }
.sdk-setup__field { display: grid; gap: 5px; min-width: 0; }
.sdk-setup__field>span { font-size: 11px; color: var(--color-text-muted); }
.sdk-setup__field select, .sdk-setup__field input {
  min-width: 0; width: 100%; font: inherit; font-size: 12px; padding: 6px 8px;
  color: var(--color-text-primary); background: var(--color-surface-inset);
  border: 1px solid var(--color-border-subtle); border-radius: 6px;
}
.sdk-setup__concurrency { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.sdk-setup__concurrency span { font-size: 11px; color: var(--color-text-muted); }
.sdk-setup__concurrency input {
  width: 64px; min-width: 0; font: inherit; font-size: 12px; padding: 5px 8px;
  color: var(--color-text-primary); background: var(--color-surface-inset);
  border: 1px solid var(--color-border-subtle); border-radius: 6px;
}
.sdk-setup__actions { display: flex; gap: 8px; }
.sdk-setup__actions button {
  flex: 1; min-width: 0; white-space: nowrap;
  font: inherit; font-size: 12px; font-weight: var(--el-font-weight-primary);
  color: var(--el-button-text-color); background: var(--el-button-bg-color);
  border: 1px solid var(--el-button-border-color); border-radius: var(--el-border-radius-base);
  padding: 6px 8px; cursor: pointer;
  transition: color .1s, border-color .1s, background-color .1s;
}
.sdk-setup__actions button:hover:not(:disabled) {
  color: var(--el-button-hover-text-color);
  background: var(--el-button-hover-bg-color);
  border-color: var(--el-button-hover-border-color);
}
.sdk-setup__actions button:active:not(:disabled) {
  color: var(--el-button-active-text-color);
  background: var(--el-button-active-bg-color);
  border-color: var(--el-button-active-border-color);
}
.sdk-setup__actions button:disabled {
  color: var(--el-button-disabled-text-color);
  background: var(--el-button-disabled-bg-color);
  border-color: var(--el-button-disabled-border-color);
  cursor: not-allowed;
}
.sdk-setup__actions .sdk-setup__primary {
  --el-button-text-color: var(--el-color-white);
  --el-button-bg-color: var(--el-color-primary);
  --el-button-border-color: var(--el-color-primary);
  --el-button-hover-text-color: var(--el-color-white);
  --el-button-hover-bg-color: var(--el-color-primary-light-3);
  --el-button-hover-border-color: var(--el-color-primary-light-3);
  --el-button-active-text-color: var(--el-color-white);
  --el-button-active-bg-color: var(--el-color-primary-dark-2);
  --el-button-active-border-color: var(--el-color-primary-dark-2);
  --el-button-disabled-text-color: var(--el-color-white);
  --el-button-disabled-bg-color: var(--el-color-primary-light-5);
  --el-button-disabled-border-color: var(--el-color-primary-light-5);
}
.sdk-setup__run {
  display: grid; gap: 6px; padding: 10px 12px;
  border: 1px solid var(--color-border-subtle); border-radius: 6px;
  background: var(--color-surface-inset);
}
.sdk-setup__run-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.sdk-setup__state { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; color: var(--color-text-title); }
.sdk-setup__state i { width: 6px; height: 6px; border-radius: 50%; background: var(--color-text-muted); }
.sdk-setup__state[data-status="done"] i { background: var(--el-color-success); }
.sdk-setup__state:is([data-status="busy"], [data-status="running"]) i { background: var(--el-color-primary); }
.sdk-setup__state[data-status="ready"] i { background: var(--el-color-info); }
.sdk-setup__state[data-status="partial"] i { background: var(--el-color-warning); }
.sdk-setup__state[data-status="error"] i { background: var(--el-color-danger); }
.sdk-setup__run-step { font-size: 11px; color: var(--color-text-muted); font-variant-numeric: tabular-nums; }
.sdk-setup__progress { height: 2px; border-radius: 2px; background: var(--color-border-subtle); overflow: hidden; }
.sdk-setup__progress span { display: block; height: 100%; background: var(--el-color-primary); }
.sdk-setup__run-id { font-size: 10.5px; color: var(--color-text-muted); font-family: ui-monospace, monospace; }
.sdk-setup__history {
  display: grid; gap: 5px; min-width: 0;
  padding-top: 12px; border-top: 1px solid var(--color-border-subtle);
  font-size: 11px; color: var(--color-text-muted);
}
.sdk-setup__history select {
  min-width: 0; width: 100%; font: inherit; font-size: 11px;
  color: var(--color-text-secondary); background: var(--color-surface-inset);
  border: 1px solid var(--color-border-subtle); border-radius: 6px; padding: 5px 8px;
}
.sdk-setup__hint { color: var(--color-text-muted); font-size: 11px; margin: 0; }
.sdk-setup__handoff {
  display: grid; gap: 6px; padding: 10px;
  border: 1px solid var(--color-border-subtle); border-radius: 6px;
  background: var(--color-surface-inset);
}
.sdk-setup__handoff strong { font-size: 12px; }
.sdk-setup__handoff small { color: var(--color-text-secondary); }
.sdk-setup__handoff ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; max-height: 150px; overflow: auto; }
.sdk-setup__handoff li { display: grid; gap: 2px; font-size: 11px; overflow-wrap: anywhere; }
.sdk-setup__handoff li span { color: var(--color-text-secondary); font-family: ui-monospace, monospace; }
.sdk-setup__handoff li em { font-style: normal; color: var(--color-text-primary); }
.sdk-setup__error { color: var(--color-warning, #b8791a); margin: 0; font-size: 11px; overflow-wrap: anywhere; }
.sdk-setup__check { border-top: 1px solid var(--color-border-subtle); padding-top: 10px; }
code { font-size: 11px; }
</style>
