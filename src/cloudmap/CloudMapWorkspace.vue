<script setup lang="ts">
/**
 * 云图工作区：左侧选择案例并新建批次，顶部展示 SDK 15 步流程，
 * 中间关系图按每个阶段的输出逐节点渲染，右侧检查器保留「步骤 / 运行日志 / 节点属性」。
 */
import { computed, nextTick, onMounted, ref, watch } from "vue";
import CloudMapDeepAnalysisPanel from "@/cloudmap/CloudMapDeepAnalysisPanel.vue";
import CloudMapNodePropertyPanel from "@/cloudmap/CloudMapNodePropertyPanel.vue";
import CloudMapTaskFlowPanel from "@/cloudmap/CloudMapTaskFlowPanel.vue";
import CloudMapSdkSetup from "@/cloudmap/CloudMapSdkSetup.vue";
import BlueActionCard from "@/cloudmap/BlueActionCard.vue";
import IntentTaskCard from "@/cloudmap/IntentTaskCard.vue";
import StageTaskCard from "@/cloudmap/StageTaskCard.vue";
import { blueActionCards, type BlueActionCard as BlueActionCardData } from "@/cloudmap/blueActionCards";
import { intentTaskCards, type IntentTaskCard as IntentTaskCardData } from "@/cloudmap/intentTaskCards";
import { stageTaskCards, type StageTaskCard as StageTaskCardData } from "@/cloudmap/stageTaskCards";
import ReportRenderer from "@/runtime/ReportRenderer.vue";
import type { ReportDocument } from "@/schema/reportSchema";
import type { DemoObservation } from "@/cloudmap/cloudMapDemo";
import { LOCAL_FLOW_STAGE_KINDS, stepAccent } from "@/cloudmap/stepAccent";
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
/** 仅 7310 本地演示启用蓝方/红方/评估报告业务配色，7104 保持原有青色体系。 */
const localFlowDemoEnabled = import.meta.env.VITE_CLOUDMAP_LOCAL_DEMO === "1";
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

const pane = ref<"step" | "deep" | "task-flow" | "node">("step");
const stepPanel = ref<InstanceType<typeof CloudMapDeepAnalysisPanel> | null>(null);
const focused = ref("");
const graphPanel = ref<HTMLElement | null>(null);
const dialog = ref<HTMLDialogElement | null>(null);
const reader = ref<HTMLElement | null>(null);
const report = ref<ReportDocument | null>(null);
const exporting = ref(false);
const exportError = ref("");

const cardWidth = 204;
const cardHeight = 98;
const columnWidth = 244;
const rowHeight = 124;
/** 7310 业务卡片列布局；其余列保持 204×98 / 124 行距不变。 */
const businessCardWidth = 300;
const businessCardHeight = 380;
const businessRowHeight = 440;
const defaultColumnGutter = 40;
const businessColumnGutter = 72;

const businessColumnIndices = computed(() => [
  intentColumnIndex.value, blueActionColumnIndex.value,
  blueFinalColumnIndex.value, redPlanColumnIndex.value, assessColumnIndex.value,
].filter(index => index > 0));
const isBusinessColumn = (column: number) => businessColumnIndices.value.includes(column);
const widthOfColumn = (column: number) => isBusinessColumn(column) ? businessCardWidth : cardWidth;
const heightOfColumn = (column: number) => isBusinessColumn(column) ? businessCardHeight : cardHeight;
const rowHeightOfColumn = (column: number) => isBusinessColumn(column) ? businessRowHeight : rowHeight;
/** 列间空隙：业务卡片列左右加宽，避免卡片压到列分隔虚线。 */
const gutterAfterColumn = (column: number) =>
  isBusinessColumn(column) || isBusinessColumn(column + 1) ? businessColumnGutter : defaultColumnGutter;
