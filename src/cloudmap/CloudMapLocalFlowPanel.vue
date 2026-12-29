<script setup lang="ts">
/**
 * 7310 本地演示专属「流程与任务」面板。
 * 5 个流程节点 → 每个流程下竖向任务块（箭头相连）→ 任务的输入与产出、
 * 冲突消解（勾选 / 自动）、结论勾选写入蓝方方案 18 章节。
 * 仅在 VITE_CLOUDMAP_LOCAL_DEMO=1 时由 CloudMapDeepAnalysisPanel 挂载，7104 不受影响。
 */
import { computed, onMounted, ref, watch } from "vue";
import CloudMapPresentationBlocks from "@/cloudmap/CloudMapPresentationBlocks.vue";
import { businessJson } from "@/cloudmap/businessApi";
import { ASSESSMENT_ACCENT, localFlowStageAccent } from "@/cloudmap/stepAccent";
import { buildSdkPlanDocument } from "@/cloudmap/cloudMapSdkPlanDocument";
import type { ReportDocument } from "@/schema/reportSchema";
import type { CloudMapDeepAnalysis } from "@/cloudmap/cloudMapDeepAnalysis";
import type {
  LocalConflictView, LocalFlowCatalog, LocalFlowPresentation, LocalFlowState, LocalFlowTaskView,
} from "@/cloudmap/localFlowTypes";

const props = defineProps<{
  deep: CloudMapDeepAnalysis;
  permissions?: string[];
  focusedStepId?: string;
  caseName?: string;
  anomalyIds?: readonly string[];
}>();

const emit = defineEmits<{
  preview: [document: ReportDocument];
  focus: [ref: string];
  "open-result": [ref: string];
  "focus-step": [stepId: string];
}>();

const catalog = ref<LocalFlowCatalog | null>(null);
const state = ref<LocalFlowState | null>(null);
const activeStageId = ref("");
const activeTaskId = ref("");
const chosenConflicts = ref<string[]>([]);
const chosenConclusions = ref<string[]>([]);
const taskPresentation = ref<LocalFlowPresentation | null>(null);
const entityDetails = ref<{ label: string; description: string } | null>(null);
const error = ref("");
const busy = ref(false);

const steps = computed(() => catalog.value?.steps ?? props.deep.stepDefs.value as unknown as LocalFlowCatalog["steps"]);
const activeStage = computed(() => steps.value.find(stage => stage.step_id === activeStageId.value) ?? steps.value[0] ?? null);
const activeAccent = computed(() => activeStage.value ? localFlowStageAccent(activeStage.value.step_id) : ASSESSMENT_ACCENT);
const activeTasks = computed(() => activeStage.value?.tasks ?? []);
const activeTask = computed<LocalFlowTaskView | null>(() =>
  activeTasks.value.find(task => task.id === activeTaskId.value) ?? activeTasks.value[0] ?? null);
const runId = computed(() => props.deep.runId.value);
const canExecute = computed(() => props.deep.bootSource.value === "server" && Boolean(runId.value)
  && !props.deep.busy.value && (!props.permissions || props.permissions.includes("execute")));
const statusOf = (stepId: string) => props.deep.view.value.steps.find(item => item.step_id === stepId)?.status
  ?? "pending";
const statusLabel = (value: string) => value === "done" ? "已完成" : value === "running" || value === "busy"
  ? "执行中" : "待执行";
const currentStep = computed(() => props.deep.view.value.currentStep);
const allStepsDone = computed(() => props.deep.allStepsDone.value);

const activeConflicts = computed<LocalConflictView[]>(() => activeTask.value
  ? catalog.value?.conflicts[activeTask.value.id] ?? state.value?.conflicts[activeTask.value.id] ?? []
  : []);
const resolvedConflicts = computed(() => activeTask.value
  ? state.value?.resolvedConflicts[activeTask.value.id] ?? []
  : []);
const conclusions = computed(() => catalog.value?.conclusions ?? state.value?.conclusions ?? []);

