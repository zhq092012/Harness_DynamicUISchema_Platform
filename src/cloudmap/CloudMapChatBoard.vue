<script setup lang="ts">
/**
 * 云图主区：顶部六步引导 + 分析结果关系图 + 坐标地图。
 * 数据全部来自 Harness Agent 问答，不调用 MCP。
 */
import { computed, onUnmounted, ref, watch } from "vue";
import CloudMapMapView from "@/cloudmap/CloudMapMapView.vue";
import {
  ANALYSIS_NODE_W,
  buildCloudMapAnalysisGraph,
  buildAnalysisEdgePath,
  collectAnalysisGraphHighlightToRoot,
  resolveAnalysisEdgeAnchors,
  type CloudMapAnalysisGraphNode,
} from "@/cloudmap/cloudMapAnalysisGraph";
import {
  buildCloudMapChatGraph,
  canExecuteCloudMapStage,
  inferCloudMapChatStageId,
  type CloudMapChatStageId,
} from "@/cloudmap/cloudMapChatGraph";
import { buildCloudMapChatAssessmentReportForItem } from "@/cloudmap/cloudMapChatAssessmentReport";
import ReportRenderer from "@/runtime/ReportRenderer.vue";
import type { ReportDocument } from "@/schema/reportSchema";
import { readCoordinatePairs } from "@/cloudmap/cloudMapTurnAdapter";
import {
  cloudMapCitation,
  cloudMapDraft,
  cloudMapFocusedResultNodeId,
  cloudMapGuideStepId,
  cloudMapInvalidateNotice,
  cloudMapTurns,
} from "@/cloudmap/cloudMapAgentSession";
import { flushCloudMapUiState } from "@/cloudmap/cloudMapUiPersistence";
import {
  CLOUDMAP_STEP_GUIDE,
  readStepGuideItem,
  suggestActiveGuideStep,
} from "@/cloudmap/cloudMapStepGuide";
import type { FeatureCollection } from "geojson";

const scale = ref(1);
const panX = ref(0);
const panY = ref(0);
const graphDragging = ref(false);
/** 带入问题时缺少引用的提示。 */
const guideWarning = ref<string | null>(null);
/** 评估报告弹层是否打开。 */
const assessmentReportOpen = ref(false);
/** 弹层中展示的 ReportDocument。 */
const assessmentReportDocument = ref<ReportDocument | null>(null);
/** 弹层打开失败时的说明。 */
const assessmentReportError = ref<string | null>(null);
let graphDrag: { x: number; y: number; panX: number; panY: number; moved: boolean; nodeId: string | null } | null = null;

onUnmounted(() => {
  graphDrag = null;
});

const turnBriefs = computed(() => cloudMapTurns.value.map((turn) => ({
  turnId: turn.turnId,
  userMessage: turn.userMessage,
  assistantMessage: turn.assistantMessage,
  status: turn.status,
})));

/**
 * 计算六步引导条上的状态。
 * 返回每步 SUCCEEDED / PENDING 等。
 * 作用：顶部步骤条只作指导，不是主图画布内容。
 */
const stepStatuses = computed(() => buildCloudMapChatGraph(turnBriefs.value));

/**
 * 计算分析结果图。
 * 返回节点、边与画布尺寸。
 * 作用：主区展示事件/候选/分析与引用连线。
 */
const analysisGraph = computed(() => buildCloudMapAnalysisGraph(cloudMapTurns.value));

/**
 * 计算焦点节点的关联高亮集合。
 * 返回应高亮的节点 id 与边 key（from|to）。
 * 作用：点选节点后沿边逆向高亮直到根节点及链上连线，弱化兄弟分支。
 */
const graphRelationHighlight = computed(() => {
  const focusId = cloudMapFocusedResultNodeId.value;
  if (!focusId) {
    return { nodeIds: new Set<string>(), edgeKeys: new Set<string>() };
  }
  return collectAnalysisGraphHighlightToRoot(focusId, analysisGraph.value.edges);
});

/**
 * 计算高亮连线的瞄点圆点。
 * 返回 SVG circle 用的坐标列表。
 * 作用：仅在选中节点时标出边的起止锚点。
 */
const highlightedEdgeAnchors = computed(() => {
  if (!cloudMapFocusedResultNodeId.value) {
    return [] as Array<{ cx: number; cy: number; key: string }>;
  }
  const dots: Array<{ cx: number; cy: number; key: string }> = [];
  for (const edge of analysisGraph.value.edges) {
    if (!graphRelationHighlight.value.edgeKeys.has(`${edge.from}|${edge.to}`)) {
      continue;
    }
    dots.push(...edgeAnchorDots(edge.from, edge.to));
  }
  return dots;
});

/**
 * 监听轮次变化，把引导焦点对准下一建议步。
 * 回调不返回清理函数。
 * 作用：完成一步后引导条自动指向下一步。
 */
