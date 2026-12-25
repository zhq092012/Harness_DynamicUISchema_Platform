<script setup lang="ts">
/**
 * 云图工作区：左侧选择案例并新建批次，顶部展示 SDK 15 步流程，
 * 中间关系图按每个阶段的输出逐节点渲染，右侧检查器保留「步骤 / 运行日志 / 节点属性」。
 */
import { computed, nextTick, onMounted, ref, watch } from "vue";
import CloudMapDeepAnalysisPanel from "@/cloudmap/CloudMapDeepAnalysisPanel.vue";
import CloudMapNodePropertyPanel from "@/cloudmap/CloudMapNodePropertyPanel.vue";
import CloudMapSdkSetup from "@/cloudmap/CloudMapSdkSetup.vue";
import ReportRenderer from "@/runtime/ReportRenderer.vue";
import type { ReportDocument } from "@/schema/reportSchema";
import type { DemoObservation } from "@/cloudmap/cloudMapDemo";
import type { CloudMapHandoffPayload } from "../../shared/cloudmapHandoff.ts";
import {
  bindingOf,
  buildSdkGraphArtifacts,
  DEEP_ANALYSIS_STEP_BINDINGS,
  DEEP_ANALYSIS_STEP_ORDER,
  useCloudMapDeepAnalysis,
  type DeepAnalysisGraphArtifact,
} from "@/cloudmap/cloudMapDeepAnalysis";

const props = defineProps<{
  systemLabel?: string;
  permissions?: string[];
  handoff?: CloudMapHandoffPayload | null;
}>();
const deep = useCloudMapDeepAnalysis({ business: Boolean(props.permissions) });
const activeRunId = computed(() => deep.runId.value);
const focusedStepId = ref("");
onMounted(() => { void deep.bootstrap(); });

/** 云图跳转传入的输入异常信息，优先于 SDK 预设案例异常。 */
const handoffAnomalies = computed(() => props.handoff?.anomalies ?? []);
const handoffCreating = ref(false);
const handoffError = ref("");

async function createHandoffRun(): Promise<void> {
  if (handoffCreating.value || !handoffAnomalies.value.length) return;
  handoffCreating.value = true;
  handoffError.value = "";
  try {
    await deep.createAnomalyRun(handoffAnomalies.value, `云图输入异常（${props.handoff?.anomalyIds.length ?? 0} 条）`);
  } catch (cause) {
    handoffError.value = cause instanceof Error ? cause.message : "以云图输入异常创建批次失败";
  } finally {
    handoffCreating.value = false;
  }
}

/** 跳转异常或 SDK 预设案例的异常直接作为本流程的输入，不再依赖战场/主题查询。 */
const sdkObservations = computed<DemoObservation[]>(() => {
  const items = handoffAnomalies.value.length
    ? handoffAnomalies.value.map(item => ({ ...item, kind: "云图异常" }))
    : deep.presetAnomalies.value.map(item => ({ ...item, kind: "预设异常" }));
  return items.map((item, index) => ({
    id: item.id,
    name: item.object || item.desc || `异常 ${index + 1}`,
    type: item.kind,
    regionId: item.source || (item.kind === "云图异常" ? "云图输入" : "预设案例"),
    summary: item.desc || item.id,
    source: item.source || "云图",
    window: item.time,
    equipment: [],
    coordinate: [-32.9 + index * 0.08, 29.8 - index * 0.04],
  }));
});
const candidateIds = computed(() => sdkObservations.value.map((item) => item.id));
/** 左侧异常勾选：作为流程输入的异常选择入口。 */
const selectedAnomalies = ref<string[]>([]);
watch(sdkObservations, list => { selectedAnomalies.value = list.map(item => item.id); }, { immediate: true });

const pane = ref<"step" | "deep" | "node">("step");
const stepPanel = ref<InstanceType<typeof CloudMapDeepAnalysisPanel> | null>(null);
const focused = ref("");
const graphPanel = ref<HTMLElement | null>(null);
const dialog = ref<HTMLDialogElement | null>(null);
const reader = ref<HTMLElement | null>(null);
const report = ref<ReportDocument | null>(null);
const exporting = ref(false);
const exportError = ref("");

const cardWidth = 204;
const columnWidth = 244;
const rowHeight = 124;

