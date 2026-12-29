<script setup lang="ts">
/**
 * 云图右侧「深度分析」面板。
 * 自动模式调用 SDK runAll，手动模式点一次调 SDK nextStep；
 * 每步的返回信息（输入依赖、输出 key、agent 调用、错误）在此展示。
 */
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import CloudMapSdkMarkdown from "@/cloudmap/CloudMapSdkMarkdown.vue";
import CloudMapLocalFlowPanel from "@/cloudmap/CloudMapLocalFlowPanel.vue";
import type { ReportDocument } from "@/schema/reportSchema";
import type { DemoArtifact } from "@/cloudmap/cloudMapDemo";
import { exerciseBattlefields, type DemoQuerySnapshot } from "@/cloudmap/cloudMapDemoPreparation";
import {
  bindingOf,
  sdkArtifactRef,
  type CloudMapDeepAnalysis,
} from "@/cloudmap/cloudMapDeepAnalysis";
import { buildSdkPlanDocument } from "@/cloudmap/cloudMapSdkPlanDocument";
import {
  buildStepOrchestration,
  highlightStepOrchestration,
  inputCandidatesForStep,
  type StepLike,
} from "@/cloudmap/cloudMapStepOrchestration";

const props = defineProps<{
  deep: CloudMapDeepAnalysis;
  permissions?: string[];
  focusedStepId?: string;
  /** 案例名，作为文书副标题的兜底。 */
  caseName?: string;
  /** 展示分区：step = 步骤与执行控制；analysis = 最终产出与事件。 */
  section?: "step" | "analysis";
  /** 文书模板元信息（可选：新流程无需定义战场和主题）。 */
  query?: DemoQuerySnapshot;
  /** 现有产物，用于文书模板的版本链。 */
  artifacts?: readonly DemoArtifact[];
  /** 左侧异常勾选结果，用于文书上下文。 */
  anomalyIds?: readonly string[];
}>();

const emit = defineEmits<{
  /** 在云图现有文书弹层中预览 SDK 文书；download 为该文书对应的模板下载动作。 */
  preview: [document: ReportDocument];
  /** 在关系图中聚焦某个 SDK 步骤产物。 */
  focus: [ref: string];
  "open-result": [ref: string];
  /** 聚焦某个步骤列（Agent 编排联动中间关系图）。 */
  "focus-step": [stepId: string];
}>();

const {
  boot, bootSource, status, error, busy, handshaking, runId, view, stepResults, presetAnomalies, activePresetId,
  stepDefs, contract, allStepsDone, stepProgress,
  bootstrap, nextStep, runAll, retryStep, cancel, refresh,
} = props.deep;

const selectedStepId = ref<string>("s0");
const localError = ref("");
/** 仅 7310 本地示例启用流程任务面板，7104 完全沿用原有步骤面板。 */
const localFlowDemoEnabled = import.meta.env.VITE_CLOUDMAP_LOCAL_DEMO === "1";

const caseName = computed(() => exerciseBattlefields.find((item) => item.id === activePresetId.value)?.name
  || boot.value?.presets.find((item) => item.id === activePresetId.value)?.case_name
  || props.caseName || "云图深度分析");
const steps = computed(() => view.value.steps);
const selectedStep = computed(() => steps.value.find((item) => item.step_id === selectedStepId.value));
const selectedDef = computed(() => stepDefs.value.find((item) => item.step_id === selectedStepId.value));
const selectedBinding = computed(() => bindingOf(selectedStepId.value));
const selectedResult = computed(() => stepResults.value[selectedStepId.value]);
const outputKeys = computed(() => new Set([
  ...Object.keys(selectedResult.value?.outputs ?? {}),
  ...Object.keys(selectedResult.value?.presentations ?? {}),
]));
const canExecute = computed(() => bootSource.value === "server" && Boolean(runId.value) && !busy.value
  && (!props.permissions || props.permissions.includes("execute")));
const hasDeliverables = computed(() => Boolean(
  view.value.deliverables?.blue_plan
  || view.value.deliverables?.red_plan
));
const progressPercent = computed(() => Math.min(100, Math.round(stepProgress.value.percent * 100)));
const anomalyIds = computed(() => presetAnomalies.value.map((item) => item.id));