/**
 * 监听轮次状态签名；仅在首屏、执行中或本轮结束时自动切换建议步，不覆盖用户刚点的步骤。
 * 回调不返回清理函数。
 * 作用：发送中显示 RUNNING 对应黄底，完成后跳到下一步。
 */
watch(
  () => cloudMapTurns.value.map((turn) => `${turn.turnId}:${turn.status}`).join("|"),
  (signature, previous) => {
    const graph = buildCloudMapChatGraph(turnBriefs.value);
    const running = graph.find((node) => node.status === "RUNNING");
    if (running) {
      cloudMapGuideStepId.value = running.id;
      return;
    }
    if (previous === undefined) {
      cloudMapGuideStepId.value = suggestActiveGuideStep(turnBriefs.value);
      return;
    }
    if (signature === previous) {
      return;
    }
    const last = cloudMapTurns.value[cloudMapTurns.value.length - 1];
    if (last && (last.status === "success" || last.status === "error")) {
      cloudMapGuideStepId.value = suggestActiveGuideStep(turnBriefs.value);
      if (last.status === "success" && inferCloudMapChatStageId(last.userMessage) === "assessment") {
        const graph = buildCloudMapAnalysisGraph(cloudMapTurns.value);
        const assessmentNode = graph.nodes.find(
          (node) => node.turnId === last.turnId && node.kind === "assessment",
        );
        if (assessmentNode) {
          cloudMapFocusedResultNodeId.value = assessmentNode.id;
          flushCloudMapUiState({ focusedResultNodeId: assessmentNode.id });
        }
      }
    }
    const gate = canExecuteCloudMapStage(cloudMapGuideStepId.value, turnBriefs.value);
    if (gate.ok) {
      guideWarning.value = null;
    }
  },
  { immediate: true },
);

/**
 * 监听引导步骤变化。
 * 回调不返回清理函数。
 * 作用：刷新后恢复用户当时看的步骤（写入 localStorage）。
 */
watch(cloudMapGuideStepId, (stepId) => {
  flushCloudMapUiState({ guideStepId: stepId });
});

/**
 * 计算是否有坐标可上图。
 * 返回 boolean。
 * 作用：有经纬度时显示地图分区。
 */
const hasMapCoords = computed(() => points.value.features.length > 0);

/**
 * 计算 Agent 坐标点（按结果节点聚合）。
 * 返回 GeoJSON。
 * 作用：地图与结果图节点 id 对齐，便于点选联动。
 */
const points = computed((): FeatureCollection => {
  const features = analysisGraph.value.nodes.flatMap((node) => readCoordinatePairs(node.geoSource).map((pair, index) => ({
    type: "Feature" as const,
    properties: {
      id: `${node.id}@${index + 1}`,
      resultNodeId: node.id,
      name: node.title,
      kind: node.kind === "candidate" ? "anomaly" : "anomaly",
      marker: node.kind === "event" ? "event" : "event",
    },
    geometry: { type: "Point" as const, coordinates: [pair.longitude, pair.latitude] },
  })));
  return { type: "FeatureCollection", features };
});

/**
 * 计算地图中心。
 * 返回第一个点或 null。
 * 作用：Map2D 缩放在有焦点时提高一级。
 */
const focusCenter = computed((): [number, number] | null => {
  const first = points.value.features[0];
  if (!first || first.geometry.type !== "Point") {
    return null;
  }
  const [lon, lat] = first.geometry.coordinates;
  return [lon, lat];
});

const emptyTracks: FeatureCollection = { type: "FeatureCollection", features: [] };

/**
 * 计算当前选中的结果图节点。
 * 返回节点或 null。
 * 作用：右侧说明区展示威胁判断与其余异常分析章节。
 */
const focusedResultNode = computed(() => {
  if (!cloudMapFocusedResultNodeId.value) {
    return null;
  }
  return analysisGraph.value.nodes.find((node) => node.id === cloudMapFocusedResultNodeId.value) ?? null;
});

/**
 * 计算当前引导步配置。
 * 返回说明与默认问题。
 * 作用：顶部文案与当前默认问题展示。
 */
const activeGuide = computed(() => readStepGuideItem(cloudMapGuideStepId.value));

/**
 * 计算步骤芯片样式：当前操作步黄底，已完成且正在查看蓝边。
 *
 * @param stepId - 六步 id
 */
function guideChipClass(stepId: CloudMapChatStageId): Record<string, boolean> {
  const status = stepStatuses.value.find((item) => item.id === stepId)?.status ?? "PENDING";
  const focused = cloudMapGuideStepId.value === stepId;
  return {
    "is-current": focused && (status === "RUNNING" || status === "PENDING" || status === "FAILED"),
    "is-review": focused && status === "SUCCEEDED",
  };
}

/**
 * 计算当前聚焦引导步在六步流程条上的执行状态。
 * 返回 SUCCEEDED、RUNNING、PENDING 或 FAILED。
 * 作用：步骤右侧提示卡边框/徽章与步骤芯片颜色一致。
 */