/** 顶部流程条：有运行状态时取运行时步骤，否则取 SDK 定义的 15 步。 */
const flowSteps = computed(() => {
  const runtime = deep.view.value.steps;
  const source = runtime.length ? runtime : deep.stepDefs.value;
  return source.map((step, index) => ({
    id: step.step_id, name: step.name,
    status: runtime.length ? step.status ?? "pending" : "pending", index,
  }));
});

function statusLabel(value: string): string {
  if (value === "done") return "已完成";
  if (value === "running" || value === "busy") return "执行中";
  if (value === "partial") return "部分完成";
  if (value === "error") return "失败";
  return "待执行";
}

const stepIds = computed(() => flowSteps.value.length ? flowSteps.value.map(step => step.id) : DEEP_ANALYSIS_STEP_ORDER);
const sdkArtifacts = computed(() => buildSdkGraphArtifacts(deep.stepResults.value, candidateIds.value, stepIds.value));
const byRef = computed(() => new Map<string, DeepAnalysisGraphArtifact>(
  sdkArtifacts.value.map((artifact) => [artifact.ref, artifact])));

/** 当前聚焦节点：SDK 产物或预设异常，供右侧属性面板使用。 */
const focusedNode = computed<DeepAnalysisGraphArtifact | DemoObservation | null>(() =>
  byRef.value.get(focused.value)
  ?? sdkObservations.value.find((item) => item.id === focused.value)
  ?? null);

const graph = computed(() => {
  const batches = [
    sdkObservations.value,
    ...stepIds.value.map((_, index) => sdkArtifacts.value.filter((item) => item.stepIndex === index)),
  ];
  const nodes = batches.flatMap((items, column) => items.map((item, row) => ({
    id: "ref" in item ? item.ref : item.id,
    item, x: column * columnWidth + 16, y: row * rowHeight + 50, column,
  })));
  const positions = new Map(nodes.map((item) => [item.id, item]));
  const edges = nodes.flatMap((target) => {
    if (!("sourceRefs" in target.item)) return [];
    return target.item.sourceRefs.flatMap((sourceRef) => {
      const from = positions.get(sourceRef);
      if (!from) return [];
      const x = from.x + cardWidth;
      const y = from.y + 49;
      const endY = target.y + 49;
      const middle = (x + target.x) / 2;
      return [{
        id: sourceRef + ">" + target.id, source: sourceRef, target: target.id,
        path: `M ${x} ${y} C ${middle} ${y}, ${middle} ${endY}, ${target.x} ${endY}`,
      }];
    });
  });
  return {
    nodes, edges,
    visibleColumns: Math.max(flowSteps.value.length + 1, ...nodes.map((item) => item.column + 1)),
    width: Math.max(flowSteps.value.length + 1, ...nodes.map((item) => item.column + 1)) * columnWidth,
    height: Math.max(1, ...batches.map((items) => items.length)) * rowHeight + 52,
  };
});

const graphLabels = computed(() => ["异常事件", ...stepIds.value.map((stepId) =>
  deep.stepDefs.value.find((item) => item.step_id === stepId)?.name ?? bindingOf(stepId).localLabel)]);
watch(activeRunId, () => {
  focused.value = "";
  focusedStepId.value = "";
  dialog.value?.close();
});

function graphNodeKind(entry: { item: unknown; column: number }): string {
  if (!entry.item || typeof entry.item !== "object") return "anomaly";
  if ("stepIndex" in entry.item && typeof (entry.item as DeepAnalysisGraphArtifact).stepId === "string") {
    const stepId = (entry.item as DeepAnalysisGraphArtifact).stepId;
    const kinds = ["anomaly", "target-profile", "corridor", "plan-analysis", "converge", "blue", "red", "assessment"];
    // 自定义步骤（如本地联调的 5 层轨迹异常流程）按列分配类别色，避免全部落到 anomaly。
    if (!Object.hasOwn(DEEP_ANALYSIS_STEP_BINDINGS, stepId)) {
      return kinds[Math.max(1, Math.min(7, entry.column))];
    }
    const localStage = bindingOf(stepId).localStage;
    return kinds[Math.max(0, Math.min(7, localStage + 1))];
  }
  return "anomaly";
}

/** 图节点标题最多显示 30 个字符，超出以 ... 省略；完整内容由 title 悬浮提示展示。 */
const GRAPH_NODE_TITLE_MAX = 30;
function graphNodeTitle(item: DeepAnalysisGraphArtifact | DemoObservation): string {
  return typeof item.name === "string" ? item.name : "";
}
function graphNodeDisplay(item: DeepAnalysisGraphArtifact | DemoObservation): string {
  const title = graphNodeTitle(item);
  return title.length > GRAPH_NODE_TITLE_MAX ? `${title.slice(0, GRAPH_NODE_TITLE_MAX)}...` : title;
}