watch(() => view.value.currentStep, (stepId) => {
  if (stepId && stepDefs.value.some(step => step.step_id === stepId)) {
    selectedStepId.value = stepId;
  }
});
watch(() => props.focusedStepId, stepId => {
  if (stepId) selectedStepId.value = stepId;
}, { immediate: true });

/** 初始化连接；握手失败时仍可查看交付包样例的 15 步。 */
function connect(): void {
  localError.value = "";
  void bootstrap().catch(() => { /* 错误信息由运行时状态展示 */ });
}

/** 手动模式：推进一步。 */
async function advance(): Promise<void> {
  localError.value = "";
  try { await nextStep(); }
  catch (cause) { localError.value = cause instanceof Error ? cause.message : "执行失败"; }
}

/** 自动模式：跑完全部剩余步骤。 */
async function startAll(): Promise<void> {
  localError.value = "";
  try { await runAll(); }
  catch (cause) { localError.value = cause instanceof Error ? cause.message : "执行失败"; }
}

async function retry(): Promise<void> {
  localError.value = "";
  try { await retryStep(selectedStepId.value); }
  catch (cause) { localError.value = cause instanceof Error ? cause.message : "重试失败"; }
}

async function stop(): Promise<void> {
  localError.value = "";
  try { await cancel(); }
  catch (cause) { localError.value = cause instanceof Error ? cause.message : "停止失败"; }
}

function statusLabel(value: string): string {
  if (value === "done") return "已完成";
  if (value === "running" || value === "busy") return "执行中";
  if (value === "partial") return "部分完成";
  if (value === "error") return "失败";
  if (value === "ready") return "就绪";
  return "待执行";
}

function clip(text: string, length = 240): string {
  const value = String(text ?? "");
  return value.length > length ? `${value.slice(0, length)}…` : value;
}

function documentContext() {
  return {
    runId: runId.value,
    caseName: caseName.value,
    query: props.query,
    artifacts: props.artifacts,
    anomalyIds: props.anomalyIds ?? anomalyIds.value,
  };
}

function previewPlan(kind: "blue" | "red"): void {
  const plan = kind === "blue" ? view.value.deliverables?.blue_plan : view.value.deliverables?.red_plan;
  if (!plan) { localError.value = `${kind === "blue" ? "蓝方" : "红方"}方案尚未产出。`; return; }
  emit("preview", buildSdkPlanDocument({ ...documentContext(), kind, plan }));
}

function focusStep(stepId: string): void {
  selectedStepId.value = stepId;
  const result = stepResults.value[stepId];
  const firstKey = Object.keys(result?.outputs ?? {})[0] ?? Object.keys(result?.presentations ?? {})[0];
  emit("focus", firstKey ? sdkArtifactRef(stepId, firstKey) : sdkArtifactRef(stepId, ""));
}

/** 演示交互：输入选择、审批、Agent 编排（本地态，与 SDK 执行并存）。 */
const chosenInputs = ref<Record<string, string[]>>({});
const approvalNotes = ref<Record<string, string>>({});
const approvals = ref<Record<string, "approved" | "rejected">>({});
const showOrchestration = ref(false);
const orchestrationStepId = ref("");

