<script setup lang="ts">
/**
 * 云图分析工作台。
 * Graph 和 Inspector 只展示当前 Run，选择成功后调用服务执行下一阶段。
 */
import { computed, onUnmounted, ref, watch } from "vue";
import { useFullscreenPanel } from "@/composables/useFullscreenPanel";
import ReportRenderer from "@/runtime/ReportRenderer.vue";
import { buildCloudMapAssessmentReport } from "@/cloudmap/cloudMapAssessmentReport";
import { readCloudMapCandidateCard, sortCloudMapCandidateCards, type CloudMapCandidateCard } from "@/cloudmap/cloudMapCandidateView";
import {
  buildCloudMapWorkflowGraph,
  nextWorkflowStage,
  shouldAdvanceAfterSelection,
  type CloudMapGraphNode,
  type CloudMapGraphStage,
} from "@/cloudmap/cloudMapWorkflowGraph";
import {
  createCloudMapWorkflowRun,
  executeCloudMapWorkflowStage,
  listCloudMapWorkflowRuns,
  loadCloudMapWorkflowRun,
  retryCloudMapWorkflowStage,
  selectCloudMapWorkflowCandidate,
  type CloudMapWorkflowArtifact,
  type CloudMapWorkflowBundle,
  type CloudMapWorkflowRun,
} from "@/cloudmap/cloudMapWorkflowClient";
import CloudMapClickPopup from "@/cloudmap/CloudMapClickPopup.vue";
import type { CloudMapAnalysisHandoff, CloudMapAnomalyView } from "@/cloudmap/cloudMapTypes";

const props = defineProps<{
  /** Task A 确认快照。 */
  handoff: CloudMapAnalysisHandoff | null;
  /** 地图当前对准的异常。 */
  focusedAnomalyId?: string | null;
  /** 当前查询结果，供地图页右侧展示选中异常。 */
  anomalies?: readonly CloudMapAnomalyView[];
}>();

const emit = defineEmits<{
  /** 返回异常查询。 */
  back: [];
  /** 在图上点异常快照时，让地图对准该异常。 */
  "focus-anomaly": [anomalyId: string];
}>();

const rootRef = ref<HTMLElement | null>(null);
const { isFullscreen, toggleFullscreen } = useFullscreenPanel(rootRef);
const runs = ref<CloudMapWorkflowRun[]>([]);
const bundle = ref<CloudMapWorkflowBundle | null>(null);
const activeStage = ref<CloudMapGraphStage>("SNAPSHOT");
const view = ref<"graph" | "map" | "report">("graph");
const errorText = ref<string | null>(null);
const busy = ref(false);
const openRaw = ref<string | null>(null);
const openPruned = ref<string[]>([]);
const candidateQuery = ref("");
const scale = ref(1);
/** 流程图拖动后的水平偏移。 */
const panX = ref(0);
/** 流程图拖动后的垂直偏移。 */
const panY = ref(0);
/** 正在拖动流程图。 */
const graphDragging = ref(false);
let mounted = true;
let restoreToken = 0;
let graphDrag: { x: number; y: number; panX: number; panY: number; moved: boolean; stage: CloudMapGraphStage | null } | null = null;

onUnmounted(() => {
  mounted = false;
});

/**
 * 监听确认快照。
 * 回调不返回清理函数。
 * 作用：只刷新可恢复列表，不自动执行工具。
 */
watch(() => props.handoff?.preparationId, () => {
  void refreshRuns();
}, { immediate: true });

/**
 * 监听当前 Run。
 * 回调不返回清理函数。
 * 作用：打开 Run 后聚焦服务端当前阶段。
 */
watch(() => bundle.value?.run.runId, () => {
  const stage = bundle.value?.run.currentStage;
  activeStage.value = isStage(stage) ? stage : "RISK_ASSESSMENT";
  openRaw.value = null;
});

/**
 * 计算当前 Run 的图。
 * 返回节点和边。没有 Run 时为空。
 * 作用：画布只投影这一次分析。
 */
const graph = computed(() => bundle.value ? buildCloudMapWorkflowGraph(bundle.value) : { nodes: [], edges: [] });

/**
 * 计算地图页右侧要展示的异常。
 * 返回与焦点 ID 匹配的记录；没有焦点或列表里没有它时为 null。
 * 作用：地图标记被点中后，右侧用这条记录的已有字段展示详情。
 */
const focusedAnomaly = computed(() => {
  const id = props.focusedAnomalyId;
  if (!id) {
    return null;
  }
  return props.anomalies?.find((item) => item.anomalyId === id) ?? null;
});

/**
 * 计算正在查看的节点。
 * 返回节点摘要或 null。
 * 作用：Inspector 跟随点击。
 */
const activeNode = computed(() => graph.value.nodes.find((node) => node.id === activeStage.value) ?? null);