const graphRelated = computed(() => {
  const ids = new Set([focused.value]);
  function addSources(id: string) {
    for (const source of byRef.value.get(id)?.sourceRefs ?? []) {
      if (!ids.has(source)) { ids.add(source); addSources(source); }
    }
  }
  addSources(focused.value);
  return ids;
});

async function focus(id: string, scroll = true): Promise<void> {
  focused.value = id;
  if (!scroll) return;
  await nextTick();
  const panel = graphPanel.value;
  const entry = graph.value.nodes.find((item) => item.id === id);
  if (panel && entry && (entry.x < panel.scrollLeft || entry.x + cardWidth > panel.scrollLeft + panel.clientWidth)) {
    panel.scrollTo({ left: Math.max(0, entry.x - 16), behavior: "smooth" });
  }
}

/** 点击节点：聚焦并切换到右侧「节点属性」页。 */
function focusNode(id: string): void {
  void focus(id, false);
  pane.value = "node";
}

/** 步骤面板 Agent 编排联动中间关系图。 */
async function focusStepFromOrchestration(stepId: string): Promise<void> {
  const index = flowSteps.value.findIndex(item => item.id === stepId);
  await focusFlowStep(stepId, Math.max(0, index));
}

/** 分析关系图顶部「Agent 编排」：打开步骤面板的编排弹框。 */
async function openOrchestration(): Promise<void> {
  pane.value = "step";
  await nextTick();
  stepPanel.value?.openOrchestration();
}

/** 顶部流程按钮：切换到步骤页并滚动到对应阶段列。 */
async function focusFlowStep(stepId: string, index: number): Promise<void> {
  pane.value = "step";
  focusedStepId.value = stepId;
  const ref = sdkArtifacts.value.find((item) => item.stepId === stepId)?.ref;
  if (ref) await focus(ref, false);
  await nextTick();
  graphPanel.value?.scrollTo({ left: Math.max(0, (index + 1) * columnWidth - 12), behavior: "smooth" });
}

function previewSdkDocument(value: ReportDocument): void {
  report.value = value;
  exportError.value = "";
  dialog.value?.showModal();
  void nextTick(() => { if (reader.value) reader.value.scrollTop = 0; });
}

function jumpToSection(id: string): void {
  document.getElementById(`section-${id}`)?.scrollIntoView({ block: "start", behavior: "smooth" });
}

async function exportReport(): Promise<void> {
  if (!report.value || exporting.value) return;
  exporting.value = true;
  exportError.value = "";
  try {
    const preview = reader.value?.querySelector<HTMLElement>(".report-renderer");
    if (!preview) throw new Error("报告预览尚未加载完成，请稍后重试。");
    const { downloadPreviewDoc } = await import("@/cloudmap/exportPreviewDoc");
    downloadPreviewDoc(preview, report.value.metadata.title);
  } catch (error) {
    exportError.value = error instanceof Error ? error.message : "文书下载失败";
  } finally {
    exporting.value = false;
  }
}

function closeReport(): void {
  report.value = null;
  exportError.value = "";
}
</script>