/** 每列左边缘 x：仅业务卡片列加宽并让后续列顺移，其余列相对间距仍为 244。 */
function columnX(column: number): number {
  let x = 16;
  for (let index = 0; index < column; index += 1) x += widthOfColumn(index) + gutterAfterColumn(index);
  return x;
}
/** 第 index 列分隔虚线的位置：落在该列与前一列的空隙正中。 */
function separatorX(index: number): number {
  return columnX(index) - gutterAfterColumn(index - 1) / 2;
}
/** 按节点 outputKey 前缀匹配业务卡片 mock 数据。 */
function cardKeyOf(item: DeepAnalysisGraphArtifact | DemoObservation): string | null {
  if (!localFlowDemoEnabled || !("outputKey" in item)) return null;
  return item.outputKey.split(".").slice(0, 2).join(".");
}
function intentCardOf(item: DeepAnalysisGraphArtifact | DemoObservation): IntentTaskCardData | null {
  const key = cardKeyOf(item);
  return key ? intentTaskCards[key] ?? null : null;
}
function blueActionCardOf(item: DeepAnalysisGraphArtifact | DemoObservation): BlueActionCardData | null {
  const key = cardKeyOf(item);
  return key ? blueActionCards[key] ?? null : null;
}
function stageTaskCardOf(item: DeepAnalysisGraphArtifact | DemoObservation): StageTaskCardData | null {
  const key = cardKeyOf(item);
  return key ? stageTaskCards[key] ?? null : null;
}

/** 顶部流程条：有运行状态时取运行时步骤，否则取 SDK 定义的 15 步。 */
const flowSteps = computed(() => {
  const runtime = deep.view.value.steps;
  const source = runtime.length ? runtime : deep.stepDefs.value;
  return source.map((step, index) => ({
    id: step.step_id, name: step.name,
    status: runtime.length ? step.status ?? "pending" : "pending",
    index,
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
/** 业务卡片所在列：按实际命中的节点产物定位，列号 = stepIndex + 1（第 0 列为异常事件）。 */
const intentColumnIndex = computed(() => {
  if (!localFlowDemoEnabled) return -1;
  const matched = sdkArtifacts.value.find(item => intentCardOf(item) !== null);
  return matched ? matched.stepIndex + 1 : -1;
});
const blueActionColumnIndex = computed(() => {
  if (!localFlowDemoEnabled) return -1;
  const matched = sdkArtifacts.value.find(item => blueActionCardOf(item) !== null);
  return matched ? matched.stepIndex + 1 : -1;
});
const blueFinalColumnIndex = computed(() => {
  if (!localFlowDemoEnabled) return -1;
  const matched = sdkArtifacts.value.find(item =>
    cardKeyOf(item)?.startsWith("blue-final.") && stageTaskCardOf(item) !== null);
  return matched ? matched.stepIndex + 1 : -1;
});
const redPlanColumnIndex = computed(() => {
  if (!localFlowDemoEnabled) return -1;
  const matched = sdkArtifacts.value.find(item =>
    cardKeyOf(item)?.startsWith("red.") && stageTaskCardOf(item) !== null);
  return matched ? matched.stepIndex + 1 : -1;
});
const assessColumnIndex = computed(() => {
  if (!localFlowDemoEnabled) return -1;
  const matched = sdkArtifacts.value.find(item =>
    cardKeyOf(item)?.startsWith("assess.") && stageTaskCardOf(item) !== null);
  return matched ? matched.stepIndex + 1 : -1;
});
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
    item, x: columnX(column), y: row * rowHeightOfColumn(column) + 50, column,
  })));
  const positions = new Map(nodes.map((item) => [item.id, item]));
  const edges = nodes.flatMap((target) => {
    if (!("sourceRefs" in target.item)) return [];
    return target.item.sourceRefs.flatMap((sourceRef) => {
      const from = positions.get(sourceRef);
      if (!from) return [];
      const x = from.x + widthOfColumn(from.column);
      const y = from.y + heightOfColumn(from.column) / 2;
      const endY = target.y + heightOfColumn(target.column) / 2;
      const middle = (x + target.x) / 2;
      return [{
        id: sourceRef + ">" + target.id, source: sourceRef, target: target.id,
        path: `M ${x} ${y} C ${middle} ${y}, ${middle} ${endY}, ${target.x} ${endY}`,
      }];
    });
  });
  const visibleColumns = Math.max(flowSteps.value.length + 1, ...nodes.map((item) => item.column + 1));
  const baseWidth = visibleColumns * columnWidth;
  const baseHeight = Math.max(1, ...batches.map((items) => items.length)) * rowHeight + 52;
  const businessColumns = businessColumnIndices.value;
  return {
    nodes, edges, visibleColumns,
    width: businessColumns.length
      ? Math.max(baseWidth, ...nodes.map((item) => item.x + widthOfColumn(item.column) + 16))
      : baseWidth,
    height: businessColumns.length
      ? Math.max(baseHeight, ...businessColumns.map(index =>
          (Math.max(1, batches[index].length) - 1) * businessRowHeight + 50 + businessCardHeight + 24))
      : baseHeight,
  };
});