/**
 * 计算当前阶段的有效产物。
 * 返回 Artifact。
 * 作用：候选和评估卡片。
 */
const activeArtifacts = computed(() => artifactsFor(activeStage.value, "ACTIVE"));

/**
 * 计算当前阶段的失效产物。
 * 返回 Artifact。
 * 作用：历史可查看，但不能当作当前输入。
 */
const historyArtifacts = computed(() => artifactsFor(activeStage.value, "SUPERSEDED"));

/**
 * 计算当前 Run 里仍有效的风险评估产物。
 * 返回最后一条 ACTIVE 的 RISK_ASSESSMENT；没有时为 null。
 * 作用：报告页签只在评估已经生成后出现。
 */
const assessmentArtifact = computed(() => {
  const items = bundle.value?.artifacts.filter((artifact) => artifact.stage === "RISK_ASSESSMENT" && artifact.recordStatus === "ACTIVE") ?? [];
  const latest = items[items.length - 1];
  return latest ? latest : null;
});

/**
 * 计算评估报告文档。
 * 返回可渲染的 ReportDocument，或说明缺少哪些字段。没有评估产物时为 null。
 * 作用：报告页使用业务报告渲染器，不把评估原文当作唯一展示。
 */
const reportResult = computed(() => {
  const artifact = assessmentArtifact.value;
  return artifact ? buildCloudMapAssessmentReport(artifact) : null;
});

/**
 * 监听有效评估产物。
 * 回调不返回清理函数。
 * 作用：当前 Run 没有评估结果时，从报告页回到流程图。
 */
watch(assessmentArtifact, (artifact) => {
  if (!artifact && view.value === "report") {
    view.value = "graph";
  }
});

/**
 * 计算搜索后的有效候选。
 * 返回匹配摘要、详情或 ID 的产物。
 * 作用：候选较多时缩小列表。
 */
/**
 * 计算按 candidateId 排序后的候选卡。
 * 返回匹配搜索词的卡片。搜索为空时返回全部。
 * 作用：列表顺序与 MCP 一致，推荐标记不改变顺序。
 */
const visibleCards = computed(() => {
  const query = candidateQuery.value.trim().toLowerCase();
  const rows = activeArtifacts.value.map((artifact) => ({
    artifact,
    card: readCloudMapCandidateCard(artifact),
  }));
  const matched = query
    ? rows.filter((row) =>
        row.card.summary.toLowerCase().includes(query)
        || row.card.details.toLowerCase().includes(query)
        || (row.card.candidateId ?? "").toLowerCase().includes(query))
    : rows;
  return sortCloudMapCandidateCards(matched.map((row) => ({ ...row, candidateId: row.card.candidateId, artifactId: row.artifact.artifactId })));
});

/**
 * @param stage - 阶段
 * @param status - 记录状态
 */
function artifactsFor(stage: string, status: string): CloudMapWorkflowArtifact[] {
  return bundle.value?.artifacts.filter((artifact) => artifact.stage === stage && artifact.recordStatus === status) ?? [];
}

/**
 * 读取 Run 列表。
 */
async function refreshRuns(): Promise<void> {
  try {
    runs.value = await listCloudMapWorkflowRuns();
  } catch (error) {
    errorText.value = error instanceof Error ? error.message : "无法读取 Workflow";
  }
}

/**
 * 用当前快照创建 Run。同一个 preparationId 不会新建第二个。
 */
async function createRun(): Promise<void> {
  if (!props.handoff || busy.value) {
    return;
  }
  busy.value = true;
  errorText.value = null;
  try {
    const run = await createCloudMapWorkflowRun(props.handoff);
    if (!mounted) {
      return;
    }
    bundle.value = await loadCloudMapWorkflowRun(run.runId);
    await refreshRuns();
  } catch (error) {
    errorText.value = error instanceof Error ? error.message : "创建 Workflow 失败";
  } finally {
    busy.value = false;
  }
}

/**
 * @param runId - 要打开的 Run
 */
async function restore(runId: string): Promise<void> {
  const token = ++restoreToken;
  busy.value = true;
  errorText.value = null;
  try {
    const loaded = await loadCloudMapWorkflowRun(runId);
    if (!mounted || token !== restoreToken) {
      return;
    }
    bundle.value = loaded;
  } catch (error) {
    if (mounted && token === restoreToken) {
      errorText.value = error instanceof Error ? error.message : "恢复 Workflow 失败";
    }
  } finally {
    if (token === restoreToken) {
      busy.value = false;
    }
  }
}

/**
 * @param stage - 要执行的阶段
 * @param retry - 失败重试，不是重复成功执行
 */