const stepLikes = computed<StepLike[]>(() => {
  const statusById = new Map(steps.value.map(item => [item.step_id, item.status]));
  return stepDefs.value.map(item => ({
    step_id: item.step_id,
    name: item.name,
    requires: item.requires,
    outputs: item.outputs,
    status: statusById.get(item.step_id),
  }));
});
const orchestration = computed(() => buildStepOrchestration(stepLikes.value));
const activeOrchestrationStepId = computed(() => {
  const ids = orchestration.value.nodes.map(node => node.step_id);
  if (ids.includes(orchestrationStepId.value)) return orchestrationStepId.value;
  if (ids.includes(selectedStepId.value)) return selectedStepId.value;
  return ids[0] ?? "";
});
const orchestrationHighlight = computed(() => highlightStepOrchestration(orchestration.value, activeOrchestrationStepId.value));
const orchNodeWidth = 260;
const orchNodeHeight = 54;
const orchRowGap = 44;
const orchGraph = computed(() => {
  const nodes = orchestration.value.nodes.map((step, index) => ({
    ...step,
    x: 24,
    y: 16 + index * (orchNodeHeight + orchRowGap),
  }));
  const positions = new Map(nodes.map(node => [node.step_id, node]));
  const edges = orchestration.value.edges.flatMap(edge => {
    const from = positions.get(edge.from);
    const to = positions.get(edge.to);
    if (!from || !to) return [];
    const startX = from.x + orchNodeWidth / 2;
    const startY = from.y + orchNodeHeight;
    const endX = to.x + orchNodeWidth / 2;
    const endY = to.y;
    const middle = (startY + endY) / 2;
    return [{
      id: edge.id, from: edge.from, to: edge.to,
      path: `M ${startX} ${startY} C ${startX} ${middle}, ${endX} ${middle}, ${endX} ${endY}`,
    }];
  });
  return {
    nodes, edges,
    width: orchNodeWidth + 48,
    height: nodes.length * (orchNodeHeight + orchRowGap) + 16,
  };
});
const selectedInputCandidates = computed(() => inputCandidatesForStep(stepLikes.value, selectedStepId.value));
const selectedChosenInputs = computed<string[]>({
  get: () => chosenInputs.value[selectedStepId.value] ?? selectedInputCandidates.value.map(item => item.key),
  set: value => { chosenInputs.value[selectedStepId.value] = value; },
});
const selectedApproval = computed(() => approvals.value[selectedStepId.value]);
const selectedApprovalNote = computed<string>({
  get: () => approvalNotes.value[selectedStepId.value] ?? "",
  set: value => { approvalNotes.value[selectedStepId.value] = value; },
});

function pickOrchestrationStep(stepId: string): void {
  orchestrationStepId.value = stepId;
  focusStep(stepId);
  emit("focus-step", stepId);
}
function decideApproval(approve: boolean): void {
  approvals.value[selectedStepId.value] = approve ? "approved" : "rejected";
}
function approvalLabel(value?: "approved" | "rejected"): string {
  return value === "approved" ? "审批通过" : value === "rejected" ? "已驳回" : "待审批";
}
function onKeydown(event: KeyboardEvent): void {
  if (event.key === "Escape" && showOrchestration.value) showOrchestration.value = false;
}
onMounted(() => window.addEventListener("keydown", onKeydown));
onUnmounted(() => window.removeEventListener("keydown", onKeydown));

/** 供工作区顶部「Agent 编排」按钮打开弹框。 */
defineExpose({
  openOrchestration: () => { showOrchestration.value = true; },
});
</script>