/** 7310 关系图连线：同列子任务竖向箭头 + 上一阶段末任务到下一阶段首任务的平滑曲线箭头。 */
const flowArrows = computed(() => {
  type Vertical = { id: string; path: string; color: string; marker: string };
  type Cross = Vertical & {
    gradient: string; sx: number; sy: number; tx: number; ty: number; fromColor: string; toColor: string;
  };
  const empty: { markers: Vertical[]; vertical: Vertical[]; cross: Cross[] } = { markers: [], vertical: [], cross: [] };
  if (!localFlowDemoEnabled) return empty;

  const byColumn = new Map<number, typeof graph.value.nodes>();
  for (const entry of graph.value.nodes) {
    if (entry.column < 1) continue;
    const list = byColumn.get(entry.column) ?? [];
    list.push(entry);
    byColumn.set(entry.column, list);
  }
  const columns = [...byColumn.keys()].sort((a, b) => a - b);
  const colorOf = (column: number) => stepAccent(column, stepIds.value[column - 1]);
  const markers = columns.map(column => ({ id: `lf-arrow-${column}`, path: "", color: colorOf(column), marker: "" }));

  const vertical: Vertical[] = [];
  for (const column of columns) {
    const list = [...(byColumn.get(column) ?? [])].sort((a, b) => a.y - b.y);
    if (list.length < 2) continue;
    const x = list[0].x + widthOfColumn(column) / 2;
    for (let index = 0; index < list.length - 1; index += 1) {
      const from = list[index];
      const to = list[index + 1];
      vertical.push({
        id: `v-${from.id}-${to.id}`,
        path: `M ${x} ${from.y + heightOfColumn(column) + 2} L ${x} ${to.y - 4}`,
        color: colorOf(column),
        marker: `lf-arrow-${column}`,
      });
    }
  }

  const cross: Cross[] = [];
  for (let index = 0; index < columns.length - 1; index += 1) {
    const fromColumn = columns[index];
    const toColumn = columns[index + 1];
    if (toColumn !== fromColumn + 1) continue;
    const fromList = [...(byColumn.get(fromColumn) ?? [])].sort((a, b) => a.y - b.y);
    const toList = [...(byColumn.get(toColumn) ?? [])].sort((a, b) => a.y - b.y);
    const from = fromList.at(-1);
    const to = toList[0];
    if (!from || !to) continue;
    // 二阶贝塞尔曲线：起止点均落在两列卡片之间的空隙内（卡片右缘 +2 / 左缘 -2），
    // 控制点位于列间隙中心并向下偏移，形成可见弯曲且不会被任务卡片遮挡。
    const sx = from.x + widthOfColumn(from.column) + 2;
    const sy = from.y + heightOfColumn(from.column) - 8;
    const tx = to.x - 2;
    const ty = to.y + 8;
    const cx = (sx + tx) / 2;
    const cy = (sy + ty) / 2 + (sy - ty) * 0.22;
    const fromColor = colorOf(fromColumn);
    const toColor = colorOf(toColumn);
    cross.push({
      id: `c-${from.id}-${to.id}`,
      path: `M ${sx} ${sy} Q ${cx} ${cy}, ${tx} ${ty}`,
      gradient: `lf-edge-grad-${fromColumn}-${toColumn}`,
      sx, sy, tx, ty, fromColor, toColor,
      color: toColor,
      marker: `lf-arrow-${toColumn}`,
    });
  }
  return { markers, vertical, cross };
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
    // 自定义步骤（如本地联调的 5 流程）按业务分类着色，避免全部落到 anomaly。
    if (!Object.hasOwn(DEEP_ANALYSIS_STEP_BINDINGS, stepId)) {
      if (localFlowDemoEnabled && LOCAL_FLOW_STAGE_KINDS[stepId]) return LOCAL_FLOW_STAGE_KINDS[stepId];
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

/** 点击节点：7310 任务节点聚焦到右侧「任务流程」页，其余节点仍走「节点属性」。 */
function focusNode(id: string): void {
  void focus(id, false);
  pane.value = localFlowDemoEnabled && byRef.value.has(id) ? "task-flow" : "node";
}

/** 任务流程页顶部切换阶段：聚焦该阶段首个任务节点，保持停留在任务流程页。 */
function focusStageInTaskFlow(stepId: string): void {
  const first = sdkArtifacts.value.find(item => item.stepId === stepId);
  if (first) void focus(first.ref, false);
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
  <main class="cloudmap-workspace cloudmap-demo" :class="{ 'local-flow-theme': localFlowDemoEnabled }"
    :aria-label="`云图深度分析 · ${flowSteps.length} 步编排`">
    <nav class="demo-steps demo-flow" :aria-label="`${flowSteps.length} 步流程`">
      <button v-for="step in flowSteps" :key="step.id" type="button" :data-status="step.status"
        :class="{ active: deep.view.value.currentStep === step.id }"
        :style="{ '--step-color': stepAccent(step.index + 1, step.id) }"
        @click="focusFlowStep(step.id, step.index)">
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
              :style="{ left: separatorX(index) + 'px' }" aria-hidden="true" />
            <strong v-for="(label, index) in graphLabels.slice(0, graph.visibleColumns)" :key="label"
              class="demo-column-label"
              :style="{ left: columnX(index) + 'px', '--col-color': stepAccent(index, stepIds[index - 1]) }">{{ label }}</strong>
            <span v-for="index in graph.visibleColumns - 1" :key="'arrow' + index" class="demo-column-arrow"
              :style="{ left: separatorX(index) - 7 + 'px', '--arrow-color': stepAccent(index, stepIds[index - 1]) }"
              aria-hidden="true">→</span>
            <template v-for="entry in graph.nodes" :key="entry.id">
              <BlueActionCard v-if="blueActionCardOf(entry.item)" :card="blueActionCardOf(entry.item)!"
                class="demo-graph-business" :class="{ active: focused === entry.id }"
                :style="{ left: entry.x + 'px', top: entry.y + 'px', width: businessCardWidth + 'px', height: businessCardHeight + 'px' }"
                @click="focusNode(entry.id)" />
              <IntentTaskCard v-else-if="intentCardOf(entry.item)" :card="intentCardOf(entry.item)!"
                class="demo-graph-business" :class="{ active: focused === entry.id }"
                :style="{ left: entry.x + 'px', top: entry.y + 'px', width: businessCardWidth + 'px', height: businessCardHeight + 'px' }"
                @click="focusNode(entry.id)" />
              <StageTaskCard v-else-if="stageTaskCardOf(entry.item)" :card="stageTaskCardOf(entry.item)!"
                class="demo-graph-business" :class="{ active: focused === entry.id }"
                :style="{ left: entry.x + 'px', top: entry.y + 'px', width: businessCardWidth + 'px', height: businessCardHeight + 'px' }"
                @click="focusNode(entry.id)" />
              <button v-else type="button" class="demo-graph-card"
                :class="{ active: focused === entry.id, related: graphRelated.has(entry.id) }"
                :data-kind="graphNodeKind(entry)"
                :style="{ left: entry.x + 'px', top: entry.y + 'px', width: cardWidth + 'px', '--card-color': stepAccent(entry.column, stepIds[entry.column - 1]) }"
                :aria-pressed="focused === entry.id" @click="focusNode(entry.id)">
                <small>{{ 'level' in entry.item ? entry.item.level : entry.item.type }}</small>
                <strong :title="graphNodeTitle(entry.item)">{{ graphNodeDisplay(entry.item) }}</strong>
              </button>
            </template>
            <svg v-if="localFlowDemoEnabled && (flowArrows.vertical.length || flowArrows.cross.length)"
              class="demo-flow-arrows" :width="graph.width" :height="graph.height" aria-hidden="true">
              <defs>
                <marker v-for="item in flowArrows.markers" :id="item.id" :key="item.id"
                  viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                  <path d="M 0 0 L 10 5 L 0 10 z" :fill="item.color" />
                </marker>
                <linearGradient v-for="edge in flowArrows.cross" :id="edge.gradient" :key="edge.gradient"
                  gradientUnits="userSpaceOnUse" :x1="edge.sx" :y1="edge.sy" :x2="edge.tx" :y2="edge.ty">
                  <stop offset="0%" :stop-color="edge.fromColor" />
                  <stop offset="100%" :stop-color="edge.toColor" />
                </linearGradient>
              </defs>
              <path v-for="edge in flowArrows.vertical" :key="edge.id" class="flow-vertical"
                :d="edge.path" :stroke="edge.color" :marker-end="`url(#${edge.marker})`" />
              <path v-for="edge in flowArrows.cross" :key="edge.id" class="flow-cross"
                :d="edge.path" :stroke="`url(#${edge.gradient})`" :marker-end="`url(#${edge.marker})`" />
            </svg>
          </div>
        </div>
      </section>

      <aside class="demo-panel demo-inspector" aria-label="右侧检查器">
        <div class="demo-tabs demo-inspector-switch" :class="{ 'demo-inspector-switch--four': localFlowDemoEnabled }"
          role="group" aria-label="检查器视图">
          <button type="button" data-pane="step" :aria-pressed="pane === 'step'" @click="pane = 'step'">步骤</button>
          <button type="button" data-pane="deep" :aria-pressed="pane === 'deep'" @click="pane = 'deep'">运行日志</button>
          <button v-if="localFlowDemoEnabled" type="button" data-pane="task-flow"
            :aria-pressed="pane === 'task-flow'" @click="pane = 'task-flow'">任务流程</button>
          <button type="button" data-pane="node" :aria-pressed="pane === 'node'" @click="pane = 'node'">节点属性</button>
        </div>
        <CloudMapDeepAnalysisPanel v-if="pane === 'step'" ref="stepPanel" section="step" class="demo-inspector-pane" data-pane="step"
          :deep="deep" :permissions="permissions" :focused-step-id="focusedStepId"
          :anomaly-ids="selectedAnomalies"
          @preview="previewSdkDocument" @focus="focus($event, false)" @open-result="focusNode"
          @focus-step="focusStepFromOrchestration" />
        <CloudMapDeepAnalysisPanel v-else-if="pane === 'deep'" section="analysis" class="demo-inspector-pane"
          data-pane="deep" :deep="deep" :permissions="permissions" @preview="previewSdkDocument" @focus="focus($event, false)" />
        <CloudMapTaskFlowPanel v-else-if="pane === 'task-flow'" class="demo-inspector-pane"
          data-pane="task-flow" :node="focusedNode" :stages="flowSteps" :run-id="activeRunId"
          :permissions="permissions" @select-stage="focusStageInTaskFlow" />
        <CloudMapNodePropertyPanel v-else class="demo-inspector-pane" data-pane="node" :node="focusedNode"
          :map-replay="deep.presetAnomalies.value.find(item => item.id === focused)?.mapReplay"
          :run-id="activeRunId" :permissions="permissions" :hide-content="localFlowDemoEnabled" />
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
  gap: 10px;
  font-size: 13px;
}

.cloudmap-demo :is(h2, h3, h4, p, dl, ul) {
  margin: 0;
}

.cloudmap-demo button {
  font: inherit;
  font-weight: var(--el-font-weight-primary);
  color: var(--el-button-text-color);
  background: var(--el-button-bg-color);
  border: 1px solid var(--el-button-border-color);
  border-radius: var(--el-border-radius-base);
  padding: 6px 9px;
  cursor: pointer;
  transition: color .1s, border-color .1s, background-color .1s;
}

.cloudmap-demo :deep(.report-renderer) {
  font-size: 14px;
}

.cloudmap-demo button:hover:not(:disabled) {
  color: var(--el-button-hover-text-color);
  background: var(--el-button-hover-bg-color);
  border-color: var(--el-button-hover-border-color);
}

.cloudmap-demo button:active:not(:disabled) {
  color: var(--el-button-active-text-color);
  background: var(--el-button-active-bg-color);
  border-color: var(--el-button-active-border-color);
}

.cloudmap-demo button.active {
  border-color: var(--el-button-active-border-color);
}

.cloudmap-demo button:disabled {
  color: var(--el-button-disabled-text-color);
  background: var(--el-button-disabled-bg-color);
  border-color: var(--el-button-disabled-border-color);
  cursor: not-allowed;
}

.cloudmap-demo .demo-primary {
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
  font-weight: var(--el-font-weight-primary);
}

.demo-graph-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

/* 顶部步骤条：细进度导航，只让当前步与异常态带强调色，避免 15 个等权蓝色 chip */
.demo-steps {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(104px, 1fr);
  gap: 0;
  overflow-x: auto;
  border-bottom: 1px solid var(--color-border);
}

.demo-steps button {
  display: grid;
  grid-template-columns: 16px 1fr;
  gap: 6px;
  text-align: left;
  align-items: center;
  padding: 6px 8px 7px;
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  background: transparent;
  color: var(--color-text-muted);
  font-size: 12px;
}

.demo-steps button:hover:not(:disabled) {
  border-color: transparent;
  border-bottom-color: var(--color-border-strong);
  background: var(--color-surface-muted);
  color: var(--color-text-primary);
}

.demo-steps button.active {
  border-color: transparent;
  border-bottom-color: var(--demo-accent);
  background: color-mix(in srgb, var(--demo-accent) 8%, transparent);
  color: var(--color-text-title);
  font-weight: 600;
}

.demo-steps button span {
  grid-row: 1;
  width: 16px;
  height: 16px;
  border: 1px solid var(--seq-color-outline);
  border-radius: 50%;
  text-align: center;
  font-size: 10px;
  line-height: 14px;
  color: var(--seq-color-dim);
}

.demo-steps button:is([data-status="running"], [data-status="busy"]) span {
  color: var(--seq-color-bright);
  border-color: var(--seq-color);
}

.demo-steps button.active span {
  background: var(--seq-color);
  border-color: var(--seq-color);
  color: #08222b;
  font-weight: 700;
}

.demo-steps button small {
  grid-column: 2;
  font-size: 10px;
  color: var(--color-text-muted);
}

.demo-steps button[data-status="done"] small { color: var(--el-color-success); }
.demo-steps button:is([data-status="running"], [data-status="busy"]) small { color: var(--el-color-primary); }
.demo-steps button:is([data-status="error"], [data-status="partial"]) small { color: var(--el-color-danger); }

.demo-muted,
.demo-source small {
  color: var(--color-text-secondary);
}

.demo-workbench {
  display: grid;
  grid-template-columns: minmax(220px, 0.68fr) minmax(300px, 2.2fr) minmax(300px, 1.25fr);
  gap: 10px;
  flex: 1;
  min-height: 0;
}

.demo-panel {
  background: var(--color-surface);
  border: 1px solid var(--color-border-subtle);
  border-radius: 8px;
  min-width: 0;
  min-height: 0;
  overflow: auto;
  box-shadow: var(--shadow-sm);
}

.demo-panel h3 {
  font-size: 14px;
  font-weight: 600;
}

.demo-panel h3 small {
  margin-left: 6px;
  color: var(--color-text-muted);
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
  gap: 12px;
  padding: 12px;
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
  border-color: var(--el-color-primary-light-5);
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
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
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--color-border-subtle);
  border-radius: 6px;
  background: var(--color-surface-muted);
  cursor: pointer;
}

.demo-basket-card>input { flex: none; margin: 3px 0 0; accent-color: var(--demo-accent); }
.demo-basket-card>button { flex: 1; min-width: 0; }

.demo-basket-card.active {
  border-color: var(--demo-accent);
}

.demo-basket-card.selected {
  background: var(--color-surface-active);
  border-color: var(--color-border-selected);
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
  color: var(--color-text-muted);
  font-size: 10.5px;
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
  padding: 9px 12px;
  border-bottom: 1px solid var(--color-border);
}

.demo-graph-head__actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.demo-graph-head__orch {
  border-color: var(--color-border-strong);
  color: var(--color-text-primary);
}

.demo-graph-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
  background-color: var(--color-surface-muted);
}

.demo-graph-canvas {
  position: relative;
}

.demo-column-label {
  position: absolute;
  top: 14px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: .03em;
  color: var(--col-color, var(--color-text-secondary));
}

.demo-column-separator {
  position: absolute;
  top: 0;
  bottom: 0;
  border-left: 1px dashed color-mix(in srgb, var(--color-border-strong) 55%, transparent);
  pointer-events: none;
}

.demo-flow-arrows {
  position: absolute;
  inset: 0;
  z-index: 1;
  overflow: visible;
  pointer-events: none;
}

.demo-flow-arrows path {
  fill: none;
  stroke-width: 2;
  stroke-linecap: round;
}

.demo-flow-arrows .flow-cross {
  stroke-width: 2.2;
}

.demo-column-arrow {
  position: absolute;
  top: 13px;
  color: var(--color-text-muted);
  font-size: 12px;
  line-height: 16px;
  pointer-events: none;
}

.demo-graph-business {
  position: absolute;
  z-index: 2;
}

.cloudmap-demo .demo-graph-card {
  box-sizing: border-box;
  height: 98px;
  padding: 10px 12px;
  position: absolute;
  display: grid;
  gap: 5px;
  align-content: center;
  text-align: left;
  border: 1px solid var(--color-border);
  border-inline-start: 2px solid var(--card-color, var(--color-border-strong));
  border-radius: 6px;
  background: var(--color-surface-raised);
  box-shadow: var(--shadow-sm);
  overflow: hidden;
}

.cloudmap-demo .demo-graph-card strong {
  font-size: 12.5px;
  line-height: 1.45;
  color: var(--color-text-primary);
  overflow-wrap: anywhere;
}

.demo-graph-card small {
  color: var(--card-color, var(--color-text-muted));
  font-size: 10px;
  letter-spacing: .02em;
}

.cloudmap-demo .demo-graph-card.related {
  border-color: var(--color-border-selected);
  border-inline-start-color: var(--card-color, var(--color-border-selected));
  background: var(--color-surface-elevated);
}

.cloudmap-demo .demo-graph-card.active {
  border-color: var(--color-primary);
  border-inline-start-color: var(--card-color, var(--color-primary));
  background: var(--color-surface-active);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--color-primary) 40%, transparent);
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
  --demo-accent: var(--el-color-primary);
  --demo-kind-color: var(--step-accent);
  color: var(--color-text-primary);
  accent-color: var(--demo-accent);
}