async function runStage(stage: CloudMapGraphStage, retry = false): Promise<void> {
  const runId = bundle.value?.run.runId;
  if (!runId || stage === "SNAPSHOT" || busy.value) {
    return;
  }
  busy.value = true;
  errorText.value = null;
  activeStage.value = stage;
  try {
    const loaded = retry
      ? await retryCloudMapWorkflowStage(runId, stage)
      : await executeCloudMapWorkflowStage(runId, stage);
    if (!mounted || bundle.value?.run.runId !== runId) {
      return;
    }
    bundle.value = loaded;
  } catch (error) {
    errorText.value = error instanceof Error ? error.message : "阶段执行失败";
    if (mounted && bundle.value?.run.runId === runId) {
      bundle.value = await loadCloudMapWorkflowRun(runId);
    }
  } finally {
    busy.value = false;
  }
}

/**
 * 保存选择。只有新的选择才执行下一阶段。
 *
 * @param artifact - 当前有效候选
 */
async function choose(artifact: CloudMapWorkflowArtifact): Promise<void> {
  const runId = bundle.value?.run.runId;
  const stage = activeStage.value;
  if (!runId || !artifact.candidateId || busy.value) {
    return;
  }
  const previousSelectionId = bundle.value?.selections.find((item) => item.stage === stage && item.status === "ACTIVE")?.selectionId ?? null;
  busy.value = true;
  errorText.value = null;
  try {
    const loaded = await selectCloudMapWorkflowCandidate(runId, artifact.artifactId);
    if (!mounted || bundle.value?.run.runId !== runId) {
      return;
    }
    bundle.value = loaded;
    const nextSelectionId = loaded.selections.find((item) => item.stage === stage && item.status === "ACTIVE")?.selectionId ?? null;
    const next = nextWorkflowStage(stage);
    if (next && shouldAdvanceAfterSelection(previousSelectionId, nextSelectionId, stage)) {
      activeStage.value = next;
      const advanced = await executeCloudMapWorkflowStage(runId, next);
      if (mounted && bundle.value?.run.runId === runId) {
        bundle.value = advanced;
      }
    }
  } catch (error) {
    errorText.value = error instanceof Error ? error.message : "选择失败";
    if (mounted && bundle.value?.run.runId === runId) {
      bundle.value = await loadCloudMapWorkflowRun(runId);
    }
  } finally {
    busy.value = false;
  }
}

/**
 * @param node - 被点击的节点
 */
function openNode(node: CloudMapGraphNode): void {
  activeStage.value = node.id;
  view.value = "graph";
  if (node.id === "SNAPSHOT") {
    const anomalyId = props.focusedAnomalyId || bundle.value?.run.selectedAnomalyIds[0];
    if (anomalyId) {
      emit("focus-anomaly", anomalyId);
    }
  }
}

/**
 * @param value - 阶段字符串
 */
function isStage(value: string | undefined): value is CloudMapGraphStage {
  return value === "SNAPSHOT" || value === "INTENT_ANALYSIS" || value === "BLUE_PLAN" || value === "RED_PLAN" || value === "RISK_ASSESSMENT";
}

/**
 * @param payload - Artifact 原文
 * @param key - 字段
 */
/**
 * 剪枝候选默认收起全文，仍留在列表里。
 *
 * @param card - 候选卡
 */
function detailsVisible(card: CloudMapCandidateCard): boolean {
  return !card.pruned || openPruned.value.includes(card.artifactId);
}

/**
 * @param artifactId - 剪枝候选
 */
function togglePruned(artifactId: string): void {
  openPruned.value = openPruned.value.includes(artifactId)
    ? openPruned.value.filter((id) => id !== artifactId)
    : [...openPruned.value, artifactId];
}

/**
 * @param stage - 当前阶段
 * @param count - 有效产物数量
 * @param selected - 是否已有当前选择
 */
function stageHint(stage: string, count: number, selected: boolean): string {
  if (count === 0) {
    return "这一步没有候选。空结果是正常返回，不是失败。";
  }
  if (selected) {
    return "";
  }
  if (stage === "INTENT_ANALYSIS") {
    return "请选择一个意图。服务不会自动生成蓝方方案。";
  }
  if (stage === "BLUE_PLAN") {
    return "请选择一个蓝方方案。服务不会自动生成红方方案。";
  }
  if (stage === "RED_PLAN") {
    return "请选择一个红方方案。推荐标记不是已经选中。只有夹具里存在的选择链才能评估。";
  }
  if (stage === "RISK_ASSESSMENT") {
    return "评估已返回。报告由本页根据评估字段生成，MCP 不提供报告文件。";
  }
  return "";
}

/**
 * @param message - 阶段错误原文
 */
function explainStageError(message: string): string {
  if (message.includes("SELECTION_CHAIN_MISMATCH")) {
    return `${message}。蓝方必须属于所选意图，红方必须属于所选蓝方。`;
  }
  if (message.includes("No mock risk assessment")) {
    return `${message}。这条选择链没有评估，不能改显示另一条评估。`;
  }
  return message;
}