/** 已执行步骤优先使用服务端产物（含冲突消解后的新版本），否则按任务名拉取 mock 展示。 */
const livePresentation = computed(() => {
  const stage = activeStage.value;
  const task = activeTask.value;
  if (!stage || !task) return null;
  return props.deep.stepResults.value[stage.step_id]?.presentations?.[task.outputKey] ?? null;
});
const presentation = computed(() => livePresentation.value ?? taskPresentation.value?.presentation ?? null);

async function loadCatalog(): Promise<void> {
  error.value = "";
  try {
    catalog.value = await businessJson<LocalFlowCatalog>("/api/local-flow/flow");
    if (!activeStageId.value || !catalog.value.steps.some(item => item.step_id === activeStageId.value)) {
      activeStageId.value = catalog.value.steps[0]?.step_id ?? "";
    }
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : "无法加载流程定义";
  }
}

async function loadState(): Promise<void> {
  if (!runId.value) { state.value = null; return; }
  try {
    state.value = await businessJson<LocalFlowState>(`/api/local-flow/runs/${encodeURIComponent(runId.value)}/state`);
    chosenConclusions.value = [...state.value.selectedConclusions];
    if (activeTask.value && resolvedConflicts.value.length) chosenConflicts.value = [...resolvedConflicts.value];
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : "无法加载交互状态";
  }
}

async function loadTaskPresentation(): Promise<void> {
  const task = activeTask.value;
  if (!task) { taskPresentation.value = null; return; }
  try {
    const params = new URLSearchParams({ taskId: task.id, revision: String(livePresentation.value?.revision ?? 0) });
    taskPresentation.value = await businessJson<LocalFlowPresentation>(`/api/local-flow/presentation?${params}`);
  } catch {
    taskPresentation.value = null;
  }
}

watch(() => props.focusedStepId, stepId => {
  if (stepId && steps.value.some(item => item.step_id === stepId)) activeStageId.value = stepId;
}, { immediate: true });
watch(activeStageId, (stepId, old) => {
  if (stepId && old && stepId !== old) emit("focus-step", stepId);
  const stage = steps.value.find(item => item.step_id === stepId);
  if (stage && !stage.tasks.some(task => task.id === activeTaskId.value)) {
    activeTaskId.value = stage.tasks[0]?.id ?? "";
  }
});
watch(activeTask, task => {
  entityDetails.value = null;
  chosenConflicts.value = task ? [...(state.value?.resolvedConflicts[task.id] ?? [])] : [];
  void loadTaskPresentation();
}, { immediate: true });
watch(runId, () => { void loadState(); }, { immediate: true });
watch(() => props.deep.stepResults.value, () => { void loadTaskPresentation(); }, { deep: true });

onMounted(async () => {
  await loadCatalog();
  await loadState();
  if (activeStage.value && !activeStage.value.tasks.some(task => task.id === activeTaskId.value)) {
    activeTaskId.value = activeStage.value.tasks[0]?.id ?? "";
  }
});

function selectStage(stepId: string): void {
  activeStageId.value = stepId;
  const stage = steps.value.find(item => item.step_id === stepId);
  activeTaskId.value = stage?.tasks[0]?.id ?? "";
  emit("focus-step", stepId);
}

function selectTask(taskId: string): void {
  activeTaskId.value = taskId;
}

async function advance(): Promise<void> {
  error.value = "";
  try { await props.deep.nextStep(); }
  catch (cause) { error.value = cause instanceof Error ? cause.message : "步骤执行失败"; }
}

async function runAll(): Promise<void> {
  error.value = "";
  try { await props.deep.runAll(); }
  catch (cause) { error.value = cause instanceof Error ? cause.message : "执行失败"; }
}