[data-theme="dark-navy"] .cloudmap-demo [data-kind="anomaly"] {
  --demo-kind-color: var(--anomaly-accent);
}

[data-theme="dark-navy"] .cloudmap-demo [data-kind="history"] {
  --demo-kind-color: var(--color-text-muted);
}

[data-theme="dark-navy"] .cloudmap-demo :is([data-kind="plan-analysis"], [data-kind="converge"], [data-kind="assessment"]) {
  --demo-kind-color: var(--step-accent);
}

[data-theme="dark-navy"] .cloudmap-demo [data-kind="blue"] {
  --demo-kind-color: var(--color-primary);
}

[data-theme="dark-navy"] .cloudmap-demo [data-kind="red"] {
  --demo-kind-color: var(--color-danger);
}

[data-theme="dark-navy"] .demo-panel h3 {
  color: var(--color-text-title);
}

[data-theme="dark-navy"] .demo-basket {
  background: var(--color-surface-muted);
}

[data-theme="dark-navy"] .demo-context-card--battlefield,
[data-theme="dark-navy"] .demo-context-card--topic {
  --demo-context-color: var(--step-accent);
}

[data-theme="dark-navy"] .demo-context-card {
  flex-shrink: 0;
  padding: 10px;
  border: 1px solid var(--color-border-subtle);
  border-inline-start: 1px solid var(--color-border-subtle);
  border-radius: 6px;
  background: var(--color-surface-inset);
}