const activeGuideStepStatus = computed(() =>
  stepStatuses.value.find((item) => item.id === cloudMapGuideStepId.value)?.status ?? "PENDING",
);

/**
 * 结果图节点类型在侧栏中的展示样式。
 *
 * @param kind - 节点 kind
 */
function inspectorKindMeta(kind: CloudMapAnalysisGraphNode["kind"]): { label: string; tone: string } {
  switch (kind) {
    case "event":
      return { label: "事件", tone: "event" };
    case "anomaly":
      return { label: "异常", tone: "anomaly" };
    case "candidate":
      return { label: "候选", tone: "candidate" };
    case "threat":
      return { label: "威胁", tone: "threat" };
    case "assessment":
      return { label: "评估", tone: "assessment" };
    default:
      return { label: "分析", tone: "markdown" };
  }
}

/**
 * 计算当前选中的评估图节点能否生成 ReportDocument。
 * 返回 buildCloudMapChatAssessmentReportForItem 结果；非评估节点时为 null。
 * 作用：右侧「查看评估报告」按钮与失败提示。
 */
const focusedAssessmentReport = computed(() => {
  const node = focusedResultNode.value;
  if (!node || node.kind !== "assessment") {
    return null;
  }
  const turn = cloudMapTurns.value.find((item) => item.turnId === node.turnId);
  if (!turn) {
    return null;
  }
  return buildCloudMapChatAssessmentReportForItem(turn, node.blockId);
});

/**
 * 打开业务报告模板弹层，展示当前评估节点的 ReportDocument。
 */
function openFocusedAssessmentReport(): void {
  const result = focusedAssessmentReport.value;
  if (!result) {
    assessmentReportError.value = "未找到评估轮次数据";
    assessmentReportOpen.value = true;
    assessmentReportDocument.value = null;
    return;
  }
  if (!result.ok) {
    assessmentReportError.value = result.message;
    assessmentReportOpen.value = true;
    assessmentReportDocument.value = null;
    return;
  }
  assessmentReportError.value = null;
  assessmentReportDocument.value = result.document;
  assessmentReportOpen.value = true;
}

function closeAssessmentReport(): void {
  assessmentReportOpen.value = false;
}

/**
 * 把指定引导步的默认问题写入左侧输入框；缺引用时仍写入问题并提示先选引用。
 *
 * @param stepId - 引导步骤
 */
function applyGuideQuestionForStep(stepId: CloudMapChatStageId): void {
  const item = readStepGuideItem(stepId);
  cloudMapDraft.value = item.question;
  if (item.requiresCitation && !cloudMapCitation.value) {
    guideWarning.value = "请先在左侧问答区或下方结果图中点选本步需要的 event / 候选 / 分析段，再发送。";
    return;
  }
  guideWarning.value = null;
}

/**
 * @param stepId - 引导步骤
 */
function selectGuideStep(stepId: CloudMapChatStageId): void {
  const step = stepStatuses.value.find((item) => item.id === stepId);
  const gate = canExecuteCloudMapStage(stepId, turnBriefs.value);
  if (step?.status !== "SUCCEEDED" && !gate.ok) {
    guideWarning.value = gate.reason ?? "请先完成上一步";
    return;
  }
  cloudMapGuideStepId.value = stepId;
  applyGuideQuestionForStep(stepId);
}

/**
 * @param node - 结果图节点
 */
function selectResultNode(node: CloudMapAnalysisGraphNode): void {
  cloudMapFocusedResultNodeId.value = node.id;
  cloudMapCitation.value = {
    sourceTurnId: node.turnId,
    sourceBlockId: node.blockId,
    content: node.citeContent,
    contentType: node.citeContentType,
  };
  guideWarning.value = null;
  flushCloudMapUiState({ focusedResultNodeId: node.id });
}

/**
 * @param node - 结果图节点
 */
function nodeHighlighted(node: CloudMapAnalysisGraphNode): boolean {
  if (cloudMapFocusedResultNodeId.value === node.id) {
    return true;
  }
  const cite = cloudMapCitation.value;
  return !!cite && cite.sourceTurnId === node.turnId && cite.sourceBlockId === node.blockId;
}

/**
 * @param node - 结果图节点
 */
function nodeDimmed(node: CloudMapAnalysisGraphNode): boolean {
  if (!cloudMapFocusedResultNodeId.value) {
    return false;
  }
  return !graphRelationHighlight.value.nodeIds.has(node.id);
}

/**
 * @param node - 结果图节点
 */
function nodeRelationHighlighted(node: CloudMapAnalysisGraphNode): boolean {
  if (!cloudMapFocusedResultNodeId.value || cloudMapFocusedResultNodeId.value === node.id) {
    return false;
  }
  return graphRelationHighlight.value.nodeIds.has(node.id);
}

/**
 * @param fromId - 边起点 id
 * @param toId - 边终点 id
 */