async function postFlow<T>(path: string, body?: Record<string, unknown>): Promise<T> {
  if (!runId.value) throw new Error("请先新建批次");
  return businessJson<T>(`/api/local-flow/runs/${encodeURIComponent(runId.value)}${path}`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
}

async function resolveConflicts(mode: "selected" | "auto"): Promise<void> {
  const task = activeTask.value;
  if (!task || task.kind !== "conflict") return;
  busy.value = true;
  error.value = "";
  try {
    const next = await postFlow<LocalFlowState>("/conflicts", {
      taskId: task.id, mode, ids: mode === "selected" ? chosenConflicts.value : undefined,
    });
    state.value = next;
    chosenConflicts.value = [...(next.resolvedConflicts[task.id] ?? [])];
    await props.deep.loadResult();
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : "冲突消解失败";
  } finally {
    busy.value = false;
  }
}

async function writeChapters(): Promise<void> {
  busy.value = true;
  error.value = "";
  try {
    state.value = await postFlow<LocalFlowState>("/chapters", { conclusionIds: chosenConclusions.value });
    await props.deep.loadResult();
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : "写入蓝方方案章节失败";
  } finally {
    busy.value = false;
  }
}

function previewPlan(kind: "blue" | "red"): void {
  const plan = kind === "blue" ? state.value?.bluePlan ?? props.deep.view.value.deliverables?.blue_plan
    : state.value?.redPlan ?? props.deep.view.value.deliverables?.red_plan;
  if (!plan) { error.value = `${kind === "blue" ? "蓝方" : "红方"}方案尚未产出。`; return; }
  emit("preview", buildSdkPlanDocument({
    kind, plan, runId: runId.value, caseName: props.caseName,
    anomalyIds: props.anomalyIds ?? [],
  }));
}

function openTaskResult(task: LocalFlowTaskView): void {
  emit("open-result", `SDK.${activeStageId.value.toUpperCase()}.${task.outputKey}`);
  emit("focus", `SDK.${activeStageId.value.toUpperCase()}.${task.outputKey}`);
}

async function showEntity(blockId: string, entityRef: string): Promise<void> {
  if (!runId.value || !activeStage.value || !activeTask.value) return;
  try {
    entityDetails.value = await businessJson<{ label: string; description: string }>(
      `/api/business/runs/${encodeURIComponent(runId.value)}/entity`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          stepId: activeStage.value.step_id, outputKey: activeTask.value.outputKey, blockId, entityRef,
        }),
      },
    );
  } catch {
    entityDetails.value = null;
  }
}
</script>