[data-theme="dark-navy"] .demo-context-card h4 {
  color: var(--color-text-title);
}

[data-theme="dark-navy"] .cloudmap-demo .demo-context-card .demo-text-btn {
  padding: 5px 6px;
  font-size: 12px;
}

[data-theme="dark-navy"] .cloudmap-demo .demo-context-card .demo-topic-button[aria-pressed="true"] {
  border-color: var(--color-border-selected);
  background: var(--color-surface-active);
}

[data-theme="dark-navy"] .demo-context-card .demo-topic-button[aria-pressed="true"] small {
  color: var(--color-text-secondary);
}

[data-theme="dark-navy"] .demo-inspector,
[data-theme="dark-navy"] .demo-graph-head {
  background: var(--color-surface);
}

[data-theme="dark-navy"] .demo-graph-scroll {
  background-color: var(--color-surface-muted);
  background-image: none;
}

[data-theme="dark-navy"] .demo-column-label {
  color: var(--col-color, var(--color-text-secondary));
}

[data-theme="dark-navy"] .cloudmap-demo .demo-tabs button[aria-pressed="true"] {
  background: var(--el-color-primary-light-9);
  border-color: var(--el-color-primary-light-5);
  color: var(--el-color-primary);
}

[data-theme="dark-navy"] .cloudmap-demo :is(.demo-context-card .demo-topic-button)[aria-pressed="true"],
[data-theme="dark-navy"] .demo-basket-card.active {
  background: var(--color-surface-active);
  border-color: var(--color-border-selected);
  color: var(--color-text-primary);
}