function edgeHighlighted(fromId: string, toId: string): boolean {
  if (!cloudMapFocusedResultNodeId.value) {
    return false;
  }
  return graphRelationHighlight.value.edgeKeys.has(`${fromId}|${toId}`);
}

/**
 * @param fromId - 边起点 id
 * @param toId - 边终点 id
 */
function edgeDimmed(fromId: string, toId: string): boolean {
  return !!cloudMapFocusedResultNodeId.value && !edgeHighlighted(fromId, toId);
}

/**
 * @param featureId - 地图要素 id
 */
function onMapFeatureSelect(featureId: string): void {
  const props = points.value.features.find((item) => item.properties?.id === featureId)?.properties;
  const nodeId = typeof props?.resultNodeId === "string" ? props.resultNodeId : null;
  if (!nodeId) {
    return;
  }
  const node = analysisGraph.value.nodes.find((item) => item.id === nodeId);
  if (node) {
    selectResultNode(node);
  }
}

/**
 * @param delta - 缩放增量
 */
function zoom(delta: number): void {
  scale.value = Math.min(1.8, Math.max(0.5, scale.value + delta));
}

function resetGraphView(): void {
  scale.value = 1;
  panX.value = 0;
  panY.value = 0;
}

/**
 * @param event - 指针按下
 */