<template>
  <CloudMapLocalFlowPanel v-if="localFlowDemoEnabled && section === 'step'" :deep="deep"
    :permissions="permissions" :focused-step-id="focusedStepId" :case-name="caseName"
    :anomaly-ids="anomalyIds" @preview="emit('preview', $event)" @focus="emit('focus', $event)"
    @open-result="emit('open-result', $event)" @focus-step="emit('focus-step', $event)" />
  <section v-else class="da-panel demo-stack" aria-label="深度分析执行面板">
    <header v-if="section !== 'analysis'" class="da-head">
      <div>
        <h3>步骤 · {{ contract.totalSteps }} 步</h3>
        <small>{{ contract.totalSteps }} 步流程 · {{ bootSource === 'server' ? '联调后端' : bootSource === 'sample' ? '样例步骤（不可执行）' : '未连接' }}</small>
      </div>
      <button type="button" class="da-btn" :disabled="busy" @click="connect">
        {{ handshaking ? '握手中…' : bootSource === 'server' ? '重新连接' : '连接 / 握手' }}
      </button>
    </header>
    <header v-else class="da-head"><h3>运行日志 · 最终产出</h3></header>

    <div v-if="section !== 'analysis' && !permissions" class="da-connection" role="status">
      <template v-if="handshaking">
        <strong>正在握手…</strong>
        <span>正在读取联调后端的服务状态与步骤契约。</span>
      </template>
      <template v-else-if="busy">
        <strong>正在调用 Agent</strong>
        <span>正在执行步骤 {{ view.currentStep || selectedStepId }}：{{ selectedStep?.name || selectedDef?.name || view.currentStep }}，请稍候。</span>
      </template>
      <template v-else-if="bootSource === 'server' && boot">
        <strong>SDK 握手成功</strong>
        <span>服务 {{ boot.service || '—' }} · {{ boot.health?.status || '—' }}</span>
        <span>模型 {{ boot.health?.model || '未返回' }} · 连通 {{ boot.health?.llm_connected?.ok === true ? '可用' : boot.health?.llm_connected?.ok === false ? '不可用' : '未返回' }}</span>
        <span>阶段 {{ boot.steps.length }} / {{ contract.totalSteps }} · 契约调用 {{ contract.totalCalls }}</span>
      </template>
      <template v-else-if="bootSource === 'sample'">
        <strong>样例模式</strong>
        <span>未连接联调后端，步骤仅供预览，不可执行。</span>
      </template>
      <template v-else>
        <strong>未连接</strong>
        <span>点击「连接 / 握手」读取 SDK 状态与步骤契约。</span>
      </template>
    </div>

    <p v-if="section !== 'analysis' && error" class="da-note da-note--warn" role="status">{{ error }}</p>
    <p v-if="localError" class="da-note da-note--warn" role="alert">{{ localError }}</p>

    <template v-if="section !== 'analysis'">
    <div class="da-summary">
      <span>状态 {{ statusLabel(status) }}</span>
      <span>进度 {{ stepProgress.done }} / {{ stepProgress.total }} 步</span>
    </div>
    <div class="da-progress" role="progressbar" :aria-valuenow="progressPercent" aria-valuemin="0" aria-valuemax="100">
      <span :style="{ width: progressPercent + '%' }" />
    </div>

    <div class="da-actions" role="group" aria-label="执行操作">
      <button type="button" class="da-btn da-btn--primary" :disabled="!canExecute || allStepsDone" @click="advance">下一步 · {{ view.currentStep || '已完成' }}</button>
      <button type="button" class="da-btn da-btn--primary" :disabled="!canExecute || allStepsDone" @click="startAll">执行全部剩余步骤</button>
      <button type="button" class="da-btn" :disabled="!canExecute" @click="retry">重试本步</button>
      <button v-if="!permissions || permissions.includes('execute')" type="button" class="da-btn"
        :disabled="!view.autoRunning && !busy" @click="stop">请求停止</button>
      <button type="button" class="da-btn" :disabled="!runId" @click="refresh">刷新状态</button>
      <button v-if="allStepsDone && hasDeliverables" type="button" class="da-btn da-btn--primary"
        @click="previewPlan('blue')">查看详细报告</button>
    </div>

    <div class="da-steps" role="list" aria-label="步骤执行状态">
      <button v-for="(step, index) in steps" :key="step.step_id" type="button" role="listitem"
        class="da-step" :class="{ active: selectedStepId === step.step_id, current: view.currentStep === step.step_id }"
        :data-status="step.status" @click="focusStep(step.step_id)">
        <span class="da-step__index">{{ index + 1 }}</span>
        <span class="da-step__body">
          <strong>{{ step.name }}</strong>
          <small>{{ bindingOf(step.step_id).localLabel }} · {{ step.calls }} 调用 · {{ statusLabel(step.status) }}</small>
        </span>
      </button>
      <p v-if="!steps.length" class="da-muted">连接后端后可查看步骤定义。</p>
    </div>

    <section v-if="selectedStep || selectedDef" class="da-detail">
      <h4>{{ selectedStep?.name || selectedDef?.name }} <small>{{ selectedBinding.localLabel }}</small></h4>
      <dl class="da-kv">
        <dt>输入依赖</dt><dd>{{ selectedDef?.requires?.join('、') || '—' }}</dd>
        <dt>现有输入</dt><dd>{{ selectedBinding.inputMapping }}</dd>
        <dt>输出 key</dt><dd>{{ selectedDef?.outputs?.join('、') || '—' }}</dd>
        <dt>现有输出</dt><dd>{{ selectedBinding.outputMapping }}</dd>
        <dt>执行结果</dt><dd>{{ selectedResult ? statusLabel(selectedResult.status) : '尚无返回' }}</dd>
      </dl>
      <template v-if="selectedInputCandidates.length">
        <h5>执行输入选择</h5>
        <label v-for="item in selectedInputCandidates" :key="item.key" class="da-choice">
          <input v-model="selectedChosenInputs" type="checkbox" :value="item.key">
          <span>{{ item.key }} · {{ item.from }}</span>
        </label>
      </template>
      <section class="da-approval">
        <h5>审批 <small>{{ approvalLabel(selectedApproval) }}</small></h5>
        <textarea v-model="selectedApprovalNote" rows="2" placeholder="填写审批说明" class="da-textarea" />
        <div class="da-actions">
          <button type="button" class="da-btn" :class="selectedApproval === 'approved' ? 'da-btn--success' : 'da-btn--success is-plain'" @click="decideApproval(true)">审批通过</button>
          <button type="button" class="da-btn" :class="selectedApproval === 'rejected' ? 'da-btn--danger' : 'da-btn--danger is-plain'" @click="decideApproval(false)">驳回</button>
        </div>
      </section>
      <template v-if="selectedResult">
        <p class="da-muted">耗时 {{ selectedResult.elapsed }}s · 下一阶段 {{ selectedResult.nextStep || '完成' }}</p>
        <p v-if="selectedResult.failed.length || selectedResult.missing.length" class="da-note da-note--warn">
          失败：{{ selectedResult.failed.map((item) => `${item.key} ${item.error}`).join('；') || '无' }}
          缺失：{{ selectedResult.missing.join('、') || '无' }}
        </p>
        <h5 v-if="outputKeys.size">步骤产物</h5>
        <div v-for="key in outputKeys" :key="key" class="da-output">
          <div class="da-output__head">
            <strong>{{ key }}</strong>
            <button type="button" class="da-btn" @click="emit('open-result', sdkArtifactRef(selectedStepId, key))">
              查看节点结果
            </button>
          </div>
          <CloudMapSdkMarkdown v-if="selectedResult.outputs[key]" :source="selectedResult.outputs[key]" />
        </div>
        <template v-if="!permissions">
          <h5>Agent 调用</h5>
          <details v-for="(call, index) in selectedResult.calls" :key="call.key + index" class="da-call">
            <summary>{{ call.code || call.key }} · {{ statusLabel(call.status) }} · {{ call.elapsed || 0 }}s</summary>
            <pre>{{ clip(call.answer || '（无正文）', 700) }}</pre>
          </details>
        </template>
      </template>
    </section>
    </template>

    <template v-else>
    <section v-if="hasDeliverables" class="da-deliverables">
      <h4>最终产出 · 点击预览查看并下载</h4>
      <p class="da-muted">预览采用 ReportDocument 报告模板，支持目录跳转与 DOCX 导出。</p>
      <div v-for="item in [
        ['blue_plan', '蓝方方案', 'blue'],
        ['red_plan', '红方方案', 'red'],
      ] as const" :key="item[0]" class="da-deliverable">
        <strong>{{ item[1] }}</strong>
        <button type="button" class="da-btn"
          :class="localFlowDemoEnabled && item[2] === 'red' ? 'da-btn--danger' : 'da-btn--primary'"
          :disabled="!view.deliverables?.[item[0]]" @click="previewPlan(item[2])">预览</button>
      </div>
    </section>

    <details v-if="!permissions" class="da-events">
      <summary>事件日志（{{ view.events.length }}）</summary>
      <ol>
        <li v-for="(event, index) in view.events.slice(-30).reverse()" :key="index">
          <code>{{ event.type }}</code> · {{ event.step_id || event.key || '' }} · {{ event.status || '' }}
        </li>
      </ol>
    </details>
    </template>
  </section>
  <Teleport to="body">
    <div v-if="showOrchestration && orchGraph.nodes.length" class="da-orch-mask" @click.self="showOrchestration = false">
      <div class="da-orch-dialog" role="dialog" aria-modal="true" aria-label="Agent 编排关系图">
        <header class="da-orch-head">
          <div>
            <h3>Agent 编排</h3>
            <small>点击步骤高亮直接上级、下级与连线</small>
          </div>
          <button type="button" class="da-btn" @click="showOrchestration = false">关闭</button>
        </header>
        <div class="da-orch-scroll">
          <div class="da-orch-canvas" :style="{ width: orchGraph.width + 'px', height: orchGraph.height + 'px' }">
            <svg class="da-orch-lines" :width="orchGraph.width" :height="orchGraph.height" aria-hidden="true">
              <defs>
                <marker id="da-orch-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="#789" /></marker>
                <marker id="da-orch-arrow-active" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="#3b82f6" /></marker>
              </defs>
              <path v-for="edge in orchGraph.edges" :key="edge.id" :d="edge.path"
                :class="{ highlight: orchestrationHighlight.edges.has(edge.id), dim: !orchestrationHighlight.edges.has(edge.id) }"
                :marker-end="orchestrationHighlight.edges.has(edge.id) ? 'url(#da-orch-arrow-active)' : 'url(#da-orch-arrow)'" />
            </svg>
            <button v-for="(step, index) in orchGraph.nodes" :key="step.step_id" type="button" class="da-orch-node"
              :class="{ active: activeOrchestrationStepId === step.step_id, related: orchestrationHighlight.nodes.has(step.step_id) && activeOrchestrationStepId !== step.step_id, dim: !orchestrationHighlight.nodes.has(step.step_id) }"
              :style="{ left: step.x + 'px', top: step.y + 'px', width: orchNodeWidth + 'px', height: orchNodeHeight + 'px' }"
              @click="pickOrchestrationStep(step.step_id)">
              <span class="da-orch-node__index">{{ index + 1 }}</span>
              <span>{{ step.name }}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.da-panel { display: grid; align-content: start; gap: 10px; min-width: 0; font-size: 12px; }