[data-theme="dark-navy"] .demo-basket-card:not(.active) {
  background: var(--color-surface-inset);
  border-color: var(--color-border-subtle);
}

[data-theme="dark-navy"] .demo-basket-card.selected:not(.active) {
  background: var(--color-surface-active);
  border-color: var(--color-border-selected);
}

[data-theme="dark-navy"] .demo-inspector [data-pane="step"] {
  --demo-pane-color: var(--demo-accent);
}

[data-theme="dark-navy"] .demo-inspector [data-pane="deep"] {
  --demo-pane-color: var(--demo-accent);
}

[data-theme="dark-navy"] .demo-inspector [data-pane="node"] {
  --demo-pane-color: var(--demo-accent);
}

[data-theme="dark-navy"] .demo-inspector [data-pane="task-flow"] {
  --demo-pane-color: var(--demo-accent);
}

[data-theme="dark-navy"] .demo-inspector-switch {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  border-bottom: 1px solid var(--color-border);
}

[data-theme="dark-navy"] .demo-inspector-switch--four {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}

[data-theme="dark-navy"] .demo-inspector-switch button {
  min-height: 34px;
  min-width: 0;
  padding: 6px 2px;
  background: transparent;
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  color: var(--color-text-muted);
  font-weight: 500;
}

[data-theme="dark-navy"] .cloudmap-demo .demo-inspector-switch button:is(:hover, [aria-pressed="true"]) {
  background: transparent;
  border-color: transparent;
  border-bottom-color: var(--el-color-primary);
  box-shadow: none;
  color: var(--el-color-primary);
}