/**
 * @param status - 图节点状态
 */
function statusLabel(status: string): string {
  if (status === "PENDING") return "未执行";
  if (status === "RUNNING") return "执行中";
  if (status === "SUCCEEDED") return "已完成";
  if (status === "WAITING_SELECTION") return "待选择";
  if (status === "FAILED") return "失败";
  if (status === "CANCELLED") return "已取消";
  if (status === "SUPERSEDED") return "已失效";
  return status;
}

/**
 * @param summary - 阶段输入说明。多项 ID 用顿号连接。
 */
function inputTokens(summary: string): string[] {
  if (!summary.includes("、")) {
    return [];
  }
  return summary.split("、").map((item) => item.trim()).filter((item) => item.length > 0);
}

function textOf(payload: Record<string, unknown>, key: string): string {
  const value = payload[key];
  return typeof value === "string" ? value : "";
}

/**
 * @param artifactId - 要展开的产物
 */
function toggleRaw(artifactId: string): void {
  openRaw.value = openRaw.value === artifactId ? null : artifactId;
}

/**
 * @param delta - 缩放步进
 */
function zoom(delta: number): void {
  scale.value = Math.min(1.8, Math.max(0.7, scale.value + delta));
}

/**
 * 把流程图缩放和位置恢复到初始视角。
 */
function resetGraphView(): void {
  scale.value = 1;
  panX.value = 0;
  panY.value = 0;
}

/**
 * 在画布上按下后拖动流程图。点在节点上且几乎没移动时仍当作点击。
 *
 * @param event - 指针按下
 */
function onGraphPointerDown(event: PointerEvent): void {
  if (event.button !== 0) {
    return;
  }
  const stageElement = (event.target as HTMLElement).closest("[data-stage]");
  const stageValue = stageElement?.getAttribute("data-stage") ?? undefined;
  graphDrag = {
    x: event.clientX,
    y: event.clientY,
    panX: panX.value,
    panY: panY.value,
    moved: false,
    stage: isStage(stageValue) ? stageValue : null,
  };
  graphDragging.value = true;
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
}

/**
 * @param event - 指针移动
 */
function onGraphPointerMove(event: PointerEvent): void {
  if (!graphDrag) {
    return;
  }
  const dx = event.clientX - graphDrag.x;
  const dy = event.clientY - graphDrag.y;
  if (Math.abs(dx) + Math.abs(dy) <= 4) {
    return;
  }
  graphDrag.moved = true;
  panX.value = graphDrag.panX + dx;
  panY.value = graphDrag.panY + dy;
}

/**
 * @param event - 指针松开
 */
function onGraphPointerUp(event: PointerEvent): void {
  if (!graphDrag) {
    return;
  }
  const pressedStage = graphDrag.stage;
  const dragged = graphDrag.moved;
  graphDrag = null;
  graphDragging.value = false;
  if (!dragged && pressedStage) {
    const node = graph.value.nodes.find((item) => item.id === pressedStage);
    if (node) {
      openNode(node);
    }
  }
  const target = event.currentTarget as HTMLElement;
  if (target.hasPointerCapture(event.pointerId)) {
    target.releasePointerCapture(event.pointerId);
  }
}
</script>