<template>
  <section class="lf-panel" :style="{ '--stage-color': activeAccent }" aria-label="流程与任务">
    <header class="lf-head">
      <div>
        <h3>流程与任务 · {{ steps.length }} 个流程节点</h3>
        <small>点击任务查看输入 / 产出、图表、图谱与表格</small>
      </div>
    </header>
    <div class="lf-actions">
      <button type="button" class="lf-btn lf-btn--primary" :disabled="!canExecute || allStepsDone"
        @click="advance">下一步 · {{ currentStep || '已完成' }}</button>
      <button type="button" class="lf-btn lf-btn--primary" :disabled="!canExecute || allStepsDone"
        @click="runAll">执行全部剩余步骤</button>
      <button type="button" class="lf-btn lf-btn--blue" @click="previewPlan('blue')">蓝方方案doc</button>
      <button type="button" class="lf-btn lf-btn--red" @click="previewPlan('red')">红方方案doc</button>
    </div>
    <p v-if="error" class="lf-error" role="alert">{{ error }}</p>

    <nav class="lf-stages" aria-label="流程节点">
      <button v-for="(stage, index) in steps" :key="stage.step_id" type="button"
        :class="{ active: activeStageId === stage.step_id }" :data-status="statusOf(stage.step_id)"
        :style="{ '--stage-color': localFlowStageAccent(stage.step_id) }"
        @click="selectStage(stage.step_id)">
        <span>{{ index + 1 }}</span><strong>{{ stage.name }}</strong><small>{{ statusLabel(statusOf(stage.step_id)) }}</small>
      </button>
    </nav>

    <section v-if="activeStage" class="lf-chain" aria-label="任务链">
      <h4>{{ activeStage.name }} <small>{{ activeTasks.length }} 个任务块</small></h4>
      <template v-for="(task, index) in activeTasks" :key="task.id">
        <button type="button" class="lf-task" :class="{ active: activeTask?.id === task.id }"
          :data-kind="task.kind" @click="selectTask(task.id)">
          <span class="lf-task__index">{{ task.index }}</span>
          <span class="lf-task__body">
            <strong>{{ task.name }}</strong>
            <small>输入：{{ task.inputs.join('、') }}</small>
            <small>产出：{{ task.outputs.join('、') }}</small>
            <em v-if="task.kind === 'conflict'">冲突消解 · {{ activeConflicts.length }} 项（已消解 {{ resolvedConflicts.length }}）</em>
            <em v-else-if="task.kind === 'blue-doc'">产出：蓝方方案doc</em>
            <em v-else-if="task.kind === 'red-doc'">产出：红方方案doc</em>
            <em v-else-if="task.kind === 'conclusions'">{{ conclusions.length }} 条结论可勾选写入蓝方方案 18 章节</em>
          </span>
        </button>
        <div v-if="index < activeTasks.length - 1" class="lf-arrow" aria-hidden="true">↓</div>
      </template>
    </section>

    <section v-if="activeTask" class="lf-detail">
      <div class="lf-detail__head">
        <h4>{{ activeTask.name }}</h4>
        <button type="button" class="lf-btn" @click="openTaskResult(activeTask)">查看节点结果</button>
      </div>
      <dl class="lf-kv">
        <dt>输入</dt>
        <dd><span v-for="item in activeTask.inputs" :key="item" class="lf-tag">{{ item }}</span></dd>
        <dt>产出</dt>
        <dd><span v-for="item in activeTask.outputs" :key="item" class="lf-tag lf-tag--out">{{ item }}</span></dd>
      </dl>

      <section v-if="activeTask.kind === 'conflict'" class="lf-interact">
        <h5>{{ activeTask.kind === 'conflict' && activeTask.stage === 1 ? '需要消解的冲突列表' : '需要消解的方案级别冲突列表' }}</h5>
        <label v-for="item in activeConflicts" :key="item.id" class="lf-choice">
          <input v-model="chosenConflicts" type="checkbox" :value="item.id">
          <span>
            <strong>{{ item.id }} · {{ item.title }}</strong>
            <small>{{ item.level }} · {{ item.parties }} · {{ item.description }}</small>
            <small>建议：{{ item.suggestion }}</small>
          </span>
        </label>
        <div class="lf-actions">
          <button type="button" class="lf-btn lf-btn--primary" :disabled="busy || !chosenConflicts.length"
            @click="resolveConflicts('selected')">按勾选消解（{{ chosenConflicts.length }}）</button>
          <button type="button" class="lf-btn" :disabled="busy" @click="resolveConflicts('auto')">执行自动消解</button>
        </div>
        <p class="lf-hint">已消解 {{ resolvedConflicts.length }} / {{ activeConflicts.length }} 项；自动消解仅处理可自动规则化条目，其余需人工勾选确认。</p>
      </section>

      <section v-if="activeTask.kind === 'conclusions'" class="lf-interact">
        <h5>分析结论 · 客户勾选写入蓝方方案 18 章节</h5>
        <label v-for="item in conclusions" :key="item.id" class="lf-choice">
          <input v-model="chosenConclusions" type="checkbox" :value="item.id">
          <span>
            <strong>第 {{ item.chapter }} 章 · {{ item.chapterTitle }}</strong>
            <small>{{ item.text }}</small>
          </span>
        </label>
        <div class="lf-actions">
          <button type="button" class="lf-btn lf-btn--assessment" :disabled="busy || !chosenConclusions.length"
            @click="writeChapters">写入蓝方方案 18 章节（{{ chosenConclusions.length }}）</button>
          <button type="button" class="lf-btn lf-btn--blue" @click="previewPlan('blue')">预览蓝方方案doc</button>
        </div>
        <p class="lf-hint">已勾选 {{ chosenConclusions.length }} / {{ conclusions.length }} 条结论；写入后可预览并下载 DOC。</p>
      </section>

      <section v-if="presentation" class="lf-blocks">
        <h5>结构化产物（图表 / 图谱 / 表格 / Markdown）</h5>
        <CloudMapPresentationBlocks :presentation="presentation" @entity="showEntity" />
      </section>
      <section v-if="entityDetails" class="lf-blocks" aria-live="polite">
        <h5>{{ entityDetails.label }}</h5>
        <p>{{ entityDetails.description }}</p>
      </section>
    </section>
  </section>