.da-panel :is(h3, h4, h5, p, dl) { margin: 0; }
.da-btn {
  font: inherit; line-height: 1.4; font-weight: var(--el-font-weight-primary);
  color: var(--el-button-text-color); background: var(--el-button-bg-color);
  border: 1px solid var(--el-button-border-color); border-radius: var(--el-border-radius-base);
  padding: 5px 8px; cursor: pointer;
  transition: color .1s, border-color .1s, background-color .1s;
}
.da-btn:hover:not(:disabled) {
  color: var(--el-button-hover-text-color);
  background: var(--el-button-hover-bg-color);
  border-color: var(--el-button-hover-border-color);
}
.da-btn:active:not(:disabled) {
  color: var(--el-button-active-text-color);
  background: var(--el-button-active-bg-color);
  border-color: var(--el-button-active-border-color);
}
.da-btn:disabled {
  color: var(--el-button-disabled-text-color);
  background: var(--el-button-disabled-bg-color);
  border-color: var(--el-button-disabled-border-color);
  cursor: not-allowed;
}
.da-btn--primary {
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
.da-btn--success {
  --el-button-text-color: var(--el-color-white);
  --el-button-bg-color: var(--el-color-success);
  --el-button-border-color: var(--el-color-success);
  --el-button-hover-text-color: var(--el-color-white);
  --el-button-hover-bg-color: var(--el-color-success-light-3);
  --el-button-hover-border-color: var(--el-color-success-light-3);
  --el-button-active-text-color: var(--el-color-white);
  --el-button-active-bg-color: var(--el-color-success-dark-2);
  --el-button-active-border-color: var(--el-color-success-dark-2);
}
.da-btn--success.is-plain {
  --el-button-text-color: var(--el-color-success);
  --el-button-bg-color: var(--el-color-success-light-9);
  --el-button-border-color: var(--el-color-success-light-5);
  --el-button-hover-text-color: var(--el-color-white);
  --el-button-hover-bg-color: var(--el-color-success);
  --el-button-hover-border-color: var(--el-color-success);
}
.da-btn--danger {
  --el-button-text-color: var(--el-color-white);
  --el-button-bg-color: var(--el-color-danger);
  --el-button-border-color: var(--el-color-danger);
  --el-button-hover-text-color: var(--el-color-white);
  --el-button-hover-bg-color: var(--el-color-danger-light-3);
  --el-button-hover-border-color: var(--el-color-danger-light-3);
  --el-button-active-text-color: var(--el-color-white);
  --el-button-active-bg-color: var(--el-color-danger-dark-2);
  --el-button-active-border-color: var(--el-color-danger-dark-2);
}
.da-btn--danger.is-plain {
  --el-button-text-color: var(--el-color-danger);
  --el-button-bg-color: var(--el-color-danger-light-9);
  --el-button-border-color: var(--el-color-danger-light-5);
  --el-button-hover-text-color: var(--el-color-white);
  --el-button-hover-bg-color: var(--el-color-danger);
  --el-button-hover-border-color: var(--el-color-danger);
}
.da-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.da-head small, .da-muted, .da-step small, .da-deliverable small { color: var(--color-text-secondary); }
.da-connection { display: grid; gap: 2px; padding: 6px 8px; border-radius: 5px; background: var(--color-surface-muted); overflow-wrap: anywhere; }
.da-connection strong { color: var(--color-primary); }
.da-connection span { color: var(--color-text-secondary); }
.da-note { padding: 6px 8px; border-radius: 5px; background: var(--color-surface-muted); overflow-wrap: anywhere; }
.da-note--warn { color: var(--color-warning, #b8791a); }
.da-summary { display: flex; flex-wrap: wrap; gap: 4px 12px; }
.da-progress { height: 5px; border-radius: 4px; background: var(--color-surface-muted); overflow: hidden; }
.da-progress span { display: block; height: 100%; background: var(--color-primary); }
.da-setup { display: grid; grid-template-columns: 1fr 64px auto; gap: 6px; align-items: end; }
.da-field { display: grid; gap: 3px; min-width: 0; }
.da-field span { color: var(--color-text-secondary); }
.da-field select, .da-field input {
  min-width: 0; width: 100%; font: inherit; padding: 5px;
  color: var(--color-text-primary); background: var(--color-surface-muted);
  border: 1px solid var(--color-border); border-radius: 5px;
}
.da-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.da-steps { display: grid; align-content: start; gap: 4px; flex: 1 1 auto; min-height: 120px; overflow: auto; }
.da-step {
  display: flex; gap: 8px; align-items: center; text-align: left; width: 100%;
  font: inherit; color: var(--color-text-primary); background: var(--color-surface);
  border: 1px solid var(--color-border); border-radius: 5px; padding: 5px 7px; cursor: pointer;
}
.da-step.active { border-color: var(--color-primary); background: var(--color-surface-active); }
.da-step.current { background: var(--color-surface-muted); }
.da-step__index { width: 20px; text-align: right; color: var(--seq-color-dim); font-weight: 650; }
.da-step:is(.active, .current) .da-step__index,
.da-step:is([data-status="running"], [data-status="busy"]) .da-step__index { color: var(--seq-color-bright); }
.da-step[data-status="done"] small { color: var(--el-color-success); }
.da-step:is([data-status="running"], [data-status="busy"]) small { color: var(--el-color-primary); }
.da-step:is([data-status="error"], [data-status="partial"]) small { color: var(--color-danger); }
.da-step__body { display: grid; min-width: 0; }
.da-detail { border-top: 1px solid var(--color-border); padding-top: 8px; display: grid; gap: 6px; flex: none; }
.da-detail h4 small { color: var(--color-text-secondary); font-weight: normal; }
.da-kv { display: grid; grid-template-columns: 72px 1fr; gap: 3px 8px; }
.da-kv dt { color: var(--color-text-secondary); }
.da-kv dd { margin: 0; overflow-wrap: anywhere; }
.da-output, .da-call { border: 1px solid var(--color-border); border-radius: 5px; padding: 5px 7px; }
.da-output { display: grid; gap: 6px; }
.da-output__head { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; }
.da-output__head strong { min-width: 0; overflow-wrap: anywhere; }
.da-output__head .da-btn { flex: none; }
.da-output .sdk-markdown { padding-top: 6px; border-top: 1px solid var(--color-border); }
.da-output pre, .da-call pre {
  margin: 4px 0 0; max-height: 150px; overflow: auto; white-space: pre-wrap;
  font-size: 11px; color: var(--color-text-secondary); overflow-wrap: anywhere;
}
.da-deliverables { display: grid; gap: 5px; border-top: 1px solid var(--color-border); padding-top: 8px; }
.da-deliverable { display: grid; grid-template-columns: 1fr auto; gap: 5px; align-items: center; }
.da-events { color: var(--color-text-secondary); flex: 1; min-height: 0; display: flex; flex-direction: column; }
.da-events ol { margin: 5px 0 0; padding-left: 18px; flex: 1; min-height: 0; overflow: auto; }
code { font-size: 11px; overflow-wrap: anywhere; }
.da-approval h5, .da-detail h5 { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.da-approval small { color: var(--color-text-secondary); font-weight: 400; }
.da-choice { display: flex; align-items: center; gap: 6px; font-size: 11px; padding: 2px 0; overflow-wrap: anywhere; }
.da-approval { display: grid; gap: 5px; border-top: 1px solid var(--color-border); padding-top: 7px; }
.da-textarea { width: 100%; box-sizing: border-box; font: inherit; font-size: 11px; padding: 5px; color: var(--color-text-primary); background: var(--color-surface-muted); border: 1px solid var(--color-border); border-radius: 5px; resize: vertical; }
.da-orch-mask { position: fixed; inset: 0; z-index: 2100; display: flex; align-items: center; justify-content: center; padding: 24px; background: rgba(2, 6, 23, .72); box-sizing: border-box; }
.da-orch-dialog { width: min(520px, 92vw); height: min(680px, 88vh); display: flex; flex-direction: column; background: var(--color-surface); color: var(--color-text-primary); border: 1px solid var(--color-border-strong); border-radius: 10px; padding: 16px; box-shadow: 0 24px 64px rgba(0, 0, 0, .45); box-sizing: border-box; }
.da-orch-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-bottom: 12px; border-bottom: 1px solid var(--color-border); }
.da-orch-head h3 { font-size: 16px; }
.da-orch-head small { display: block; margin-top: 4px; color: var(--color-text-secondary); font-size: 11px; }
.da-orch-scroll { flex: 1; min-height: 0; overflow: auto; background: var(--color-surface-muted); border-radius: 6px; display: flex; justify-content: center; }
.da-orch-canvas { position: relative; flex: none; }
.da-orch-lines { position: absolute; inset: 0; pointer-events: none; }
.da-orch-lines path { fill: none; stroke: #789; stroke-width: 1.2; }
.da-orch-lines path.highlight { stroke: var(--color-primary); stroke-width: 2.4; }
.da-orch-lines path.dim { opacity: .18; }
.da-orch-node { position: absolute; display: flex; align-items: center; gap: 6px; padding: 4px 8px; text-align: left; font: inherit; font-size: 11px; color: var(--color-text-primary); background: var(--color-surface); border: 1px solid var(--color-border); border-radius: 5px; cursor: pointer; transition: opacity .15s, border-color .15s, box-shadow .15s; }
.da-orch-node span:last-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.da-orch-node__index { color: var(--seq-color-dim); font-weight: 650; flex: none; }
.da-orch-node:is(.active, .related) .da-orch-node__index { color: var(--seq-color-bright); }
.da-orch-node.active { border-color: var(--color-primary); box-shadow: 0 0 0 1px color-mix(in srgb, var(--color-primary) 30%, transparent); }
.da-orch-node.related { border-color: var(--color-primary); }
.da-orch-node.dim { opacity: .28; }
</style>