<template>
  <section ref="rootRef" class="bench" :class="{ 'is-fullscreen': isFullscreen }" aria-label="云图分析工作台">
    <header class="bench__bar">
      <div>
        <p class="bench__kicker">分析工作区</p>
        <h2>{{ bundle?.run.currentStage ?? "尚未创建流程" }}</h2>
        <p v-if="bundle">{{ bundle.run.runId }} · {{ bundle.run.status }} · 快照 {{ bundle.run.querySnapshotId }}</p>
      </div>
      <div class="bench__actions">
        <button type="button" @click="emit('back')">返回异常查询</button>
        <label>
          Run
          <select :value="bundle?.run.runId ?? ''" @change="restore(($event.target as HTMLSelectElement).value)">
            <option value="" disabled>选择已有流程</option>
            <option v-for="run in runs" :key="run.runId" :value="run.runId">{{ run.currentStage }} · {{ run.runId.slice(0, 8) }}</option>
          </select>
        </label>
        <div class="bench__tabs" role="tablist" aria-label="分析视图">
          <button type="button" role="tab" :aria-selected="view === 'graph'" :class="{ 'is-on': view === 'graph' }" @click="view = 'graph'">流程</button>
          <button type="button" role="tab" :aria-selected="view === 'map'" :class="{ 'is-on': view === 'map' }" @click="view = 'map'">地图</button>
          <button v-if="assessmentArtifact" type="button" role="tab" :aria-selected="view === 'report'" :class="{ 'is-on': view === 'report' }" @click="view = 'report'">报告</button>
        </div>
        <button v-if="view === 'graph' && bundle" type="button" class="bench__create" :disabled="!props.handoff || busy" @click="createRun">创建流程</button>
        <button type="button" @click="toggleFullscreen">{{ isFullscreen ? "退出全屏" : "全屏" }}</button>
      </div>
    </header>
    <div class="bench__body" :class="{ 'is-report': view === 'report' }">
      <div v-show="view === 'graph'" class="bench__canvas">
        <div class="bench__zoom">
          <button type="button" @click="zoom(-0.1)">缩小</button>
          <button type="button" @click="resetGraphView">适配</button>
          <button type="button" @click="zoom(0.1)">放大</button>
        </div>
        <div
          class="flow__scroll bench__canvas-scroll"
          :class="{ 'is-dragging': graphDragging }"
          @pointerdown="onGraphPointerDown"
          @pointermove="onGraphPointerMove"
          @pointerup="onGraphPointerUp"
          @pointercancel="onGraphPointerUp"
        >
          <div class="bench__graph" :style="{ transform: `translate(${panX}px, ${panY}px) scale(${scale})` }">
            <article
              v-for="(node, index) in graph.nodes"
              :key="node.id"
              class="bench__node"
              :data-stage="node.id"
              :data-status="node.status"
              :class="{ 'is-on': activeStage === node.id }"
              @click="openNode(node)"
            >
              <span>{{ index + 1 }} · <b class="bench__node-status" :data-status="node.status">{{ node.status }}</b></span>
              <strong>{{ node.label }}</strong>
              <small>输入 {{ node.inputSummary }}</small>
              <small>输出 {{ node.outputCount }}<span v-if="node.selectionId"> · 已选 {{ node.selectionId }}</span></small>
            </article>
          </div>
        </div>
      </div>
      <div v-show="view === 'map'" class="bench__canvas">
        <slot name="map" />
      </div>
      <div v-if="assessmentArtifact" v-show="view === 'report'" class="bench__canvas bench__report">
        <p v-if="reportResult && !reportResult.ok" class="bench__error">{{ reportResult.message }}</p>
        <ReportRenderer v-else-if="reportResult && reportResult.ok" :document="reportResult.document" />
      </div>
      <aside v-show="view !== 'report'" class="bench__inspector flow__scroll">
        <template v-if="view === 'map'">
          <header class="bench__stage">
            <div>
              <p class="bench__kicker">地图选中</p>
              <h3>{{ focusedAnomaly?.title ?? "未选择异常" }}</h3>
            </div>
          </header>
          <section v-if="focusedAnomaly" class="bench__block bench__anomaly">
            <CloudMapClickPopup :anomaly="focusedAnomaly" :anomaly-id="focusedAnomaly.anomalyId" />
            <p v-if="focusedAnomaly.observedAt" class="bench__muted">观测 {{ focusedAnomaly.observedAt }}</p>
            <p v-if="focusedAnomaly.scores.deviationScore !== null" class="bench__muted">偏离度 {{ focusedAnomaly.scores.deviationScore }}</p>
            <p v-if="!focusedAnomaly.display.mapRenderable" class="bench__muted">这条记录没有坐标。</p>
          </section>
          <p v-else class="bench__hint">在地图上点一个事件或飞机，这里显示它的详情。</p>
        </template>
        <div v-else-if="!bundle" class="bench__create-empty">
          <p class="bench__kicker">尚未创建流程</p>
          <h3>从已确认的异常开始分析</h3>
          <p class="bench__hint">创建后才会出现意图、蓝方、红方和评估。图只显示这一次 Run。</p>
          <button type="button" class="bench__primary bench__create-hero" :disabled="!props.handoff || busy" @click="createRun">
            {{ busy ? "正在创建" : "创建流程" }}
          </button>
          <p v-if="!props.handoff" class="bench__hint">请先回到异常查询，确认至少一条异常。</p>
          <p v-if="errorText" class="bench__error">{{ errorText }}</p>
        </div>
        <p v-if="view !== 'map' && errorText && bundle" class="bench__error">{{ errorText }}</p>
        <p v-if="view !== 'map' && busy && bundle" class="bench__busy">正在按服务端状态执行，请等待本次请求结束。</p>
        <template v-if="view !== 'map' && activeNode && bundle">
          <header class="bench__stage">
            <div>
              <p class="bench__kicker">当前阶段</p>
              <h3>{{ activeNode.label }}</h3>
            </div>
            <span class="bench__status" :data-status="activeNode.status">{{ statusLabel(activeNode.status) }}</span>
          </header>
          <section class="bench__block">
            <p class="bench__block-label">流程</p>
            <p class="bench__run">{{ bundle.run.runId }}</p>
            <p v-if="activeNode.stepId" class="bench__muted">步骤 {{ activeNode.stepId }}</p>
          </section>
          <section class="bench__block">
            <p class="bench__block-label">输入 {{ inputTokens(activeNode.inputSummary).length || "" }}</p>
            <ul v-if="inputTokens(activeNode.inputSummary).length" class="bench__inputs">
              <li v-for="token in inputTokens(activeNode.inputSummary)" :key="token">{{ token }}</li>
            </ul>
            <p v-else class="bench__input-line">{{ activeNode.inputSummary }}</p>
          </section>
          <p v-if="activeNode.error" class="bench__error bench__block">{{ explainStageError(activeNode.error) }}</p>
          <div class="bench__ops">
            <button
              v-if="activeStage === 'RISK_ASSESSMENT' && assessmentArtifact"
              type="button"
              class="bench__primary"
              @click="view = 'report'"
            >
              查看报告
            </button>
            <button
              v-if="activeStage !== 'SNAPSHOT' && !(activeStage === 'RISK_ASSESSMENT' && assessmentArtifact)"
              type="button"
              class="bench__primary"
              :disabled="busy"
              @click="runStage(activeStage, false)"
            >
              执行
            </button>
            <button v-if="activeNode.status === 'FAILED'" type="button" class="bench__danger" :disabled="busy" @click="runStage(activeStage, true)">重试</button>
          </div>
          <section class="bench__block">
            <p class="bench__block-label">结果</p>
            <p class="bench__result" :data-empty="activeArtifacts.length === 0">
              <strong>{{ activeArtifacts.length }}</strong> 条有效结果
              <span v-if="historyArtifacts.length"> · 失效 {{ historyArtifacts.length }}</span>
            </p>
            <p v-if="stageHint(activeStage, activeArtifacts.length, Boolean(activeNode.selectionId))" class="bench__hint">
              {{ stageHint(activeStage, activeArtifacts.length, Boolean(activeNode.selectionId)) }}
            </p>
            <label v-if="activeArtifacts.length > 1" class="bench__filter">
              筛选候选
              <input v-model="candidateQuery" type="search" />
            </label>
          </section>
          <article
            v-for="row in visibleCards"
            :key="row.artifact.artifactId"
            class="bench__card"
            :class="{ 'is-on': activeNode.selectionId === row.card.candidateId, 'is-pruned': row.card.pruned }"
          >
            <div class="bench__chips">
              <span v-if="row.card.riskLevel" class="bench__chip" :data-risk="row.card.riskLevel">{{ row.card.riskLevel }}</span>
              <span v-if="row.card.confidence !== null" class="bench__chip">置信度 {{ row.card.confidence }}</span>
              <span v-if="row.card.isRecommended === true" class="bench__chip is-recommend">推荐，尚未选择</span>
              <span v-else-if="row.card.isRecommended === false" class="bench__chip">未推荐</span>
              <span v-if="row.card.pruned" class="bench__chip is-pruned">已剪枝，仍保留</span>
              <span v-if="row.card.weaponMismatch" class="bench__chip">装备不匹配</span>
              <span v-if="row.card.mock" class="bench__chip">模拟数据</span>
            </div>
            <h4>{{ row.card.summary }}</h4>
            <p v-if="row.card.candidateId">选择 ID {{ row.card.candidateId }}</p>
            <p v-if="row.card.nodeId">节点 {{ row.card.nodeId }}</p>
            <p v-if="row.card.pruneReason">{{ row.card.pruneReason }}</p>
            <p v-if="row.card.weaponMismatchNotes.length">{{ row.card.weaponMismatchNotes.join("；") }}</p>
            <section v-if="row.card.priorStep" class="bench__prior">
              <p>{{ row.card.priorStep.agent }} · 中间结果，不能选择</p>
              <strong>{{ row.card.priorStep.summary }}</strong>
              <p v-if="row.card.priorStep.confidence !== null">置信度 {{ row.card.priorStep.confidence }}</p>
              <p class="bench__prose">{{ row.card.priorStep.details }}</p>
            </section>
            <p v-if="detailsVisible(row.card) && row.card.details" class="bench__prose">{{ row.card.details }}</p>
            <div class="bench__card-ops">
              <button v-if="row.card.candidateId" type="button" class="bench__primary" :disabled="busy" @click="choose(row.artifact)">
                {{ activeNode.selectionId === row.card.candidateId ? "当前选择" : "选择并继续" }}
              </button>
              <button v-if="row.card.pruned" type="button" @click="togglePruned(row.card.artifactId)">
                {{ detailsVisible(row.card) ? "收起全文" : "展开全文" }}
              </button>
              <button type="button" @click="toggleRaw(row.artifact.artifactId)">{{ openRaw === row.artifact.artifactId ? "收起原始数据" : "原始数据" }}</button>
            </div>
            <pre v-if="openRaw === row.artifact.artifactId">{{ JSON.stringify(row.artifact.payload, null, 2) }}</pre>
          </article>
          <article v-for="artifact in historyArtifacts" :key="artifact.artifactId" class="bench__card is-history">
            <h4>已失效 · {{ textOf(artifact.payload, "summary") || artifact.artifactId }}</h4>
            <p>不能作为当前阶段输入。</p>
          </article>
        </template>
      </aside>
    </div>
  </section>