<template>
  <main class="cloudmap-workspace cloudmap-demo" aria-label="云图深度分析 · 15 步编排">
    <nav class="demo-steps demo-flow" aria-label="15 步流程">
      <button v-for="step in flowSteps" :key="step.id" type="button" :data-status="step.status"
        :class="{ active: deep.view.value.currentStep === step.id }" @click="focusFlowStep(step.id, step.index)">
        <span>{{ step.index + 1 }}</span><strong>{{ step.name }}</strong><small>{{ statusLabel(step.status) }}</small>
      </button>
    </nav>

    <div class="demo-workbench">
      <aside class="demo-panel demo-basket" aria-label="案例、批次与异常事件">
        <CloudMapSdkSetup :deep="deep" :permissions="permissions" :handoff="handoff"
          :handoff-creating="handoffCreating" :handoff-error="handoffError"
          @create-handoff="createHandoffRun" />
        <section class="demo-stack">
          <h3>{{ handoffAnomalies.length ? '输入异常信息' : '异常事件' }}
            <small v-if="sdkObservations.length">已选 {{ selectedAnomalies.length }} / {{ sdkObservations.length }}</small></h3>
          <p class="demo-muted">{{ sdkObservations.length
            ? (handoffAnomalies.length ? `来自云图跳转的 ${sdkObservations.length} 条输入异常` : `来自所选案例的 ${sdkObservations.length} 条预设异常`)
            : '选择案例并新建批次后显示' }}</p>
          <label v-for="item in sdkObservations" :key="item.id" class="demo-basket-card"
            data-kind="anomaly" :class="{ active: focused === item.id, selected: selectedAnomalies.includes(item.id) }">
            <input v-model="selectedAnomalies" type="checkbox" :value="item.id" @click.stop>
            <button type="button" @click="focusNode(item.id)">
              <strong>{{ item.name }}</strong><small>{{ item.id }} · {{ item.type }}</small>
            </button>
          </label>
        </section>
      </aside>

      <section class="demo-panel demo-graph" aria-label="分析关系图">
        <div class="demo-graph-head">
          <h3>分析关系图</h3>
          <div class="demo-graph-head__actions">
            <button type="button" class="demo-graph-head__orch" @click="openOrchestration">Agent 编排</button>
            <button type="button"
              @click="graphPanel?.scrollTo({ left: 0, top: 0, behavior: 'smooth' })">回到输入</button>
          </div>
        </div>
        <div ref="graphPanel" class="demo-graph-scroll" tabindex="0" aria-label="可滚动的分析图">
          <div class="demo-graph-canvas" :style="{ width: graph.width + 'px', height: graph.height + 'px' }">
            <span v-for="index in graph.visibleColumns - 1" :key="'sep' + index" class="demo-column-separator"
              :style="{ left: index * columnWidth + 'px' }" aria-hidden="true" />
            <strong v-for="(label, index) in graphLabels.slice(0, graph.visibleColumns)" :key="label"
              class="demo-column-label" :style="{ left: index * columnWidth + 16 + 'px' }">{{ label }}</strong>
            <span v-for="index in graph.visibleColumns - 1" :key="'arrow' + index" class="demo-column-arrow"
              :style="{ left: index * columnWidth - 7 + 'px' }" aria-hidden="true">→</span>
            <button v-for="entry in graph.nodes" :key="entry.id" type="button" class="demo-graph-card"
              :class="{ active: focused === entry.id, related: graphRelated.has(entry.id) }"
              :data-kind="graphNodeKind(entry)"
              :style="{ left: entry.x + 'px', top: entry.y + 'px', width: cardWidth + 'px' }"
              :aria-pressed="focused === entry.id" @click="focusNode(entry.id)">
              <small>{{ 'level' in entry.item ? entry.item.level : entry.item.type }}</small>
              <strong :title="graphNodeTitle(entry.item)">{{ graphNodeDisplay(entry.item) }}</strong>
            </button>
          </div>
        </div>
      </section>

      <aside class="demo-panel demo-inspector" aria-label="右侧检查器">
        <div class="demo-tabs demo-inspector-switch" role="group" aria-label="检查器视图">
          <button type="button" data-pane="step" :aria-pressed="pane === 'step'" @click="pane = 'step'">步骤</button>
          <button type="button" data-pane="deep" :aria-pressed="pane === 'deep'" @click="pane = 'deep'">运行日志</button>
          <button type="button" data-pane="node" :aria-pressed="pane === 'node'" @click="pane = 'node'">节点属性</button>
        </div>
        <CloudMapDeepAnalysisPanel v-if="pane === 'step'" ref="stepPanel" section="step" class="demo-inspector-pane" data-pane="step"
          :deep="deep" :permissions="permissions" :focused-step-id="focusedStepId"
          :anomaly-ids="selectedAnomalies"
          @preview="previewSdkDocument" @focus="focus($event, false)" @open-result="focusNode"
          @focus-step="focusStepFromOrchestration" />
        <CloudMapDeepAnalysisPanel v-else-if="pane === 'deep'" section="analysis" class="demo-inspector-pane"
          data-pane="deep" :deep="deep" :permissions="permissions" @preview="previewSdkDocument" @focus="focus($event, false)" />
        <CloudMapNodePropertyPanel v-else class="demo-inspector-pane" data-pane="node" :node="focusedNode"
          :map-replay="deep.presetAnomalies.value.find(item => item.id === focused)?.mapReplay"
          :run-id="activeRunId" :permissions="permissions" />
      </aside>
    </div>

    <dialog ref="dialog" class="demo-dialog" aria-labelledby="demo-document-title" @close="closeReport">
      <template v-if="report">
        <header>
          <div>
            <h2 id="demo-document-title">{{ report.metadata.title }}</h2><small>{{ report.metadata.reportNo }}</small>
          </div>
          <button type="button" class="demo-primary" :disabled="exporting" @click="exportReport">{{ exporting ? '下载中…' : '下载 DOC' }}</button>
          <button type="button" @click="dialog?.close()">关闭</button>
        </header>
        <p v-if="exportError" class="demo-export-error" role="alert">{{ exportError }}</p>
        <div class="demo-reader">
          <nav aria-label="文书目录">
            <button v-for="section in report.sections" :key="section.id" type="button"
              @click="jumpToSection(section.id)">{{ section.title }}</button>
          </nav>
          <div ref="reader" class="demo-reader-body">
            <ReportRenderer :document="report" />
          </div>
        </div>
      </template>
    </dialog>
  </main>
