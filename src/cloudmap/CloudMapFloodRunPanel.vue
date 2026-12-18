<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { floodObservations } from "@/cloudmap/cloudMapFloodFixtures";
import { floodRunContract, type FloodRun, type FloodRunEvent } from "@/cloudmap/cloudMapFloodRun";

const props = defineProps<{
  eligible: boolean;
  queryStatus?: "loading" | "success" | "empty" | "error";
  inputCount: number;
  run?: FloodRun;
  playback?: { mode: "manual" | "auto" | "stopping"; stage: FloodRunEvent["stage"]; startedAt: number };
  storageError: boolean;
}>();
const emit = defineEmits<{
  start: [simulateFailure: boolean]; advance: [mode: "manual" | "auto"]; stop: []; evidence: [id: string];
}>();

const simulateFailure = ref(false);
const view = ref<"outputs" | "events">("outputs");
const { stages } = floodRunContract;
const nextStage = computed(() => stages[props.run?.outputs.length ?? 0]);
const completed = computed(() => !!props.run && !nextStage.value);
const eventLabels: Record<FloodRunEvent["type"], string> = {
  run_created: "已保存本次输入", step_started: "开始执行", step_done: "已保存产出",
  step_error: "数据依赖缺失", run_paused: "已停止自动推进", run_done: "报告已生成",
};
const events = computed(() => {
  const saved = props.run?.events ?? [];
  const pending = props.playback;
  return pending ? [...saved, { type: "step_started", at: pending.startedAt, stage: pending.stage } as const] : saved;
});
const status = computed(() => {
  if (completed.value) return "已完成";
  if (props.playback?.mode === "stopping") return "当前阶段结束后暂停";
  if (props.playback?.mode === "auto") return "自动运行中";
  if (props.playback) return "阶段运行中";
  if (props.run?.failure) return "阶段失败，可重试";
  return props.run?.outputs.length ? "可继续运行" : "待执行";
});
const timestamp = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
const nameOf = (id: string) => floodObservations.find((item) => item.id === id)?.name ?? id;
watch(() => props.run?.id, () => { view.value = "outputs"; });
</script>