</template>

<style scoped>
.bench {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
  overflow: hidden;
  background: var(--color-page);
  color: var(--color-text-primary);
}
.bench.is-fullscreen {
  background: var(--color-page);
}
.bench__bar,
.bench__actions,
.bench__ops {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}
.bench__bar {
  justify-content: space-between;
  padding: 10px 12px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
}
.bench__kicker,
.bench p,
.bench small {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: 12px;
}
.bench h2,
.bench h3,
.bench h4 {
  margin: 0;
}
.bench h2 {
  font-size: 18px;
}
.bench__body {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(280px, 0.8fr);
}
.bench__body.is-report {
  grid-template-columns: minmax(0, 1fr);
}
.bench__tabs {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border-radius: 999px;
  background: var(--color-surface-active);
}
.bench__canvas,
.bench__inspector {
  min-height: 0;
  min-width: 0;
}
.bench__canvas {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
  background: var(--color-surface-muted);
}
.bench__canvas :deep(.cloudmap-map) {
  flex: 1 1 auto;
  min-height: 0;
  height: 100%;
}
.bench__canvas-scroll,
.bench__inspector {
  flex: 1 1 auto;
  min-height: 0;
  height: auto;
}
.bench__canvas .bench__canvas-scroll {
  overflow: hidden;
  cursor: grab;
  touch-action: none;
}
.bench__canvas .bench__canvas-scroll.is-dragging {
  cursor: grabbing;
}
.bench__inspector {
  overflow: auto;
}
.bench__report {
  overflow: auto;
  background: var(--color-surface);
}
.bench__report :deep(.report-renderer) {
  max-width: none;
  width: 100%;
  margin: 0;
  padding: 24px 32px 40px;
}
.bench__zoom {
  position: absolute;
  z-index: 1;
  display: flex;
  gap: 4px;
  top: 8px;
  left: 8px;
}
.bench__graph {
  display: flex;
  align-items: center;
  gap: 28px;
  width: max-content;
  padding: 48px 24px;
  transform-origin: 0 0;
}
.bench__node {
  width: 180px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px;
  border: 2px solid #cbd5e1;
  border-radius: 8px;
  background: var(--color-surface);
  cursor: pointer;
  position: relative;
}
.bench__node[data-stage="SNAPSHOT"],
.bench__node[data-stage="INTENT_ANALYSIS"] {
  background: #ecfeff;
  border-color: #22d3ee;
}
.bench__node[data-stage="BLUE_PLAN"] {
  background: #eff6ff;
  border-color: #60a5fa;
}
.bench__node[data-stage="RED_PLAN"] {
  background: #fef2f2;
  border-color: #f87171;
}
.bench__node[data-stage="RISK_ASSESSMENT"] {
  background: #fefce8;
  border-color: #facc15;
}
.bench__node-status[data-status="SUCCEEDED"],
.bench__node-status[data-status="WAITING_SELECTION"] {
  color: #16a34a;
}
.bench__node-status[data-status="PENDING"],
.bench__node-status[data-status="CANCELLED"],
.bench__node-status[data-status="SUPERSEDED"] {
  color: #64748b;
}
.bench__node-status[data-status="RUNNING"] {
  color: #ca8a04;
}
.bench__node-status[data-status="FAILED"] {
  color: #dc2626;
}
.bench__node:not(:last-child)::after {
  content: "";
  position: absolute;
  right: -24px;
  top: 50%;
  width: 20px;
  border-top: 1px solid var(--color-border-strong);
}
.bench__node.is-on {
  box-shadow: 0 0 0 3px rgb(37 99 235 / 28%);
}
.bench__node[data-status="CANCELLED"],
.bench__node[data-status="SUPERSEDED"] {
  opacity: 0.72;
}
.bench__inspector {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  border-left: 1px solid var(--color-border);
  background: var(--color-surface);
}
.bench__stage {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}
.bench__stage h3 {
  font-size: 18px;
  line-height: 26px;
}
.bench__status {
  flex-shrink: 0;
  padding: 3px 8px;
  border-radius: 999px;
  background: var(--color-surface-active);
  color: var(--color-text-secondary);
  font-size: 12px;
  font-weight: 650;
  line-height: 18px;
}
.bench__status[data-status="PENDING"] {
  background: var(--color-surface-active);
  color: var(--color-text-secondary);
}
.bench__status[data-status="RUNNING"] {
  background: var(--color-info-surface);
  color: var(--color-info);
}
.bench__status[data-status="SUCCEEDED"],
.bench__status[data-status="WAITING_SELECTION"] {
  background: var(--color-success-surface);
  color: var(--color-success);
}
.bench__status[data-status="FAILED"] {
  background: var(--color-danger-surface);
  color: var(--color-danger);
}
.bench__status[data-status="CANCELLED"],
.bench__status[data-status="SUPERSEDED"] {
  background: var(--color-warning-surface);
  color: var(--color-warning);
}
.bench__block {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface-muted);
}
.bench .bench__block-label {
  color: var(--color-text-muted);
  font-size: 12px;
  font-weight: 650;
  letter-spacing: 0.04em;
}
.bench .bench__run {
  color: var(--color-text-primary);
  font-size: 12px;
  line-height: 18px;
  word-break: break-all;
}
.bench .bench__muted,
.bench .bench__input-line {
  color: var(--color-text-secondary);
  font-size: 12px;
}
.bench__inputs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.bench__inputs li {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--color-info-surface);
  color: var(--color-info);
  font-size: 12px;
  line-height: 18px;
}
.bench .bench__result {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: 13px;
}
.bench .bench__result strong {
  color: var(--color-text-primary);
  font-size: 20px;
  line-height: 1;
}
.bench .bench__result[data-empty="true"] strong {
  color: var(--color-warning);
}
.bench .bench__hint,
.bench .bench__busy {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: 12px;
  line-height: 18px;
}
.bench__filter {
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: var(--color-text-secondary);
  font-size: 12px;
}
.bench__ops,
.bench__card-ops {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.bench button.bench__primary {
  background: var(--color-primary);
  color: var(--color-text-inverse);
  border-color: transparent;
  font-weight: 650;
}
.bench button.bench__danger {
  background: var(--color-danger-surface);
  color: var(--color-danger);
  border-color: transparent;
}
.bench button.bench__primary:disabled,
.bench button.bench__danger:disabled {
  opacity: 0.5;
}
.bench__create-empty {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
  margin-top: 12px;
  padding: 20px 16px;
  border: 1px dashed var(--color-primary);
  border-radius: 12px;
  background: var(--color-primary-subtle);
}
.bench__create-empty h3 {
  font-size: 18px;
}
.bench button.bench__create-hero {
  min-width: 160px;
  padding: 10px 18px;
  font-size: 15px;
}
.bench__anomaly :deep(h3) {
  font-size: 16px;
}
.bench__anomaly :deep(p) {
  font-size: 13px;
  line-height: 1.5;
}
.bench__card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 8px;
  padding: 10px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
}
.bench__card.is-on {
  border-color: var(--color-primary);
}
.bench__card.is-history {
  opacity: 0.75;
}
.bench__card.is-pruned {
  background: var(--color-surface-muted);
}
.bench__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.bench__chip {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--color-surface-muted);
  color: var(--color-text-secondary);
  font-size: 12px;
  line-height: 18px;
}
.bench__chip[data-risk="HIGH"],
.bench__chip[data-risk="CRITICAL"] {
  background: var(--color-danger-surface);
  color: var(--color-danger);
}
.bench__chip[data-risk="MEDIUM"] {
  background: var(--color-warning-surface);
  color: var(--color-warning);
}
.bench__chip[data-risk="LOW"] {
  background: var(--color-info-surface);
  color: var(--color-info);
}
.bench__chip.is-recommend {
  background: var(--color-primary-subtle);
  color: var(--color-primary);
}
.bench__chip.is-pruned {
  background: var(--color-warning-surface);
  color: var(--color-warning);
}
.bench__prior {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px;
  border-left: 3px solid var(--color-border-strong);
  background: var(--color-surface-muted);
}
.bench__prose {
  white-space: pre-wrap;
  max-height: 180px;
  overflow: auto;
}
.bench button,
.bench select,
.bench input {
  border: 1px solid var(--color-border);
  background: var(--color-surface-muted);
  color: inherit;
  border-radius: 6px;
  padding: 6px 8px;
}
.bench button.is-on {
  border-color: var(--color-primary);
}
.bench .bench__tabs button {
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--color-text-secondary);
  padding: 6px 16px;
  font-size: 13px;
  font-weight: 650;
  line-height: 20px;
}
.bench .bench__tabs button.is-on {
  background: var(--color-surface);
  color: var(--color-primary);
  box-shadow: 0 1px 2px rgb(15 23 42 / 12%);
}
.bench button.bench__create {
  background: var(--color-primary);
  color: var(--color-text-inverse);
  border-color: transparent;
}
.bench .bench__error {
  color: var(--color-danger);
}
.flow__scroll {
  min-height: 0;
  overflow-y: auto;
}
.bench pre {
  margin: 0;
  max-height: 220px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 12px;
}
@media (max-width: 960px) {
  .bench__body {
    grid-template-columns: 1fr;
  }
  .bench__inspector {
    max-height: 45%;
  }
}
</style>