</template>

<style scoped>
.lf-panel { display: grid; align-content: start; gap: 10px; min-width: 0; font-size: 12px; }
.lf-panel :is(h3, h4, h5, p, dl) { margin: 0; }
.lf-head h3 { font-size: 14px; color: var(--color-text-title); }
.lf-head small, .lf-hint, .lf-chain h4 small { color: var(--color-text-secondary); }
.lf-btn {
  font: inherit; font-weight: var(--el-font-weight-primary);
  color: var(--el-button-text-color); background: var(--el-button-bg-color);
  border: 1px solid var(--el-button-border-color); border-radius: var(--el-border-radius-base);
  padding: 5px 8px; cursor: pointer;
}
.lf-btn:hover:not(:disabled) {
  color: var(--el-button-hover-text-color); background: var(--el-button-hover-bg-color);
  border-color: var(--el-button-hover-border-color);
}
.lf-btn:disabled { opacity: .55; cursor: not-allowed; }
.lf-btn--primary,
.lf-btn--blue,
.lf-btn--red,
.lf-btn--assessment {
  --el-button-text-color: var(--el-color-white);
  --el-button-hover-text-color: var(--el-color-white);
  --el-button-active-text-color: var(--el-color-white);
  --el-button-disabled-text-color: var(--el-color-white);
}
.lf-btn--primary,
.lf-btn--blue {
  --el-button-bg-color: #409eff; --el-button-border-color: #409eff;
  --el-button-hover-bg-color: #79bbff; --el-button-hover-border-color: #79bbff;
  --el-button-active-bg-color: #337ecc; --el-button-active-border-color: #337ecc;
  --el-button-disabled-bg-color: #a0cfff; --el-button-disabled-border-color: #a0cfff;
}
.lf-btn--red {
  --el-button-bg-color: #f56c6c; --el-button-border-color: #f56c6c;
  --el-button-hover-bg-color: #f78989; --el-button-hover-border-color: #f78989;
  --el-button-active-bg-color: #dd6161; --el-button-active-border-color: #dd6161;
  --el-button-disabled-bg-color: #fab6b6; --el-button-disabled-border-color: #fab6b6;
}
.lf-btn--assessment {
  --el-button-bg-color: #67c23a; --el-button-border-color: #67c23a;
  --el-button-hover-bg-color: #95d475; --el-button-hover-border-color: #95d475;
  --el-button-active-bg-color: #529b2e; --el-button-active-border-color: #529b2e;
  --el-button-disabled-bg-color: #b3e19d; --el-button-disabled-border-color: #b3e19d;
}
.lf-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.lf-error { color: var(--color-danger); overflow-wrap: anywhere; }
.lf-stages { display: grid; gap: 3px; }
.lf-stages button {
  display: grid; grid-template-columns: 18px 1fr auto; align-items: center; gap: 6px;
  text-align: left; padding: 5px 7px; font: inherit;
  color: var(--color-text-primary); background: var(--color-surface-muted);
  border: 1px solid var(--color-border); border-radius: 5px; cursor: pointer;
}
.lf-stages button.active {
  border-color: var(--stage-color, var(--color-primary));
  background: color-mix(in srgb, var(--stage-color, var(--color-primary)) 12%, var(--color-surface-muted));
}
.lf-stages button.active strong { color: var(--stage-color, var(--color-text-title)); }
.lf-stages button span { color: var(--seq-color-dim); font-weight: 650; }
.lf-stages button.active span { color: var(--stage-color, var(--seq-color-bright)); }
.lf-stages button small { color: var(--color-text-secondary); }
.lf-stages button[data-status="done"] small { color: var(--el-color-success); }
.lf-stages button:is([data-status="running"], [data-status="busy"]) small { color: var(--el-color-primary); }
.lf-stages button:is([data-status="error"], [data-status="partial"]) small { color: var(--el-color-danger); }
.lf-chain { display: grid; justify-items: stretch; border-top: 1px solid var(--color-border); padding-top: 8px; }
.lf-chain h4 { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; margin-bottom: 4px; color: var(--stage-color, var(--color-text-title)); }
.lf-task {
  display: flex; gap: 8px; align-items: flex-start; text-align: left; width: 100%; font: inherit;
  color: var(--color-text-primary); background: var(--color-surface);
  border: 1px solid var(--color-border); border-left: 2px solid var(--stage-color, var(--color-border));
  border-radius: 6px; padding: 6px 8px; cursor: pointer;
}
.lf-task:hover { border-color: var(--stage-color, var(--color-border-strong)); }
.lf-task.active {
  border-color: var(--stage-color, var(--color-primary));
  background: color-mix(in srgb, var(--stage-color, var(--color-primary)) 10%, var(--color-surface));
}
.lf-task__index {
  flex: none; width: 18px; height: 18px; line-height: 16px; text-align: center; border-radius: 50%;
  border: 1px solid var(--seq-color-outline); color: var(--seq-color-dim); font-weight: 650; font-size: 10px;
}
.lf-task.active .lf-task__index { color: var(--stage-color, var(--seq-color-bright)); border-color: var(--stage-color, var(--seq-color)); }
.lf-task__body { display: grid; gap: 2px; min-width: 0; }
.lf-task__body small { color: var(--color-text-secondary); overflow-wrap: anywhere; }
.lf-task__body em { font-style: normal; color: var(--stage-color, var(--color-primary)); font-size: 11px; }
.lf-task[data-kind="conflict"] .lf-task__body em { color: var(--color-warning, #b8791a); }
.lf-arrow { text-align: center; color: var(--stage-color, var(--color-primary)); line-height: 14px; font-weight: 700; }
.lf-detail { display: grid; gap: 8px; border-top: 1px solid var(--color-border); padding-top: 8px; }
.lf-detail__head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.lf-detail__head h4 { overflow-wrap: anywhere; }
.lf-kv { display: grid; grid-template-columns: 42px 1fr; gap: 4px 8px; }
.lf-kv dt { color: var(--color-text-secondary); }
.lf-kv dd { margin: 0; display: flex; flex-wrap: wrap; gap: 4px; }
.lf-tag {
  font-size: 11px; padding: 2px 5px; border-radius: 4px;
  background: var(--color-surface-muted); color: var(--color-text-secondary); overflow-wrap: anywhere;
}
.lf-tag--out { color: var(--stage-color, var(--color-primary)); }
.lf-interact, .lf-blocks { display: grid; gap: 6px; border-top: 1px solid var(--color-border); padding-top: 7px; }
.lf-interact h5 { color: var(--stage-color, var(--color-text-title)); }
.lf-choice input { accent-color: var(--stage-color, var(--color-primary)); }
.lf-choice {
  display: flex; align-items: flex-start; gap: 6px; padding: 5px 6px; border-radius: 5px;
  background: var(--color-surface-muted); cursor: pointer;
}
.lf-choice span { display: grid; gap: 2px; min-width: 0; }
.lf-choice small { color: var(--color-text-secondary); overflow-wrap: anywhere; }
.lf-hint { font-size: 11px; }
</style>