function onGraphPointerDown(event: PointerEvent): void {
  if (event.button !== 0) {
    return;
  }
  const nodeEl = (event.target as HTMLElement).closest("[data-result-node]");
  const nodeId = nodeEl?.getAttribute("data-result-node") ?? null;
  graphDrag = {
    x: event.clientX,
    y: event.clientY,
    panX: panX.value,
    panY: panY.value,
    moved: false,
    nodeId,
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
  const pressedNodeId = graphDrag.nodeId;
  const dragged = graphDrag.moved;
  graphDrag = null;
  graphDragging.value = false;
  if (!dragged && pressedNodeId) {
    const node = analysisGraph.value.nodes.find((item) => item.id === pressedNodeId);
    if (node) {
      selectResultNode(node);
    }
  }
  const target = event.currentTarget as HTMLElement;
  if (target.hasPointerCapture(event.pointerId)) {
    target.releasePointerCapture(event.pointerId);
  }
}

/**
 * @param fromId - 边起点
 * @param toId - 边终点
 */
function edgePathD(fromId: string, toId: string): string {
  const from = analysisGraph.value.nodes.find((node) => node.id === fromId);
  const to = analysisGraph.value.nodes.find((node) => node.id === toId);
  if (!from || !to) {
    return "";
  }
  return buildAnalysisEdgePath(from, to);
}

/**
 * @param fromId - 边起点
 * @param toId - 边终点
 */
function edgeAnchorDots(
  fromId: string,
  toId: string,
): Array<{ cx: number; cy: number; key: string }> {
  const from = analysisGraph.value.nodes.find((node) => node.id === fromId);
  const to = analysisGraph.value.nodes.find((node) => node.id === toId);
  if (!from || !to) {
    return [];
  }
  const { start, end } = resolveAnalysisEdgeAnchors(from, to);
  return [
    { cx: start.x, cy: start.y, key: `${fromId}-start` },
    { cx: end.x, cy: end.y, key: `${toId}-end` },
  ];
}
</script>

<template>
  <section class="bench cm-agent-board" aria-label="云图分析结果">
    <header class="cm-guide" title="点步骤将默认问题带入左侧输入框">
      <div class="cm-guide__steps" role="tablist" aria-label="云图步骤">
        <button
          v-for="step in CLOUDMAP_STEP_GUIDE"
          :key="step.id"
          type="button"
          role="tab"
          class="cm-guide__chip"
          :class="guideChipClass(step.id)"
          :data-status="stepStatuses.find((item) => item.id === step.id)?.status ?? 'PENDING'"
          @click="selectGuideStep(step.id)"
        >
          <span class="cm-guide__chip-label">{{ step.label }}</span>
          <small>{{ stepStatuses.find((item) => item.id === step.id)?.status ?? "PENDING" }}</small>
        </button>
      </div>
      <aside class="cm-guide__panel" :data-status="activeGuideStepStatus" :aria-label="`${activeGuide.label} 步骤说明`">
        <span class="cm-guide__panel-hint" :title="activeGuide.hint">{{ activeGuide.hint }}</span>
        <span class="cm-guide__panel-sep" aria-hidden="true">·</span>
        <span class="cm-guide__panel-q">
          <span class="cm-guide__panel-qtag">问</span>
          <strong :title="activeGuide.question">{{ activeGuide.question }}</strong>
        </span>
        <span
          v-if="cloudMapInvalidateNotice"
          class="cm-guide__panel-alert cm-guide__panel-alert--info"
          :title="cloudMapInvalidateNotice"
        >
          {{ cloudMapInvalidateNotice }}
        </span>
        <span v-if="guideWarning" class="cm-guide__panel-alert cm-guide__panel-alert--warn" :title="guideWarning">
          {{ guideWarning }}
        </span>
      </aside>
    </header>

    <div class="cm-main" :class="{ 'has-map': hasMapCoords }">
      <div class="cm-graph-row">
      <div class="cm-graph-pane">
        <div class="bench__zoom">
          <button type="button" @click="zoom(-0.1)">缩小</button>
          <button type="button" @click="resetGraphView">适配</button>
          <button type="button" @click="zoom(0.1)">放大</button>
        </div>
        <div
          class="cm-graph-scroll"
          :class="{ 'is-dragging': graphDragging }"
          @pointerdown="onGraphPointerDown"
          @pointermove="onGraphPointerMove"
          @pointerup="onGraphPointerUp"
          @pointercancel="onGraphPointerUp"
        >
          <div
            class="cm-graph-layer"
            :style="{ transform: `translate(${panX}px, ${panY}px) scale(${scale})`, width: `${analysisGraph.width}px`, height: `${analysisGraph.height}px` }"
          >
            <svg class="cm-graph-edges" :width="analysisGraph.width" :height="analysisGraph.height" aria-hidden="true">
              <defs>
                <marker id="cm-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                  <path d="M0,0 L8,4 L0,8 Z" fill="var(--color-border-strong)" />
                </marker>
              </defs>
              <path
                v-for="(edge, index) in analysisGraph.edges"
                :key="`${edge.from}-${edge.to}-${index}`"
                class="cm-graph-edge"
                :class="{ 'is-on': edgeHighlighted(edge.from, edge.to), 'is-dim': edgeDimmed(edge.from, edge.to) }"
                :d="edgePathD(edge.from, edge.to)"
                fill="none"
                stroke="var(--color-border-strong)"
                stroke-width="1.5"
                marker-end="url(#cm-arrow)"
              />
              <circle
                v-for="dot in highlightedEdgeAnchors"
                :key="dot.key"
                class="cm-graph-anchor"
                :cx="dot.cx"
                :cy="dot.cy"
                r="3.5"
              />
            </svg>
            <article
              v-for="node in analysisGraph.nodes"
              :key="node.id"
              class="cm-result-node"
              :data-result-node="node.id"
              :class="{
                'is-on': nodeHighlighted(node),
                'is-related': nodeRelationHighlighted(node),
                'is-dim': nodeDimmed(node),
                'is-pruned': node.pruned,
                'is-assessment': node.kind === 'assessment',
              }"
              :style="{ left: `${node.x}px`, top: `${node.y}px`, width: `${ANALYSIS_NODE_W}px`, height: `${node.layoutHeight}px` }"
              @click.stop="selectResultNode(node)"
            >
              <span class="cm-result-node__kind">{{
                node.kind === "event" ? "事件"
                  : node.kind === "candidate" ? "候选"
                    : node.kind === "threat" ? "威胁"
                      : node.kind === "anomaly" ? "异常"
                        : node.kind === "assessment" ? "评估" : "分析"
              }}</span>
              <strong>{{ node.title }}</strong>
              <small v-if="node.subtitle">{{ node.subtitle }}</small>
            </article>
            <p v-if="analysisGraph.nodes.length === 0" class="cm-graph-empty">发送「有哪些事件」后，这里会出现事件节点；选中后再问下一步，会用箭头连到新的分析结果。</p>
          </div>
        </div>
      </div>
      <aside class="cm-graph-inspector flow__scroll" aria-label="节点说明">
        <div v-if="!focusedResultNode" class="cm-graph-inspector__empty">
          <span class="cm-graph-inspector__empty-icon" aria-hidden="true">◎</span>
          <p class="cm-graph-inspector__empty-title">点选结果图节点</p>
          <p class="cm-graph-inspector__empty-desc">查看详情并设为下一轮引用；多条异常各占一个节点，可沿箭头追溯至根事件。</p>
        </div>
        <template v-else>
          <header
            class="cm-graph-inspector__hero"
            :data-tone="inspectorKindMeta(focusedResultNode.kind).tone"
          >
            <span class="cm-graph-inspector__kind-pill">{{ inspectorKindMeta(focusedResultNode.kind).label }}</span>
            <h3>{{ focusedResultNode.title }}</h3>
            <p v-if="focusedResultNode.subtitle" class="cm-graph-inspector__lede">{{ focusedResultNode.subtitle }}</p>
          </header>
          <div v-if="focusedResultNode.kind === 'assessment'" class="cm-graph-inspector__actions">
            <button type="button" class="cm-graph-inspector__report-btn" @click="openFocusedAssessmentReport">
              查看评估报告
            </button>
            <p v-if="focusedAssessmentReport && !focusedAssessmentReport.ok" class="cm-graph-inspector__report-hint">
              {{ focusedAssessmentReport.message }}
            </p>
          </div>
          <section v-if="focusedResultNode.threatDetail" class="cm-graph-inspector__block cm-graph-inspector__block--accent">
            <p class="cm-graph-inspector__label">威胁判断 · 可引用</p>
            <pre>{{ focusedResultNode.threatDetail }}</pre>
          </section>
          <section
            v-for="(section, index) in focusedResultNode.panelSections"
            :key="`${focusedResultNode.id}_${index}`"
            class="cm-graph-inspector__block"
          >
            <p class="cm-graph-inspector__label">{{ section.title }}</p>
            <pre>{{ section.content }}</pre>
          </section>
          <section
            v-if="focusedResultNode.kind !== 'assessment' && !focusedResultNode.threatDetail && focusedResultNode.panelSections.length === 0"
            class="cm-graph-inspector__block"
          >
            <p class="cm-graph-inspector__label">正文</p>
            <pre>{{ focusedResultNode.kind === "anomaly" ? focusedResultNode.citeContent : focusedResultNode.subtitle }}</pre>
          </section>
        </template>
      </aside>
      <div
        v-if="assessmentReportOpen"
        class="cm-report-overlay"
        role="dialog"
        aria-modal="true"
        aria-label="评估报告"
        @click.self="closeAssessmentReport"
      >
        <article class="cm-report-dialog flow__scroll">
          <header class="cm-report-dialog__head">
            <h3>评估报告</h3>
            <button type="button" class="cm-report-dialog__close" @click="closeAssessmentReport">关闭</button>
          </header>
          <p v-if="assessmentReportError" class="cm-report-dialog__err">{{ assessmentReportError }}</p>
          <ReportRenderer v-else-if="assessmentReportDocument" :document="assessmentReportDocument" />
        </article>
      </div>
      </div>
      <div v-if="hasMapCoords" class="cm-map-pane">
        <CloudMapMapView
          :points="points"
          :tracks="emptyTracks"
          :selected-ids="cloudMapFocusedResultNodeId ? points.features.filter((f) => f.properties?.resultNodeId === cloudMapFocusedResultNodeId).map((f) => String(f.properties?.id)) : []"
          :focus-center="focusCenter"
          :unmapped-count="0"
          :anomalies="[]"
          :focused-id="null"
          @select-anomaly="onMapFeatureSelect"
        />
      </div>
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
.cm-guide {
  flex-shrink: 0;
  padding: 6px 10px;
  border-bottom: 1px solid var(--color-border);
  background: #f8fafc;
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 10px;
  min-height: 0;
}
.cm-guide__steps {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 52%;
  display: flex;
  flex-wrap: nowrap;
  gap: 4px;
  overflow-x: auto;
  scrollbar-width: thin;
}
.cm-guide__panel {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 8px;
  padding: 4px 10px;
  border-radius: 8px;
  border: 1px solid #e2e8f0;
  background: #fff;
  box-shadow: 0 1px 2px rgb(15 23 42 / 5%);
  overflow: hidden;
  white-space: nowrap;
}
.cm-guide__panel[data-status="SUCCEEDED"] {
  border-color: #86efac;
  background: linear-gradient(135deg, #f0fdf4 0%, #fff 55%);
}
.cm-guide__panel[data-status="RUNNING"],
.cm-guide__panel[data-status="PENDING"] {
  border-color: #fde047;
  background: linear-gradient(135deg, #fefce8 0%, #fff 60%);
}
.cm-guide__panel[data-status="FAILED"] {
  border-color: #fca5a5;
  background: linear-gradient(135deg, #fef2f2 0%, #fff 55%);
}
.cm-guide__panel-hint {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 12px;
  line-height: 1.25;
  color: #475569;
}
.cm-guide__panel-sep {
  flex-shrink: 0;
  color: #cbd5e1;
  font-weight: 700;
}
.cm-guide__panel-q {
  flex: 0 1 auto;
  min-width: 0;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 42%;
  overflow: hidden;
}
.cm-guide__panel-qtag {
  flex-shrink: 0;
  font-size: 10px;
  font-weight: 800;
  line-height: 1;
  padding: 2px 5px;
  border-radius: 4px;
  background: var(--color-primary);
  color: #fff;
}
.cm-guide__panel-q strong {
  font-size: 12px;
  font-weight: 650;
  color: #0f172a;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cm-guide__panel-alert {
  flex-shrink: 0;
  max-width: 28%;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 11px;
  line-height: 1.25;
  padding: 2px 6px;
  border-radius: 4px;
}
.cm-guide__panel-alert--info {
  color: #b45309;
  background: #fffbeb;
  border: 1px solid #fde68a;
}
.cm-guide__panel-alert--warn {
  color: #b91c1c;
  background: #fef2f2;
  border: 1px solid #fecaca;
}
.cm-guide__chip {
  display: inline-flex;
  flex-direction: row;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  padding: 3px 8px;
  background: var(--color-surface-muted);
  cursor: pointer;
  font-size: 12px;
  line-height: 1.2;
}
.cm-guide__chip-label {
  font-weight: 600;
}
.cm-guide__chip.is-on {
  border-color: var(--color-primary);
  box-shadow: 0 0 0 2px rgb(37 99 235 / 18%);
}
.cm-guide__chip[data-status="PENDING"] {
  border-color: #e2e8f0;
  background: #f8fafc;
  color: var(--color-text-secondary);
}
.cm-guide__chip[data-status="SUCCEEDED"] {
  border-color: #86efac;
  background: #f0fdf4;
}
.cm-guide__chip[data-status="RUNNING"] {
  border-color: #eab308;
  background: #fef9c3;
  box-shadow: 0 0 0 2px rgb(234 179 8 / 30%);
  color: var(--color-text-primary);
}
.cm-guide__chip.is-current {
  border-color: #eab308;
  background: #fef9c3;
  box-shadow: 0 0 0 2px rgb(234 179 8 / 30%);
  color: var(--color-text-primary);
}
.cm-guide__chip.is-review {
  border-color: var(--color-primary);
  box-shadow: 0 0 0 2px rgb(37 99 235 / 18%);
}
.cm-guide__chip[data-status="FAILED"] {
  border-color: #f87171;
  background: #fef2f2;
}
.cm-guide__chip small {
  font-size: 9px;
  font-weight: 650;
  letter-spacing: 0.03em;
  color: var(--color-text-secondary);
}
.cm-main {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.cm-main.has-map {
  display: grid;
  grid-template-rows: minmax(0, 1fr) minmax(200px, 38%);
}
.cm-graph-row {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(280px, 360px);
  overflow: hidden;
}
.cm-main.has-map .cm-graph-row {
  min-height: 0;
}
.cm-graph-inspector {
  min-height: 0;
  overflow: auto;
  border-left: 1px solid #e2e8f0;
  background: linear-gradient(180deg, #f8fafc 0%, #fff 120px);
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.cm-graph-inspector__empty {
  margin: auto 0;
  padding: 20px 12px;
  text-align: center;
  border: 1px dashed #cbd5e1;
  border-radius: 12px;
  background: #fff;
}
.cm-graph-inspector__empty-icon {
  display: block;
  font-size: 28px;
  color: #94a3b8;
  margin-bottom: 8px;
}
.cm-graph-inspector__empty-title {
  margin: 0 0 6px;
  font-size: 15px;
  font-weight: 700;
  color: #334155;
}
.cm-graph-inspector__empty-desc {
  margin: 0;
  font-size: 12px;
  line-height: 1.55;
  color: #64748b;
}
.cm-graph-inspector__hero {
  padding: 12px 12px 10px;
  border-radius: 10px;
  border: 1px solid #e2e8f0;
  background: #fff;
  box-shadow: 0 1px 3px rgb(15 23 42 / 6%);
  border-left-width: 4px;
}
.cm-graph-inspector__hero[data-tone="event"] {
  border-left-color: #3b82f6;
}
.cm-graph-inspector__hero[data-tone="anomaly"] {
  border-left-color: #f59e0b;
}
.cm-graph-inspector__hero[data-tone="candidate"] {
  border-left-color: #8b5cf6;
}
.cm-graph-inspector__hero[data-tone="threat"] {
  border-left-color: #ef4444;
}
.cm-graph-inspector__hero[data-tone="markdown"] {
  border-left-color: #64748b;
}
.cm-graph-inspector__hero[data-tone="assessment"] {
  border-left-color: #dc2626;
}
.cm-graph-inspector__hero[data-tone="assessment"] .cm-graph-inspector__kind-pill {
  background: #fee2e2;
  color: #b91c1c;
}
.cm-graph-inspector__actions {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.cm-graph-inspector__report-btn {
  align-self: flex-start;
  padding: 8px 14px;
  border-radius: 8px;
  border: 1px solid #fecaca;
  background: linear-gradient(180deg, #fef2f2 0%, #fff 100%);
  color: #b91c1c;
  font-size: 13px;
  font-weight: 650;
  cursor: pointer;
  box-shadow: 0 1px 2px rgb(15 23 42 / 6%);
}
.cm-graph-inspector__report-btn:hover {
  border-color: #f87171;
  background: #fef2f2;
}
.cm-graph-inspector__report-hint {
  margin: 0;
  font-size: 12px;
  color: #b45309;
}
.cm-report-overlay {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgb(15 23 42 / 42%);
}
.cm-report-dialog {
  width: min(960px, 100%);
  max-height: min(88vh, 900px);
  overflow: auto;
  border-radius: 12px;
  border: 1px solid #e2e8f0;
  background: #fff;
  box-shadow: 0 20px 48px rgb(15 23 42 / 18%);
  padding: 16px 18px 20px;
}
.cm-report-dialog__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
  padding-bottom: 10px;
  border-bottom: 1px solid #e2e8f0;
}
.cm-report-dialog__head h3 {
  margin: 0;
  font-size: 18px;
}
.cm-report-dialog__close {
  border: 1px solid #e2e8f0;
  background: #f8fafc;
  border-radius: 6px;
  padding: 4px 10px;
  font-size: 12px;
  cursor: pointer;
}
.cm-report-dialog__err {
  margin: 0;
  color: #b91c1c;
  font-size: 13px;
}
.cm-graph-inspector__kind-pill {
  display: inline-block;
  margin-bottom: 8px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.04em;
  background: #f1f5f9;
  color: #475569;
}
.cm-graph-inspector__hero[data-tone="event"] .cm-graph-inspector__kind-pill {
  background: #dbeafe;
  color: #1d4ed8;
}
.cm-graph-inspector__hero[data-tone="anomaly"] .cm-graph-inspector__kind-pill {
  background: #ffedd5;
  color: #c2410c;
}
.cm-graph-inspector__hero[data-tone="candidate"] .cm-graph-inspector__kind-pill {
  background: #ede9fe;
  color: #6d28d9;
}
.cm-graph-inspector__hero[data-tone="threat"] .cm-graph-inspector__kind-pill {
  background: #fee2e2;
  color: #b91c1c;
}
.cm-graph-inspector__hero h3 {
  margin: 0;
  font-size: 17px;
  font-weight: 750;
  line-height: 1.35;
  color: #0f172a;
}
.cm-graph-inspector__lede {
  margin: 8px 0 0;
  font-size: 12px;
  line-height: 1.55;
  color: #64748b;
}
.cm-graph-inspector__label {
  margin: 0 0 8px;
  font-size: 11px;
  font-weight: 750;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: #64748b;
}
.cm-graph-inspector__block {
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid #e2e8f0;
  background: #fff;
}
.cm-graph-inspector__block--accent {
  border-color: #fecaca;
  background: #fff5f5;
}
.cm-graph-inspector__block pre {
  margin: 0;
  white-space: pre-wrap;
  font-size: 12px;
  line-height: 1.6;
  color: #1e293b;
  font-family: inherit;
}
.cm-graph-pane {
  position: relative;
  min-height: 0;
  overflow: hidden;
  background: var(--color-surface-muted);
}
.cm-map-pane {
  min-height: 0;
  border-top: 1px solid var(--color-border);
  overflow: hidden;
}
.cm-map-pane :deep(.cloudmap-map) {
  height: 100%;
}
.bench__zoom {
  position: absolute;
  z-index: 2;
  display: flex;
  gap: 4px;
  top: 8px;
  left: 8px;
}
.cm-graph-scroll {
  width: 100%;
  height: 100%;
  overflow: hidden;
  cursor: grab;
  touch-action: none;
}
.cm-graph-scroll.is-dragging {
  cursor: grabbing;
}
.cm-graph-layer {
  position: relative;
  transform-origin: 0 0;
}
.cm-graph-edges {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 0;
}
.cm-graph-edge {
  transition: stroke 0.15s ease, stroke-width 0.15s ease, opacity 0.15s ease;
}
.cm-graph-edge.is-on {
  stroke: var(--color-primary);
  stroke-width: 2.5;
  opacity: 1;
}
.cm-graph-edge.is-dim {
  opacity: 0.14;
}
.cm-graph-anchor {
  fill: var(--color-primary);
  opacity: 0.95;
}
.cm-result-node {
  z-index: 1;
  position: absolute;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 10px;
  border: 2px solid #cbd5e1;
  border-radius: 8px;
  background: var(--color-surface);
  cursor: pointer;
}
.cm-result-node.is-on {
  border-color: var(--color-primary);
  box-shadow: 0 0 0 3px rgb(37 99 235 / 22%);
}
.cm-result-node.is-related {
  border-color: #60a5fa;
  box-shadow: 0 0 0 2px rgb(96 165 250 / 28%);
}
.cm-result-node.is-dim {
  opacity: 0.38;
}
.cm-result-node.is-pruned {
  opacity: 0.72;
  border-style: dashed;
}
.cm-result-node.is-pruned.is-dim {
  opacity: 0.32;
}
.cm-result-node.is-assessment {
  border-color: #fca5a5;
  background: linear-gradient(180deg, #fff5f5 0%, #fff 55%);
}
.cm-result-node.is-assessment.is-on {
  border-color: #ef4444;
  box-shadow: 0 0 0 2px rgb(239 68 68 / 22%);
}
.cm-result-node__kind {
  font-size: 10px;
  color: var(--color-text-secondary);
  text-transform: uppercase;
}
.cm-result-node strong {
  font-size: 13px;
  line-height: 18px;
  word-break: break-word;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 6;
  -webkit-box-orient: vertical;
}
.cm-result-node small {
  font-size: 11px;
  color: var(--color-text-secondary);
  line-height: 16px;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.cm-graph-empty {
  position: absolute;
  left: 32px;
  top: 32px;
  max-width: 360px;
  margin: 0;
  color: var(--color-text-secondary);
  font-size: 13px;
  line-height: 20px;
}
</style>