[data-theme="dark-navy"] .demo-inspector-pane {
  padding: 12px;
  border: 1px solid var(--color-border-subtle);
  border-inline-start: 1px solid var(--color-border-subtle);
  border-radius: 6px;
  background: var(--color-surface-inset);
}

[data-theme="dark-navy"] .cloudmap-demo :is(.demo-graph-card, .demo-basket-card, .demo-output):not(.active):hover {
  background: var(--color-surface-hover);
}

[data-theme="dark-navy"] .demo-graph-card small {
  color: var(--card-color, var(--color-text-muted));
}

[data-theme="dark-navy"] .demo-basket-card small {
  color: var(--anomaly-accent);
}

[data-theme="dark-navy"] .cloudmap-demo .demo-kind {
  color: var(--color-text-muted);
}

[data-theme="dark-navy"] .demo-steps button,
[data-theme="dark-navy"] .demo-steps button.active {
  background: transparent;
  border-color: transparent;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  color: var(--color-text-muted);
  font-weight: 400;
}

[data-theme="dark-navy"] .demo-steps button:hover:not(:disabled) {
  background: var(--color-surface-muted);
  border-bottom-color: var(--color-border-strong);
  color: var(--color-text-primary);
}

[data-theme="dark-navy"] .demo-steps button.active {
  background: var(--el-color-primary-light-9);
  border-bottom-color: var(--el-color-primary);
  color: var(--el-color-primary);
  font-weight: 600;
}