</template>

<style scoped>
.cloudmap-workspace { overflow: hidden; }
.demo-preparation-bar { display: flex; align-items: center; gap: 8px; flex: none; }
.demo-preparation-bar > span { color: var(--color-text-secondary); }
.demo-context-card, .demo-query-state { display: grid; align-content: start; gap: 7px; }
.demo-context-card select { min-width: 0; width: 100%; color: var(--color-text-primary); background: var(--color-surface-muted); border: 1px solid var(--color-border); border-radius: var(--radius-sm); padding: 5px; text-overflow: ellipsis; }
.demo-context-card { padding-block-end: 8px; border-bottom: 1px solid var(--color-border); overflow-wrap: anywhere; }
.demo-context-card small { color: var(--color-text-secondary); }
.demo-context-card button[aria-pressed="true"] { border-color: var(--color-primary); }
.demo-topic-button { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 2px 6px; }
.demo-topic-button small { white-space: nowrap; }
.demo-query-state { padding: 14px; }
.demo-query-state button { justify-self: start; }
.cloudmap-demo {
  --demo-accent: var(--color-primary);
  min-height: 0;
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  color: var(--color-text-primary);
  gap: 9px;
  font-size: 13px;
}

.cloudmap-demo :is(h2, h3, h4, p, dl, ul) {
  margin: 0;
}

.cloudmap-demo button {
  font: inherit;
  color: inherit;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 5px;
  padding: 6px 9px;
  cursor: pointer;
}

.cloudmap-demo :deep(.report-renderer) {
  font-size: 14px;
}

.cloudmap-demo button:hover:not(:disabled),
.cloudmap-demo button.active {
  border-color: var(--demo-accent);
}

.cloudmap-demo button:disabled {
  opacity: 0.5;
  cursor: default;
}

.cloudmap-demo .demo-primary {
  color: #fff;
  background: var(--demo-accent);
  border-color: var(--demo-accent);
  font-weight: 650;
}

.demo-graph-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.demo-steps {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(112px, 1fr);
  gap: 5px;
  overflow-x: auto;
}