<template>
  <section class="flood-run" aria-label="洪涝应急离线运行">
    <h3>洪涝应急离线演示</h3>
    <p v-if="!eligible">在运行准备中加载「洪涝应急案例」，选择一个主题并查询演练记录。</p>
    <template v-else>
      <p class="flood-status">本地模拟器就绪 <span v-if="run" role="status">{{ status }}</span></p>
      <p v-if="storageError" role="alert">浏览器无法保存运行进度，刷新后只能恢复上次成功保存的阶段。</p>
      <template v-if="!run">
        <p v-if="queryStatus === 'empty'">当前命中 0 条演练记录。请切换主题，或用其他条件创建查询。</p>
        <p v-else-if="queryStatus !== 'success'">完成当前主题的异常查询后可开始演示。</p>
        <p v-else-if="!inputCount">请在左侧分析栏勾选至少一条演练记录。</p>
        <p v-else>已选择 {{ inputCount }} 条演练记录。</p>
        <label class="flood-toggle"><input v-model="simulateFailure" type="checkbox" />模拟首次资源协调缺少台账</label>
        <button type="button" class="flood-primary" :disabled="!inputCount" @click="emit('start', simulateFailure)">开始演示</button>
      </template>
      <template v-else>
        <div class="flood-input">
          <strong>{{ run.topicName }}</strong>
          <small>查询快照 {{ run.querySnapshotId }}</small>
          <button v-for="id in run.observationIds" :key="id" class="flood-link" type="button" @click="emit('evidence', id)">{{ nameOf(id) }} →</button>
        </div>
        <ol class="flood-stages" aria-label="运行阶段">
          <li v-for="(stage, index) in stages" :key="stage.id" :aria-current="nextStage?.id === stage.id ? 'step' : undefined">
            <strong>{{ stage.title }}</strong>
            <span>{{ index < run.outputs.length ? '已完成' : playback?.stage === stage.id ? '执行中'
              : run.failure?.stage === stage.id ? '待重试' : '待执行' }}</span>
          </li>
        </ol>
        <progress :value="run.outputs.length" :max="stages.length" aria-label="已完成阶段数" />
        <p v-if="run.failure" class="flood-error" role="alert">{{ run.failure.message }}</p>
        <div v-if="!completed" class="flood-controls">
          <button class="flood-primary" type="button" :disabled="!!playback" @click="emit('advance', 'manual')">
            {{ run.failure ? '重试当前阶段' : '执行下一阶段' }}
          </button>
          <button v-if="playback?.mode !== 'auto' && playback?.mode !== 'stopping'" type="button"
            :disabled="!!playback || !!run.failure" @click="emit('advance', 'auto')">自动运行</button>
          <button v-else type="button" :disabled="playback.mode === 'stopping'" @click="emit('stop')">停止自动</button>
        </div>
        <div class="flood-controls" role="group" aria-label="运行详情">
          <button type="button" :aria-pressed="view === 'outputs'" @click="view = 'outputs'">阶段产出</button>
          <button type="button" :aria-pressed="view === 'events'" @click="view = 'events'">事件流</button>
        </div>
        <template v-if="view === 'outputs'">
          <h4 v-if="completed">洪涝应急演练报告</h4>
          <p v-else-if="!run.outputs.length">阶段完成后会显示产出。</p>
          <section v-for="(item, index) in run.outputs" :key="item.stage" class="flood-output">
            <h5>{{ stages[index].title }}</h5>
            <div v-for="entry in item.entries" :key="entry.observationId">
              <p>{{ entry.text }}</p>
              <button class="flood-link" type="button" @click="emit('evidence', entry.observationId)">
                查看证据 · {{ nameOf(entry.observationId) }}
              </button>
            </div>
          </section>
        </template>
        <ol v-else class="flood-events" aria-label="运行事件">
          <li v-for="(item, index) in events" :key="index">
            <time :datetime="new Date(item.at).toISOString()">{{ timestamp.format(item.at) }}</time>
            {{ item.stage ? stages.find((stage) => stage.id === item.stage)?.title + ' · ' : '' }}{{ eventLabels[item.type] }}
          </li>
        </ol>
      </template>
    </template>
  </section>
</template>

<style scoped>
.flood-run { display: grid; align-content: start; gap: 0.65rem; overflow: auto; overflow-wrap: anywhere; }
.flood-run :is(h3, h4, h5, p, ol) { margin: 0; }
.flood-run p, .flood-events { font-size: 0.83rem; line-height: 1.5; }
.flood-status, .flood-controls, .flood-toggle { display: flex; align-items: center; gap: 0.4rem; flex-wrap: wrap; }
.flood-status span { color: var(--color-text-secondary); }
.flood-status span::before { content: '· '; }
.flood-input, .flood-output, .flood-stages li { padding: 0.55rem; border: 1px solid var(--color-border); border-radius: 0.4rem; }
.flood-input, .flood-output { display: grid; gap: 0.35rem; }
.flood-input small, .flood-stages span, .flood-events time { color: var(--color-text-secondary); }
.flood-stages { display: grid; gap: 0.3rem; list-style: none; padding: 0; font-size: 0.82rem; }
.flood-stages li { display: flex; justify-content: space-between; gap: 0.35rem; }
.flood-stages li[aria-current] { border-color: var(--color-primary); }
.flood-run progress { width: 100%; accent-color: var(--color-primary); }
.flood-run button { justify-self: start; font-size: 0.82rem; }
.flood-run button.flood-primary { background: var(--color-primary); color: #fff; }
.flood-run button[aria-pressed="true"] { border-color: var(--color-primary); color: var(--color-primary); }
.flood-run button.flood-link { padding-inline: 0; border: 0; background: transparent; color: var(--color-primary); text-align: left; }
.flood-error { color: var(--color-danger, #d56464); }
.flood-events { list-style: none; padding: 0; }
.flood-events li { padding-block: 0.35rem; border-bottom: 1px solid var(--color-border); }
.flood-events time { margin-right: 0.35rem; font-variant-numeric: tabular-nums; }
</style>