[data-theme="dark-navy"] .demo-steps button.active span {
  background: var(--seq-color);
  border-color: var(--seq-color);
  color: #08222b;
  font-weight: 700;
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

/* 7310 本地演示：蓝方 #409EFF / 红方 #F56C6C / 评估报告 #67C23A 分类配色，不影响 7104 */
.cloudmap-demo.local-flow-theme .demo-steps button.active {
  border-bottom-color: var(--step-color, var(--demo-accent));
  background: color-mix(in srgb, var(--step-color, var(--demo-accent)) 10%, transparent);
  color: var(--step-color, var(--color-text-title));
}

.cloudmap-demo.local-flow-theme .demo-steps button.active span {
  background: var(--step-color, var(--seq-color));
  border-color: var(--step-color, var(--seq-color));
  color: #08222b;
}

.cloudmap-demo.local-flow-theme .demo-column-arrow {
  color: var(--arrow-color, var(--color-text-muted));
}

.cloudmap-demo.local-flow-theme .demo-graph-card {
  background: color-mix(in srgb, var(--card-color, var(--color-primary)) 6%, var(--color-surface-raised));
}

.cloudmap-demo.local-flow-theme .demo-graph-card.related {
  border-color: var(--card-color, var(--color-border-selected));
  border-inline-start-color: var(--card-color, var(--color-border-selected));
}

.cloudmap-demo.local-flow-theme .demo-graph-card.active {
  border-color: var(--card-color, var(--color-primary));
  border-inline-start-color: var(--card-color, var(--color-primary));
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--card-color, var(--color-primary)) 45%, transparent);
}

[data-theme="dark-navy"] .cloudmap-demo.local-flow-theme [data-kind="blue"] {
  --demo-kind-color: #409eff;
}

[data-theme="dark-navy"] .cloudmap-demo.local-flow-theme [data-kind="red"] {
  --demo-kind-color: #f56c6c;
}

[data-theme="dark-navy"] .cloudmap-demo.local-flow-theme [data-kind="assessment"] {
  --demo-kind-color: #67c23a;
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