.demo-flow button[data-status="done"] span { border-color: var(--color-success, #2e7d32); }
.demo-flow button[data-status="error"] span,
.demo-flow button[data-status="partial"] span { border-color: var(--color-danger, #c62828); }
.demo-flow button[data-status="running"] span { border-color: var(--color-primary); }

.demo-steps button {
  display: grid;
  grid-template-columns: 22px 1fr;
  gap: 3px;
  text-align: left;
  align-items: center;
}

.demo-steps button.active {
  background: color-mix(in srgb, var(--demo-accent) 12%, var(--color-surface));
}

.demo-steps button span {
  grid-row: span 2;
  align-self: start;
  width: 18px;
  height: 18px;
  border: 1px solid var(--color-border-strong);
  border-radius: 50%;
  text-align: center;
  font-size: 11px;
  line-height: 17px;
}

.demo-steps button.active span {
  background: var(--demo-accent);
  border-color: var(--demo-accent);
  color: #fff;
}

.demo-steps button small,
.demo-muted,
.demo-source small {
  color: var(--color-text-secondary);
}

.demo-workbench {
  display: grid;
  grid-template-columns: minmax(220px, 0.75fr) minmax(280px, 2fr) minmax(300px, 1.35fr);
  gap: 6px;
  flex: 1;
  min-height: 0;
}

.demo-panel {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 7px;
  min-width: 0;
  min-height: 0;
  overflow: auto;
}

.demo-panel h3 {
  font-size: 14px;
}

.demo-panel h3 small {
  margin-left: 6px;
  color: var(--color-text-secondary);
  font-size: 11px;
  font-weight: 400;
}

.demo-panel h4 {
  font-size: 12px;
}

.demo-basket,
.demo-inspector {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px;
}

.demo-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  flex: none;
}

.demo-tabs button {
  font-size: 11px;
  padding: 4px 6px;
}

.demo-tabs button[aria-pressed="true"] {
  border-color: var(--demo-accent);
  color: var(--demo-accent);
}

.demo-stack {
  display: flex;
  flex-direction: column;
  flex: none;
  gap: 8px;
  overflow-wrap: anywhere;
}

.demo-inspector-pane {
  flex: 1;
  min-height: 0;
  overflow: auto;
}

.demo-basket-card {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 5px 6px;
  border: 1px solid var(--color-border);
  border-left: 2px solid var(--color-warning, #bd7718);
  border-radius: 5px;
  background: var(--color-surface-muted);
  cursor: pointer;
}

.demo-basket-card>input { flex: none; margin: 4px 0 0; accent-color: var(--color-primary); }
.demo-basket-card>button { flex: 1; min-width: 0; }

.demo-basket-card.active {
  border-color: var(--demo-accent);
}

.demo-basket-card.selected {
  background: var(--color-info-surface);
  border-color: var(--color-primary);
}

.demo-basket-card>button,
button.demo-basket-card {
  text-align: left;
  width: 100%;
}

.demo-basket-card>button {
  border: 0;
  background: transparent;
}

.demo-basket-card strong,
.demo-basket-card small {
  display: block;
}

.demo-basket-card small {
  margin-top: 3px;
  color: var(--color-text-secondary);
}

.demo-basket-card label {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  padding: 0 6px 5px;
}

.demo-graph {
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.demo-graph-head {
  padding: 7px 9px;
  border-bottom: 1px solid var(--color-border);
}

.demo-graph-head__actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.demo-graph-head__orch {
  border-color: var(--color-primary);
  color: var(--color-primary);
}

.demo-graph-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
  background-color: var(--color-surface-muted);
  background-image: radial-gradient(var(--color-border) 0.75px, transparent 0.75px);
  background-size: 15px 15px;
}

.demo-graph-canvas {
  position: relative;
}

.demo-column-label {
  position: absolute;
  top: 16px;
  color: var(--color-text-secondary);
}

.demo-column-separator {
  position: absolute;
  top: 0;
  bottom: 0;
  border-left: 1px dashed color-mix(in srgb, var(--color-border-strong) 70%, var(--color-text-secondary));
  pointer-events: none;
  opacity: .7;
}

.demo-column-arrow {
  position: absolute;
  top: 15px;
  color: var(--color-text-secondary);
  font-size: 13px;
  line-height: 16px;
  pointer-events: none;
}

.cloudmap-demo .demo-graph-card {
  box-sizing: border-box;
  height: 98px;
  padding: 8px 12px;
  position: absolute;
  display: grid;
  gap: 3px;
  align-content: center;
  text-align: left;
  border-inline-start: 3px solid var(--color-border-strong);
  overflow: hidden;
}

.cloudmap-demo .demo-graph-card strong {
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.demo-graph-card small {
  color: var(--color-text-secondary);
  font-size: 11px;
}

.cloudmap-demo .demo-graph-card.related {
  border-inline-start-color: var(--demo-accent);
}

.demo-inspector dl {
  display: grid;
  grid-template-columns: minmax(72px, 1fr) 1.45fr;
  gap: 6px;
  padding: 8px 0;
  border-top: 1px solid var(--color-border);
}

.demo-inspector dt {
  color: var(--color-text-secondary);
}

.demo-inspector dd {
  margin: 0;
}

.demo-inspector details {
  padding: 6px;
  border: 1px solid var(--color-border);
  border-radius: 4px;
}

.demo-inspector summary {
  cursor: pointer;
}

.demo-ref-list {
  list-style: none;
  padding: 0;
  display: grid;
  gap: 6px;
}

.demo-ref-list label {
  display: flex;
  gap: 4px;
  align-items: flex-start;
}

.cloudmap-demo .demo-text-btn {
  text-align: left;
  overflow-wrap: anywhere;
}

.demo-qa,
.demo-source {
  padding-top: 10px;
  border-top: 1px solid var(--color-border);
}

.demo-source small {
  display: block;
  margin: 5px 0;
}

.demo-map {
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.demo-dialog {
  position: fixed;
  inset: 0;
  width: min(1220px, 94vw);
  height: 88vh;
  padding: 0;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  color: var(--color-text-primary);
  background: var(--color-surface);
  overflow: hidden;
}

.demo-dialog[open] {
  display: flex;
  flex-direction: column;
}

.demo-dialog::backdrop {
  background: #0b132785;
}

[data-theme="dark-navy"] .cloudmap-demo {
  --demo-kind-color: var(--color-accent);
  color: var(--color-text-primary);
  accent-color: var(--color-primary);
}

[data-theme="dark-navy"] .cloudmap-demo [data-kind="anomaly"] {
  --demo-kind-color: var(--color-warning);
}

[data-theme="dark-navy"] .cloudmap-demo [data-kind="history"] {
  --demo-kind-color: var(--color-text-muted);
}

[data-theme="dark-navy"] .cloudmap-demo :is([data-kind="plan-analysis"], [data-kind="converge"]) {
  --demo-kind-color: var(--color-analysis);
}

[data-theme="dark-navy"] .cloudmap-demo [data-kind="blue"] {
  --demo-kind-color: var(--color-primary);
}

[data-theme="dark-navy"] .cloudmap-demo [data-kind="red"] {
  --demo-kind-color: var(--color-danger);
}

[data-theme="dark-navy"] .cloudmap-demo [data-kind="assessment"] {
  --demo-kind-color: var(--color-success);
}

[data-theme="dark-navy"] .demo-panel h3 {
  color: var(--color-text-title);
}

[data-theme="dark-navy"] .demo-basket {
  background: var(--color-surface-muted);
}

[data-theme="dark-navy"] .demo-context-card--battlefield {
  --demo-context-color: var(--color-primary);
}

[data-theme="dark-navy"] .demo-context-card--topic {
  --demo-context-color: var(--color-analysis);
}

[data-theme="dark-navy"] .demo-context-card {
  flex-shrink: 0;
  padding: 8px;
  border: 1px solid color-mix(in srgb, var(--demo-context-color) 45%, var(--color-border));
  border-inline-start: 3px solid var(--demo-context-color);
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--demo-context-color) 9%, var(--color-surface-inset));
}

[data-theme="dark-navy"] .demo-context-card h4 {
  color: color-mix(in srgb, var(--demo-context-color) 55%, var(--color-text-title));
}

[data-theme="dark-navy"] .cloudmap-demo .demo-context-card .demo-text-btn {
  padding: 5px 6px;
  font-size: 12px;
}

[data-theme="dark-navy"] .cloudmap-demo .demo-context-card .demo-topic-button[aria-pressed="true"] {
  border-color: var(--demo-context-color);
  background: color-mix(in srgb, var(--demo-context-color) 23%, var(--color-surface-inset));
}

[data-theme="dark-navy"] .demo-context-card .demo-topic-button[aria-pressed="true"] small {
  color: color-mix(in srgb, var(--demo-context-color) 40%, var(--color-text-title));
}

[data-theme="dark-navy"] .demo-inspector,
[data-theme="dark-navy"] .demo-graph-head,
[data-theme="dark-navy"] .demo-graph-card {
  background: var(--color-surface-raised);
}

[data-theme="dark-navy"] .demo-graph-scroll {
  background-color: var(--graph-canvas-bg);
  background-image: radial-gradient(var(--color-border-subtle) 0.75px, transparent 0.75px);
}

[data-theme="dark-navy"] .demo-column-label {
  color: var(--color-accent);
}


[data-theme="dark-navy"] .cloudmap-demo button:not(.demo-primary):is(.active, [aria-pressed="true"]),
[data-theme="dark-navy"] .demo-basket-card.active {
  background: var(--color-surface-active);
  border-color: var(--color-primary);
  color: var(--color-text-primary);
}

[data-theme="dark-navy"] .demo-basket-card:not(.active) {
  background: var(--color-surface-inset);
}

[data-theme="dark-navy"] .demo-inspector [data-pane="step"] {
  --demo-pane-color: var(--color-primary);
}

[data-theme="dark-navy"] .demo-inspector [data-pane="deep"] {
  --demo-pane-color: var(--color-analysis);
}

[data-theme="dark-navy"] .demo-inspector [data-pane="node"] {
  --demo-pane-color: var(--color-accent);
}

[data-theme="dark-navy"] .demo-inspector-switch {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

[data-theme="dark-navy"] .demo-inspector-switch button {
  min-height: 36px;
  min-width: 0;
  padding: 6px 2px;
  background: var(--color-surface-inset);
  border-color: var(--color-border);
  color: var(--color-text-secondary);
  font-weight: 650;
}

[data-theme="dark-navy"] .cloudmap-demo .demo-inspector-switch button:is(:hover, [aria-pressed="true"]) {
  background: color-mix(in srgb, var(--demo-pane-color) 29%, var(--color-surface-inset));
  border-color: var(--demo-pane-color);
  box-shadow: inset 0 2px var(--demo-pane-color);
  color: var(--color-text-title);
}

[data-theme="dark-navy"] .demo-inspector-pane {
  padding: 10px;
  border: 1px solid color-mix(in srgb, var(--demo-pane-color) 48%, var(--color-border));
  border-inline-start: 3px solid var(--demo-pane-color);
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--demo-pane-color) 7%, var(--color-surface-inset));
}

[data-theme="dark-navy"] .cloudmap-demo :is(.demo-graph-card, .demo-basket-card, .demo-output) {
  border-inline-start-width: 1px;
  box-shadow: inset 3px 0 var(--demo-kind-color);
}

[data-theme="dark-navy"] .cloudmap-demo :is(.demo-graph-card, .demo-basket-card, .demo-output):not(.active):hover {
  background: var(--color-surface-hover);
}

[data-theme="dark-navy"] .cloudmap-demo :is(.demo-graph-card, .demo-basket-card) small,
[data-theme="dark-navy"] .cloudmap-demo .demo-kind {
  color: color-mix(in srgb, var(--demo-kind-color) 75%, var(--color-text-primary));
}

[data-theme="dark-navy"] .demo-steps button:not(:disabled) span {
  border-color: var(--demo-kind-color);
  color: color-mix(in srgb, var(--demo-kind-color) 75%, var(--color-text-primary));
}

[data-theme="dark-navy"] .cloudmap-demo .demo-primary,
[data-theme="dark-navy"] .demo-steps button.active span {
  color: var(--color-text-inverse);
}

[data-theme="dark-navy"] .demo-steps button.active span {
  background: var(--demo-kind-color);
  border-color: var(--demo-kind-color);
}

[data-theme="dark-navy"] .cloudmap-demo .demo-primary:hover:not(:disabled) {
  background: var(--color-primary-hover);
}

[data-theme="dark-navy"] .cloudmap-demo :is(button, input, select, textarea, [tabindex]):focus-visible {
  outline: 2px solid var(--color-focus-ring);
}

[data-theme="dark-navy"] .demo-dialog {
  background: var(--color-surface-overlay);
  border-color: var(--color-border-strong);
}

.demo-dialog header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 18px;
  border-bottom: 1px solid var(--color-border);
}

.demo-dialog header>div {
  flex: 1;
}

.demo-dialog h2 {
  font-size: 17px;
}

.demo-reader {
  display: grid;
  grid-template-columns: minmax(155px, 230px) minmax(0, 1fr);
  flex: 1;
  min-height: 0;
}

.demo-reader nav,
.demo-reader-body {
  overflow: auto;
  min-height: 0;
  padding: 12px;
}

.demo-reader nav {
  border-right: 1px solid var(--color-border);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.demo-reader nav button {
  text-align: left;
  flex-shrink: 0;
}

.demo-export-error {
  color: var(--color-danger);
  padding: 8px 16px;
}

@media (max-width: 1050px) {
  .demo-workbench {
    grid-template-columns: 180px minmax(200px, 1fr) 260px;
    overflow: auto;
  }
}

@media (max-width: 660px) {
  .demo-workbench {
    grid-template-columns: minmax(160px, 1fr) minmax(200px, 1.4fr);
    grid-template-rows: 300px auto;
    overflow: auto;
  }

  .demo-inspector {
    grid-column: 1 / -1;
  }

  .demo-reader {
    grid-template-columns: 105px minmax(0, 1fr);
  }
}
</style>
