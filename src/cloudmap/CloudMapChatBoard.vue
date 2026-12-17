<script setup lang="ts">
/**
 * 云图主区：顶部六步引导 + 分析结果关系图 + 坐标地图。
 * 数据全部来自 Harness Agent 问答，不调用 MCP。
 */
import { computed, inject, onUnmounted, ref, watch } from "vue";
import CloudMapMapView from "@/cloudmap/CloudMapMapView.vue";
import {
  ANALYSIS_NODE_W,
  buildCloudMapAnalysisGraph,
  buildAnalysisEdgePath,
  cloudMapAnalysisNodeKindLabel,
  collectAnalysisGraphHighlightToRoot,
  resolveAnalysisEdgeAnchors,
  type CloudMapAnalysisGraphNode,
} from "@/cloudmap/cloudMapAnalysisGraph";
import {
  buildCloudMapChatGraph,
  canExecuteCloudMapStage,
  cloudMapGraphNodeStatusLabel,
  inferCloudMapChatStageId,
  type CloudMapChatStageId,
} from "@/cloudmap/cloudMapChatGraph";
import { isCloudMapEntrySelectionActive } from "@/cloudmap/cloudMapKnowledgeEntry";
import { buildCloudMapChatAssessmentReportForItem } from "@/cloudmap/cloudMapChatAssessmentReport";
import ReportRenderer from "@/runtime/ReportRenderer.vue";
import type { ReportDocument } from "@/schema/reportSchema";
import {
  analysisGraphShouldShowMapPane,
  buildCloudMapAgentMapCollections,
  countAnalysisGraphUnmappedGeoNodes,
} from "@/cloudmap/cloudMapAgentMapGeo";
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
  guideStepAfterAnalysisKind,
  readStepGuideItem,
  suggestActiveGuideStep,
} from "@/cloudmap/cloudMapStepGuide";
import type { FeatureCollection } from "geojson";
import { cloudMapGuideHintAnchorKey } from "@/cloudmap/cloudMapGuideHintAnchor";
import {
  parseCloudMapNodeInspectorContent,
  parseItemDetailsNumberedSections,
  type CloudMapInspectorFieldRow,
} from "@/cloudmap/cloudMapNodeInspectorParse";
import { adaptCloudMapAnswer } from "@/cloudmap/cloudMapTurnAdapter";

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

/** App 注入的标题行锚点；未就绪时不 Teleport，避免历史会话切换时报错。 */
const cloudMapGuideHintAnchorEl = inject(cloudMapGuideHintAnchorKey, ref<HTMLElement | null>(null));

/**
 * 计算步骤说明是否可 Teleport 到标题行。
 * 返回 boolean。锚点未挂上时为 false，内容留在本组件内占位。
 */
const canTeleportGuideHint = computed(() => cloudMapGuideHintAnchorEl.value instanceof HTMLElement);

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
 * 计算六步闸门所需的选点状态。
 * 返回 entrySelectionActive。
 * 作用：知识库入口问法在未选点前事件步为执行中，选点后视为完成。
 */
const stepUiContext = computed(() => ({
  entrySelectionActive: isCloudMapEntrySelectionActive(cloudMapCitation.value, cloudMapTurns.value),
}));

/**
 * 计算六步引导条上的状态。
 * 返回每步 SUCCEEDED / PENDING 等。
 * 作用：顶部步骤条只作指导，不是主图画布内容。
 */
const stepStatuses = computed(() => buildCloudMapChatGraph(turnBriefs.value, stepUiContext.value));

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
    const graph = buildCloudMapChatGraph(turnBriefs.value, stepUiContext.value);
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
    const gate = canExecuteCloudMapStage(cloudMapGuideStepId.value, turnBriefs.value, stepUiContext.value);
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
 * 计算 Agent 坐标点与示意轨迹（按结果节点聚合）。
 * 返回 GeoJSON 点集合与线集合。
 * 作用：基础设施坐标、轨迹 position/航向 与结果图节点 id 对齐。
 */
const agentMapCollections = computed(() =>
  buildCloudMapAgentMapCollections(analysisGraph.value.nodes),
);

/**
 * 计算是否展示右侧地图区。
 * 返回 boolean。
 * 作用：仅基础设施或轨迹节点存在时展示地图。
 */
const showMapPane = computed(() =>
  analysisGraphShouldShowMapPane(analysisGraph.value.nodes),
);
const mapCollapsed = ref(false);

/**
 * 计算可地理绑定但原文未写出坐标的节点数。
 * 返回数量。
 * 作用：地图脚注说明为何部分条目仅出现在结果图。
 */
const mapUnmappedCount = computed(() =>
  countAnalysisGraphUnmappedGeoNodes(analysisGraph.value.nodes),
);

/**
 * 计算地图业务点。
 * 返回 GeoJSON。
 * 作用：Map2D 点图层与飞机朝向。
 */
const points = computed((): FeatureCollection => agentMapCollections.value.points);

/**
 * 计算地图轨迹线（含航向示意线段）。
 * 返回 GeoJSON。
 * 作用：Map2D 轨迹图层。
 */
const tracks = computed((): FeatureCollection => agentMapCollections.value.tracks);

/**
 * 计算地图中心。
 * 返回第一个点或 null。
 * 作用：Map2D 缩放在有焦点时提高一级。
 */
const focusCenter = computed((): [number, number] | null => {
  const first = points.value.features[0];
  if (first && first.geometry.type === "Point") {
    const [lon, lat] = first.geometry.coordinates;
    return [lon, lat];
  }
  const track = tracks.value.features[0];
  if (track?.geometry.type === "LineString" && track.geometry.coordinates[0]) {
    const [lon, lat] = track.geometry.coordinates[0];
    return [lon, lat];
  }
  return null;
});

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
 * 计算选中节点侧栏的键值对与章节。
 * 返回解析结果或 null（无选中节点）。
 * 作用：右侧面板结构化展示 cite 原文，替代仅重复 subtitle 的正文区。
 */
const focusedInspectorParsed = computed(() => {
  const node = focusedResultNode.value;
  if (!node) {
    return null;
  }
  const parsed = parseCloudMapNodeInspectorContent(node.citeContent);
  const fields = parsed.fields.filter((row) => row.key !== "事件标题" || row.value !== node.title);
  let sections =
    node.panelSections.length > 0
      ? node.panelSections.map((section) => ({ title: section.title, content: section.content }))
      : parsed.sections;
  if (node.threatDetail) {
    const threatFields = parseCloudMapNodeInspectorContent(node.threatDetail).fields;
    for (const row of threatFields) {
      if (!fields.some((existing) => existing.key === row.key)) {
        fields.push(row);
      }
    }
  }
  if (sections.length === 0 && node.threatDetail && node.panelSections.length > 0) {
    sections = parsed.sections;
  }
  return { fields, sections };
});

/** item 顶栏英文字段 → 侧栏中文标签。 */
const INSPECTOR_META_FIELD_LABELS: Record<string, string> = {
  sourceNodeId: "来源节点",
  summary: "摘要",
  confidence: "置信度",
  pruned: "已剪枝",
  weaponMismatch: "装备校验",
  riskLevel: "风险等级",
  isRecommended: "推荐方案",
};

/**
 * 侧栏键名展示文案。
 *
 * @param key - 解析出的字段名
 */
function inspectorFieldLabel(key: string): string {
  const normalized = key.trim();
  const mapped = INSPECTOR_META_FIELD_LABELS[normalized] ?? INSPECTOR_META_FIELD_LABELS[normalized.toLowerCase()];
  return mapped ?? normalized;
}

/**
 * 是否为 item 元数据行（与 details 内业务字段区分）。
 *
 * @param key - 字段名
 */
function inspectorFieldIsMeta(key: string): boolean {
  return /^(sourceNodeId|summary|confidence|pruned|weaponMismatch|riskLevel|isRecommended)$/i.test(key.trim());
}

/**
 * 布尔 / 置信度 / 风险等等标签化展示；不适配时返回 null。
 *
 * @param key - 字段名
 * @param value - 字段值
 */
function inspectorFieldChip(
  key: string,
  value: string,
): { text: string; tone: "neutral" | "ok" | "warn" | "danger" | "info" | "muted" } | null {
  const name = key.trim().toLowerCase();
  const raw = value.trim();
  const lower = raw.toLowerCase();
  if (name === "pruned" || name === "weaponmismatch") {
    if (lower === "true") {
      return { text: "是", tone: name === "pruned" ? "warn" : "danger" };
    }
    if (lower === "false") {
      return { text: "否", tone: "ok" };
    }
  }
  if (name === "isrecommended") {
    if (lower === "true") {
      return { text: "推荐", tone: "ok" };
    }
    if (lower === "false") {
      return { text: "未推荐", tone: "muted" };
    }
  }
  if (name === "confidence" && /^\d+(\.\d+)?$/.test(raw)) {
    const num = Number(raw);
    const text = Number.isFinite(num) ? `${num % 1 === 0 ? num.toFixed(0) : raw}%` : raw;
    return { text, tone: "info" };
  }
  if (name === "risklevel" && raw) {
    const tone = /高/.test(raw) ? "danger" : /中/.test(raw) ? "warn" : "ok";
    return { text: raw, tone };
  }
  return null;
}

/**
 * 计算侧栏键值分组：条目元数据与 details 业务字段。
 * 返回 meta / detail 两组或 null。
 * 作用：元数据用紧凑卡片，长文本字段纵向铺开展示。
 */
const focusedInspectorFieldGroups = computed((): {
  meta: CloudMapInspectorFieldRow[];
  detail: CloudMapInspectorFieldRow[];
} | null => {
  const parsed = focusedInspectorParsed.value;
  if (!parsed || parsed.fields.length === 0) {
    return null;
  }
  const meta: CloudMapInspectorFieldRow[] = [];
  const detail: CloudMapInspectorFieldRow[] = [];
  for (const row of parsed.fields) {
    if (inspectorFieldIsMeta(row.key)) {
      meta.push(row);
    } else {
      detail.push(row);
    }
  }
  return { meta, detail };
});

/**
 * 单条键值的侧栏展示数据。
 *
 * @param row - 解析字段
 */
function inspectorFieldDisplay(row: CloudMapInspectorFieldRow): {
  label: string;
  chip: ReturnType<typeof inspectorFieldChip>;
  value: string;
} {
  return {
    label: inspectorFieldLabel(row.key),
    chip: inspectorFieldChip(row.key, row.value),
    value: row.value,
  };
}

/**
 * 计算侧栏键值分组及展示文案（供模板绑定）。
 * 返回带 label / chip 的行或 null。
 * 作用：避免模板中重复计算展示字段。
 */
const focusedInspectorFieldGroupsDisplay = computed(() => {
  const groups = focusedInspectorFieldGroups.value;
  if (!groups) {
    return null;
  }
  const enrich = (rows: CloudMapInspectorFieldRow[]) =>
    rows.map((row) => ({
      row,
      ...inspectorFieldDisplay(row),
    }));
  return {
    meta: enrich(groups.meta),
    detail: enrich(groups.detail),
    all: [...enrich(groups.meta), ...enrich(groups.detail)],
  };
});

/**
 * 计算多步 COA 轮次（如红方方案）侧栏：首步研判 1–4 节 + 末步各方案 item 解析。
 * 返回 null 表示非该形态或无需叠加展示。
 * 作用：选中末步红/蓝方案节点时展示完整研判与各 COA 条目。
 */
const focusedTurnStagedCoaInspector = computed(() => {
  const node = focusedResultNode.value;
  if (!node || (node.kind !== "red" && node.kind !== "blue")) {
    return null;
  }
  const turn = cloudMapTurns.value.find((item) => item.turnId === node.turnId);
  if (!turn || turn.status !== "success") {
    return null;
  }
  const adapted = adaptCloudMapAnswer(turn.assistantMessage, { userMessage: turn.userMessage });
  const lists = adapted.blocks.filter((block) => block.type === "candidate-list");
  if (lists.length < 2) {
    return null;
  }
  const firstList = lists[0];
  const finalList = lists[lists.length - 1];
  if (!firstList || firstList.type !== "candidate-list" || !finalList || finalList.type !== "candidate-list") {
    return null;
  }
  const onFinalList = finalList.items.some((item) => item.localId === node.blockId);
  if (!onFinalList) {
    return null;
  }
  const judgmentItem = firstList.items[0];
  const judgmentSections = judgmentItem
    ? parseItemDetailsNumberedSections(judgmentItem.details)
    : [];
  const enrichFields = (rows: CloudMapInspectorFieldRow[]) =>
    rows.map((row) => ({
      row,
      ...inspectorFieldDisplay(row),
    }));
  const coaItems = finalList.items.map((item, index) => {
    const parsed = parseCloudMapNodeInspectorContent(item.raw);
    const meta: CloudMapInspectorFieldRow[] = [];
    const detail: CloudMapInspectorFieldRow[] = [];
    for (const row of parsed.fields) {
      if (inspectorFieldIsMeta(row.key)) {
        meta.push(row);
      } else {
        detail.push(row);
      }
    }
    return {
      localId: item.localId,
      active: item.localId === node.blockId,
      label: `方案 ${index + 1}`,
      summary: item.summary,
      sections: parsed.sections,
      fields: enrichFields([...meta, ...detail]),
    };
  });
  const staffSectionTitle =
    firstList.stageTitle
    ?? judgmentItem?.summary
    ?? (turn.userMessage.includes("蓝方") ? "蓝方方案" : "红方方案");
  return {
    staffSectionTitle,
    judgmentSections,
    coaItems,
  };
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
function nodeBadgeLabel(node: CloudMapAnalysisGraphNode): string {
  return node.badgeLabel?.trim() || cloudMapAnalysisNodeKindLabel(node.kind);
}

function inspectorKindMeta(node: CloudMapAnalysisGraphNode): { label: string; tone: string } {
  const label = nodeBadgeLabel(node);
  const kind = node.kind;
  switch (kind) {
    case "event":
    case "trajectory":
    case "infrastructure":
      return { label, tone: kind };
    case "anomaly":
      return { label, tone: "anomaly" };
    case "intent":
      return { label, tone: "intent" };
    case "blue":
      return { label, tone: "blue" };
    case "red":
      return { label, tone: "red" };
    case "candidate":
      return { label, tone: "candidate" };
    case "threat":
      return { label, tone: "threat" };
    case "assessment":
      return { label, tone: "assessment" };
    default:
      return { label, tone: "markdown" };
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
  const gate = canExecuteCloudMapStage(stepId, turnBriefs.value, stepUiContext.value);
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
  if (node.pruned) {
    // 剪枝节点仍可查看详情，但不能作为问答入口。
    cloudMapCitation.value = null;
    guideWarning.value = null;
    flushCloudMapUiState({ focusedResultNodeId: node.id });
    return;
  }
  cloudMapCitation.value = {
    sourceTurnId: node.turnId,
    sourceBlockId: node.blockId,
    content: node.citeContent,
    contentType: node.citeContentType,
  };
  guideWarning.value = null;
  flushCloudMapUiState({ focusedResultNodeId: node.id });
  const nextStep = guideStepAfterAnalysisKind(node.kind);
  if (!nextStep) {
    return;
  }
  cloudMapGuideStepId.value = nextStep;
  flushCloudMapUiState({ guideStepId: nextStep });
  applyGuideQuestionForStep(nextStep);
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
    <header class="cm-guide" title="点选结果图节点会把下一步问题写入左侧输入框；也可点上方步骤">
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
          <small>{{ cloudMapGraphNodeStatusLabel(stepStatuses.find((item) => item.id === step.id)?.status ?? "PENDING") }}</small>
        </button>
      </div>
    </header>
    <Teleport :to="cloudMapGuideHintAnchorEl!" :disabled="!canTeleportGuideHint">
      <aside
        class="cm-guide__panel cm-guide__panel--head"
        :data-status="activeGuideStepStatus"
        :title="cloudMapGraphNodeStatusLabel(activeGuideStepStatus)"
        :aria-label="`${activeGuide.label} 步骤说明`"
      >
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
    </Teleport>

    <div class="cm-main" :class="{ 'has-map': showMapPane, 'map-collapsed': showMapPane && mapCollapsed }">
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
              :data-kind="node.kind"
              :class="{
                'is-on': nodeHighlighted(node),
                'is-related': nodeRelationHighlighted(node),
                'is-dim': nodeDimmed(node),
                'is-pruned': node.pruned,
              }"
              :style="{ left: `${node.x}px`, top: `${node.y}px`, width: `${ANALYSIS_NODE_W}px`, height: `${node.layoutHeight}px` }"
              @click.stop="selectResultNode(node)"
            >
              <span class="cm-result-node__kind">{{ nodeBadgeLabel(node) }}</span>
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
          <p class="cm-graph-inspector__empty-desc">
            在结果图或右侧地图上点选一条（事件 / 轨迹 / 基础设施），右侧展示详情并作为入口引用；选点即完成「事件」步，可进入异常分析。
          </p>
        </div>
        <template v-else>
          <header
            class="cm-graph-inspector__hero"
            :data-tone="inspectorKindMeta(focusedResultNode).tone"
          >
            <span class="cm-graph-inspector__kind-pill">{{ inspectorKindMeta(focusedResultNode).label }}</span>
            <h3>{{ focusedResultNode.title }}</h3>
            <p v-if="focusedResultNode.subtitle" class="cm-graph-inspector__lede">{{ focusedResultNode.subtitle }}</p>
            <p v-if="stepUiContext.entrySelectionActive" class="cm-graph-inspector__entry-ok">
              已选为事件入口，可进行「异常分析」。
            </p>
          </header>
          <div v-if="focusedResultNode.kind === 'assessment'" class="cm-graph-inspector__actions">
            <button type="button" class="cm-graph-inspector__report-btn" @click="openFocusedAssessmentReport">
              查看评估报告
            </button>
            <p v-if="focusedAssessmentReport && !focusedAssessmentReport.ok" class="cm-graph-inspector__report-hint">
              {{ focusedAssessmentReport.message }}
            </p>
          </div>
          <template v-if="focusedTurnStagedCoaInspector">
            <section
              v-if="focusedTurnStagedCoaInspector.judgmentSections.length > 0"
              class="cm-graph-inspector__block"
            >
              <p class="cm-graph-inspector__label">{{ focusedTurnStagedCoaInspector.staffSectionTitle }}</p>
              <div
                v-for="(section, index) in focusedTurnStagedCoaInspector.judgmentSections"
                :key="`judgment_${index}`"
                class="cm-graph-inspector__nested"
              >
                <p class="cm-graph-inspector__sublabel">{{ section.title }}</p>
                <pre class="cm-graph-inspector__nested-body">{{ section.content }}</pre>
              </div>
            </section>
            <section
              v-for="coa in focusedTurnStagedCoaInspector.coaItems"
              :key="`coa_${coa.localId}`"
              class="cm-graph-inspector__block cm-graph-inspector__block--kv"
              :class="{ 'cm-graph-inspector__block--active': coa.active }"
            >
              <p class="cm-graph-inspector__label">{{ coa.label }}</p>
              <p class="cm-graph-inspector__lede">{{ coa.summary }}</p>
              <dl v-if="coa.fields.length > 0" class="cm-graph-inspector__kv">
                <div
                  v-for="entry in coa.fields"
                  :key="`${coa.localId}_${entry.row.key}`"
                  class="cm-graph-inspector__kv-row"
                >
                  <dt>{{ entry.label }}</dt>
                  <dd>
                    <span
                      v-if="entry.chip"
                      class="cm-graph-inspector__kv-chip"
                      :data-tone="entry.chip.tone"
                    >
                      {{ entry.chip.text }}
                    </span>
                    <span v-else class="cm-graph-inspector__kv-val">{{ entry.value }}</span>
                  </dd>
                </div>
              </dl>
              <div
                v-for="(section, secIndex) in coa.sections"
                :key="`${coa.localId}_sec_${secIndex}`"
                class="cm-graph-inspector__nested"
              >
                <p class="cm-graph-inspector__sublabel">{{ section.title || "正文" }}</p>
                <pre class="cm-graph-inspector__nested-body">{{ section.content }}</pre>
              </div>
            </section>
          </template>
          <section
            v-else-if="focusedInspectorFieldGroupsDisplay && focusedInspectorFieldGroupsDisplay.all.length > 0"
            class="cm-graph-inspector__block cm-graph-inspector__block--kv"
          >
            <p class="cm-graph-inspector__label">属性</p>
            <dl class="cm-graph-inspector__kv">
              <div
                v-for="entry in focusedInspectorFieldGroupsDisplay.all"
                :key="`${focusedResultNode.id}_${entry.row.key}`"
                class="cm-graph-inspector__kv-row"
                :class="{ 'is-id': entry.row.key.toLowerCase() === 'sourcenodeid' }"
              >
                <dt>{{ entry.label }}</dt>
                <dd>
                  <span
                    v-if="entry.chip"
                    class="cm-graph-inspector__kv-chip"
                    :data-tone="entry.chip.tone"
                  >
                    {{ entry.chip.text }}
                  </span>
                  <span v-else class="cm-graph-inspector__kv-val">{{ entry.value }}</span>
                </dd>
              </div>
            </dl>
          </section>
          <section v-if="focusedResultNode.threatDetail" class="cm-graph-inspector__block cm-graph-inspector__block--accent">
            <p class="cm-graph-inspector__label">威胁判断 · 可引用</p>
            <pre>{{ focusedResultNode.threatDetail }}</pre>
          </section>
          <section
            v-for="(section, index) in focusedTurnStagedCoaInspector ? [] : (focusedInspectorParsed?.sections ?? [])"
            :key="`${focusedResultNode.id}_sec_${index}`"
            class="cm-graph-inspector__block"
          >
            <p class="cm-graph-inspector__label">{{ section.title || "正文" }}</p>
            <pre>{{ section.content }}</pre>
          </section>
          <section
            v-if="
              !focusedTurnStagedCoaInspector
              && focusedResultNode.kind !== 'assessment'
              && !focusedResultNode.threatDetail
              && (focusedInspectorParsed?.fields.length ?? 0) === 0
              && (focusedInspectorParsed?.sections.length ?? 0) === 0
            "
            class="cm-graph-inspector__block"
          >
            <p class="cm-graph-inspector__label">正文</p>
            <pre>{{ focusedResultNode.citeContent || focusedResultNode.subtitle }}</pre>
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
      <div v-if="showMapPane" class="cm-map-pane">
        <CloudMapMapView
          v-model:collapsed="mapCollapsed"
          :points="points"
          :tracks="tracks"
          :selected-ids="cloudMapFocusedResultNodeId ? points.features.filter((f) => f.properties?.resultNodeId === cloudMapFocusedResultNodeId).map((f) => String(f.properties?.id)) : []"
          :focus-center="focusCenter"
          :unmapped-count="mapUnmappedCount"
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
  --cm-node-event-bg: linear-gradient(180deg, #eef2ff 0%, var(--color-surface) 70%);
  --cm-node-event-border: #a5b4fc;
  --cm-node-sky-bg: linear-gradient(180deg, #f0f9ff 0%, var(--color-surface) 70%);
  --cm-node-sky-border: #7dd3fc;
  --cm-node-warn-bg: linear-gradient(180deg, #fefce8 0%, var(--color-surface) 70%);
  --cm-node-warn-border: #fde047;
  --cm-node-intent-bg: linear-gradient(180deg, #f5f3ff 0%, var(--color-surface) 70%);
  --cm-node-intent-border: #c4b5fd;
  --cm-node-blue-bg: linear-gradient(180deg, #eff6ff 0%, var(--color-surface) 70%);
  --cm-node-blue-border: #93c5fd;
  --cm-node-red-bg: linear-gradient(180deg, #fef2f2 0%, var(--color-surface) 70%);
  --cm-node-red-border: #fca5a5;
  --cm-node-ok-bg: linear-gradient(180deg, #ecfdf5 0%, var(--color-surface) 70%);
  --cm-node-ok-border: #86efac;
  --cm-node-neutral-bg: linear-gradient(180deg, var(--color-surface-muted) 0%, var(--color-surface) 70%);
  --cm-node-neutral-border: var(--color-border-strong);
}
.cm-guide {
  flex-shrink: 0;
  padding: 4px 10px 6px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface-muted);
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 8px;
  min-height: 0;
}
.cm-guide__steps {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-wrap: nowrap;
  gap: 4px;
  overflow-x: auto;
  scrollbar-width: thin;
}
.cm-guide__panel {
  min-width: 0;
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 8px;
  padding: 4px 10px;
  border-radius: 8px;
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  box-shadow: var(--shadow-sm);
  overflow: hidden;
  white-space: nowrap;
}
/**
 * Teleport 到「实时渲染」标题行右侧：不占步骤条宽度，略靠上。
 */
.cm-guide__panel--head {
  flex: 0 1 auto;
  max-width: min(100%, 540px);
  font-size: 12px;
}
/* Teleport 未就绪时提示条暂存在步骤条下方，不占画布 */
.cm-guide__panel--head:only-child {
  margin: 0 10px 6px;
}
.cm-guide__panel[data-status="SUCCEEDED"] {
  border-color: var(--color-success);
  background: var(--color-success-surface);
}
.cm-guide__panel[data-status="RUNNING"],
.cm-guide__panel[data-status="PENDING"] {
  border-color: var(--color-warning);
  background: var(--color-warning-surface);
}
.cm-guide__panel[data-status="FAILED"] {
  border-color: var(--color-danger);
  background: var(--color-danger-surface);
}
.cm-guide__panel-hint {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 12px;
  line-height: 1.25;
  color: var(--color-text-secondary);
}
.cm-guide__panel-sep {
  flex-shrink: 0;
  color: var(--color-border-strong);
  font-weight: 700;
}
.cm-guide__panel-q {
  flex: 0 1 auto;
  min-width: 0;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 38%;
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
  color: var(--color-text-primary);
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
  color: var(--color-warning);
  background: var(--color-warning-surface);
  border: 1px solid var(--color-warning);
}
.cm-guide__panel-alert--warn {
  color: var(--color-danger);
  background: var(--color-danger-surface);
  border: 1px solid var(--color-danger);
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
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-primary) 28%, transparent);
}
.cm-guide__chip[data-status="PENDING"] {
  border-color: var(--color-border);
  background: var(--color-surface-muted);
  color: var(--color-text-secondary);
}
.cm-guide__chip[data-status="SUCCEEDED"] {
  border-color: var(--color-success);
  background: var(--color-success-surface);
}
.cm-guide__chip[data-status="RUNNING"] {
  border-color: var(--color-warning);
  background: var(--color-warning-surface);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-warning) 35%, transparent);
  color: var(--color-text-primary);
}
.cm-guide__chip.is-current {
  border-color: var(--color-warning);
  background: var(--color-warning-surface);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-warning) 35%, transparent);
  color: var(--color-text-primary);
}
.cm-guide__chip.is-review {
  border-color: var(--color-primary);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-primary) 28%, transparent);
}
.cm-guide__chip[data-status="FAILED"] {
  border-color: var(--color-danger);
  background: var(--color-danger-surface);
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
  grid-template-columns: minmax(0, 1.08fr) minmax(300px, 0.92fr);
  grid-template-rows: minmax(0, 1fr);
  grid-template-areas: "workflow map";
  gap: 0;
}
.cm-main.has-map.map-collapsed {
  grid-template-columns: minmax(0, 1fr) 44px;
}
.cm-graph-row {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(260px, 320px);
  overflow: hidden;
}
.cm-main.has-map .cm-graph-row {
  grid-area: workflow;
  min-height: 0;
}
.cm-graph-inspector {
  min-height: 0;
  overflow: auto;
  border-left: 1px solid var(--color-border);
  background: linear-gradient(180deg, var(--color-surface-muted) 0%, var(--color-surface-raised) 120px);
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.cm-graph-inspector__empty {
  margin: auto 0;
  padding: 20px 12px;
  text-align: center;
  border: 1px dashed var(--color-border-strong);
  border-radius: 12px;
  background: var(--color-surface);
}
.cm-graph-inspector__empty-icon {
  display: block;
  font-size: 28px;
  color: var(--color-text-disabled);
  margin-bottom: 8px;
}
.cm-graph-inspector__empty-title {
  margin: 0 0 6px;
  font-size: 15px;
  font-weight: 700;
  color: var(--color-text-primary);
}
.cm-graph-inspector__empty-desc {
  margin: 0;
  font-size: 12px;
  line-height: 1.55;
  color: var(--color-text-muted);
}
.cm-graph-inspector__hero {
  padding: 12px 12px 10px;
  border-radius: 10px;
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  box-shadow: var(--shadow-sm);
  border-left-width: 4px;
}
.cm-graph-inspector__hero[data-tone="event"],
.cm-graph-inspector__hero[data-tone="trajectory"],
.cm-graph-inspector__hero[data-tone="infrastructure"] {
  border-left-color: #3b82f6;
}
.cm-graph-inspector__hero[data-tone="intent"] {
  border-left-color: #8b5cf6;
}
.cm-graph-inspector__hero[data-tone="blue"] {
  border-left-color: #0ea5e9;
}
.cm-graph-inspector__hero[data-tone="red"] {
  border-left-color: #ef4444;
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
  border-left-color: var(--color-success);
  background: linear-gradient(135deg, var(--color-success-surface) 0%, var(--color-surface) 58%);
}
.cm-graph-inspector__hero[data-tone="assessment"] .cm-graph-inspector__kind-pill {
  background: var(--color-success-surface);
  color: var(--color-success);
  border: 1px solid color-mix(in srgb, var(--color-success) 45%, transparent);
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
  border: 1px solid var(--color-success);
  background: var(--color-success-surface);
  color: var(--color-success);
  font-size: 13px;
  font-weight: 650;
  cursor: pointer;
  box-shadow: var(--shadow-sm);
}
.cm-graph-inspector__report-btn:hover {
  border-color: var(--color-success);
  background: color-mix(in srgb, var(--color-success-surface) 65%, var(--color-surface-hover));
}
.cm-graph-inspector__report-hint {
  margin: 0;
  font-size: 12px;
  color: var(--color-warning);
}
.cm-report-overlay {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: color-mix(in srgb, var(--color-page) 55%, transparent);
}
.cm-report-dialog {
  width: min(960px, 100%);
  max-height: min(88vh, 900px);
  overflow: auto;
  border-radius: 12px;
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  color: var(--color-text-primary);
  box-shadow: var(--shadow-lg);
  padding: 16px 18px 20px;
}
.cm-report-dialog__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--color-border);
}
.cm-report-dialog__head h3 {
  margin: 0;
  font-size: 18px;
}
.cm-report-dialog__close {
  border: 1px solid var(--color-border);
  background: var(--color-surface-muted);
  color: var(--color-text-primary);
  border-radius: 6px;
  padding: 4px 10px;
  font-size: 12px;
  cursor: pointer;
}
.cm-report-dialog__err {
  margin: 0;
  color: var(--color-danger);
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
  background: var(--color-surface-active);
  color: var(--color-text-secondary);
}
.cm-graph-inspector__hero[data-tone="event"] .cm-graph-inspector__kind-pill,
.cm-graph-inspector__hero[data-tone="trajectory"] .cm-graph-inspector__kind-pill,
.cm-graph-inspector__hero[data-tone="infrastructure"] .cm-graph-inspector__kind-pill {
  background: #dbeafe;
  color: #1d4ed8;
}
.cm-graph-inspector__hero[data-tone="intent"] .cm-graph-inspector__kind-pill {
  background: #ede9fe;
  color: #6d28d9;
}
.cm-graph-inspector__hero[data-tone="blue"] .cm-graph-inspector__kind-pill {
  background: #e0f2fe;
  color: #0369a1;
}
.cm-graph-inspector__hero[data-tone="red"] .cm-graph-inspector__kind-pill {
  background: #fee2e2;
  color: #b91c1c;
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
  color: var(--color-text-primary);
}
.cm-graph-inspector__lede {
  margin: 8px 0 0;
  font-size: 12px;
  line-height: 1.55;
  color: var(--color-text-muted);
}
.cm-graph-inspector__entry-ok {
  margin: 10px 0 0;
  padding: 6px 8px;
  border-radius: 6px;
  background: var(--color-success-surface);
  border: 1px solid var(--color-success);
  font-size: 12px;
  color: var(--color-success);
  line-height: 1.45;
}
.cm-graph-inspector__label {
  margin: 0 0 8px;
  font-size: 11px;
  font-weight: 750;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--color-text-muted);
}
.cm-graph-inspector__label.is-spaced {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px dashed var(--color-border);
}
.cm-graph-inspector__block {
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--color-border);
  background: var(--color-surface);
}
.cm-graph-inspector__block--kv {
  padding: 12px;
  background: linear-gradient(180deg, var(--color-surface-muted) 0%, var(--color-surface) 48%);
}
.cm-graph-inspector__block--accent {
  border-color: var(--color-danger);
  background: var(--color-danger-surface);
}
.cm-graph-inspector__kv {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 0;
  border: 1px solid var(--color-border-subtle);
  border-radius: 8px;
  overflow: hidden;
  background: var(--color-surface-raised);
}
.cm-graph-inspector__kv-row {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 11px;
  font-size: 12px;
  line-height: 1.45;
  border-bottom: 1px solid var(--color-border-subtle);
}
.cm-graph-inspector__kv-row:last-child {
  border-bottom: none;
}
.cm-graph-inspector__kv-row dt {
  margin: 0;
  font-size: 11px;
  font-weight: 700;
  color: var(--color-text-secondary);
  letter-spacing: 0.02em;
}
.cm-graph-inspector__kv-row dd {
  margin: 0;
  min-width: 0;
}
.cm-graph-inspector__kv-val {
  display: block;
  padding: 6px 8px;
  border-radius: 6px;
  background: var(--color-code-bg);
  border: 1px solid var(--color-border-subtle);
  color: var(--color-code-text);
  word-break: break-word;
  white-space: pre-wrap;
  line-height: 1.55;
}
.cm-graph-inspector__kv-row.is-id .cm-graph-inspector__kv-val {
  font-family: ui-monospace, "Cascadia Code", Consolas, monospace;
  font-size: 10px;
  color: var(--color-text-secondary);
  letter-spacing: 0.02em;
}
.cm-graph-inspector__kv-chip {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 650;
  line-height: 1.5;
  border: 1px solid transparent;
  word-break: break-word;
}
.cm-graph-inspector__kv-chip[data-tone="neutral"] {
  background: var(--color-surface-active);
  color: var(--color-text-secondary);
  border-color: var(--color-border);
}
.cm-graph-inspector__kv-chip[data-tone="ok"] {
  background: var(--color-success-surface);
  color: var(--color-success);
  border-color: var(--color-success);
}
.cm-graph-inspector__kv-chip[data-tone="warn"] {
  background: var(--color-warning-surface);
  color: var(--color-warning);
  border-color: var(--color-warning);
}
.cm-graph-inspector__kv-chip[data-tone="danger"] {
  background: var(--color-danger-surface);
  color: var(--color-danger);
  border-color: var(--color-danger);
}
.cm-graph-inspector__kv-chip[data-tone="info"] {
  background: var(--color-info-surface);
  color: var(--color-info);
  border-color: var(--color-info);
}
.cm-graph-inspector__kv-chip[data-tone="muted"] {
  background: var(--color-surface-muted);
  color: var(--color-text-muted);
  border-color: var(--color-border);
}
.cm-graph-inspector__block pre {
  margin: 0;
  white-space: pre-wrap;
  font-size: 12px;
  line-height: 1.6;
  color: var(--color-text-primary);
  font-family: inherit;
}
.cm-graph-inspector__block--active {
  border-color: var(--color-primary);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-primary) 22%, transparent);
}
.cm-graph-inspector__nested {
  margin-top: 10px;
}
.cm-graph-inspector__nested:first-of-type {
  margin-top: 8px;
}
.cm-graph-inspector__sublabel {
  margin: 0 0 6px;
  font-size: 11px;
  font-weight: 700;
  color: var(--color-text-secondary);
}
.cm-graph-inspector__nested-body {
  margin: 0;
  padding: 8px 9px;
  border-radius: 6px;
  border: 1px solid var(--color-border-subtle);
  background: var(--color-code-bg);
  white-space: pre-wrap;
  font-size: 11px;
  line-height: 1.55;
  color: var(--color-code-text);
  font-family: inherit;
}
.cm-graph-pane {
  position: relative;
  min-height: 0;
  overflow: hidden;
  background: var(--color-surface-muted);
}
.cm-map-pane {
  grid-area: map;
  min-height: 0;
  min-width: 0;
  border-top: none;
  border-left: 1px solid var(--color-border);
  overflow: hidden;
}
.bench__zoom {
  position: absolute;
  z-index: 2;
  display: flex;
  gap: 4px;
  top: 8px;
  left: 8px;
}
.bench__zoom button {
  border: 1px solid var(--color-border);
  border-radius: 6px;
  padding: 4px 10px;
  font-size: 12px;
  background: var(--color-surface);
  color: var(--color-text-primary);
  box-shadow: var(--shadow-sm);
  cursor: pointer;
}
.bench__zoom button:hover {
  background: var(--color-surface-hover);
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
  border: 2px solid var(--color-border-strong);
  border-radius: 8px;
  background: var(--color-surface);
  cursor: pointer;
}
.cm-result-node.is-on {
  border-color: var(--color-primary);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary) 30%, transparent);
}
.cm-result-node.is-related {
  border-color: var(--color-primary-hover);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-primary-hover) 32%, transparent);
}
.cm-result-node.is-dim {
  opacity: 0.38;
}
/* 节点类型底色（与角标语义一致，选中态仍用 is-on 主色描边） */
.cm-result-node[data-kind="event"] {
  background: var(--cm-node-event-bg);
  border-color: var(--cm-node-event-border);
}
.cm-result-node[data-kind="trajectory"],
.cm-result-node[data-kind="infrastructure"] {
  background: var(--cm-node-sky-bg);
  border-color: var(--cm-node-sky-border);
}
.cm-result-node[data-kind="anomaly"],
.cm-result-node[data-kind="threat"] {
  background: var(--cm-node-warn-bg);
  border-color: var(--cm-node-warn-border);
}
.cm-result-node[data-kind="intent"] {
  background: var(--cm-node-intent-bg);
  border-color: var(--cm-node-intent-border);
}
.cm-result-node[data-kind="blue"] {
  background: var(--cm-node-blue-bg);
  border-color: var(--cm-node-blue-border);
}
.cm-result-node[data-kind="red"] {
  background: var(--cm-node-red-bg);
  border-color: var(--cm-node-red-border);
}
.cm-result-node[data-kind="assessment"] {
  background: var(--cm-node-ok-bg);
  border-color: var(--cm-node-ok-border);
}
.cm-result-node[data-kind="assessment"].is-on {
  border-color: var(--color-success);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-success) 35%, transparent);
}
.cm-result-node[data-kind="candidate"],
.cm-result-node[data-kind="markdown"] {
  background: var(--cm-node-neutral-bg);
  border-color: var(--cm-node-neutral-border);
}
.cm-result-node.is-pruned {
  border-style: dashed;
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

/* 深色主题：节点Tint 与侧栏类型标签 */
:global([data-theme="dark"]) .bench {
  --cm-node-event-bg: linear-gradient(180deg, rgb(99 102 241 / 24%) 0%, var(--color-surface) 72%);
  --cm-node-event-border: rgb(129 140 248 / 65%);
  --cm-node-sky-bg: linear-gradient(180deg, rgb(14 165 233 / 20%) 0%, var(--color-surface) 72%);
  --cm-node-sky-border: rgb(56 189 248 / 55%);
  --cm-node-warn-bg: linear-gradient(180deg, rgb(234 179 8 / 18%) 0%, var(--color-surface) 72%);
  --cm-node-warn-border: rgb(250 204 21 / 50%);
  --cm-node-intent-bg: linear-gradient(180deg, rgb(139 92 246 / 22%) 0%, var(--color-surface) 72%);
  --cm-node-intent-border: rgb(167 139 250 / 55%);
  --cm-node-blue-bg: linear-gradient(180deg, rgb(59 130 246 / 22%) 0%, var(--color-surface) 72%);
  --cm-node-blue-border: rgb(96 165 250 / 55%);
  --cm-node-red-bg: linear-gradient(180deg, rgb(239 68 68 / 18%) 0%, var(--color-surface) 72%);
  --cm-node-red-border: rgb(248 113 113 / 50%);
  --cm-node-ok-bg: linear-gradient(180deg, rgb(34 197 94 / 18%) 0%, var(--color-surface) 72%);
  --cm-node-ok-border: rgb(74 222 128 / 45%);
  --cm-node-neutral-bg: linear-gradient(180deg, var(--color-surface-hover) 0%, var(--color-surface) 72%);
  --cm-node-neutral-border: var(--color-border);
}

:global([data-theme="dark"]) .cm-graph-inspector__hero[data-tone="event"] .cm-graph-inspector__kind-pill,
:global([data-theme="dark"]) .cm-graph-inspector__hero[data-tone="trajectory"] .cm-graph-inspector__kind-pill,
:global([data-theme="dark"]) .cm-graph-inspector__hero[data-tone="infrastructure"] .cm-graph-inspector__kind-pill {
  background: rgb(59 130 246 / 28%);
  color: #93c5fd;
}
:global([data-theme="dark"]) .cm-graph-inspector__hero[data-tone="intent"] .cm-graph-inspector__kind-pill,
:global([data-theme="dark"]) .cm-graph-inspector__hero[data-tone="candidate"] .cm-graph-inspector__kind-pill {
  background: rgb(139 92 246 / 28%);
  color: #c4b5fd;
}
:global([data-theme="dark"]) .cm-graph-inspector__hero[data-tone="blue"] .cm-graph-inspector__kind-pill {
  background: rgb(14 165 233 / 28%);
  color: #7dd3fc;
}
:global([data-theme="dark"]) .cm-graph-inspector__hero[data-tone="red"] .cm-graph-inspector__kind-pill,
:global([data-theme="dark"]) .cm-graph-inspector__hero[data-tone="threat"] .cm-graph-inspector__kind-pill {
  background: rgb(239 68 68 / 28%);
  color: #fca5a5;
}
:global([data-theme="dark"]) .cm-graph-inspector__hero[data-tone="assessment"] {
  background: linear-gradient(135deg, rgb(34 197 94 / 18%) 0%, var(--color-surface) 58%);
}
:global([data-theme="dark"]) .cm-graph-inspector__hero[data-tone="assessment"] .cm-graph-inspector__kind-pill {
  background: rgb(34 197 94 / 28%);
  color: #86efac;
  border-color: rgb(74 222 128 / 35%);
}
:global([data-theme="dark"]) .cm-graph-inspector__hero[data-tone="anomaly"] .cm-graph-inspector__kind-pill {
  background: rgb(245 158 11 / 28%);
  color: #fcd34d;
}

[data-theme="dark-navy"] .cm-graph-scroll {
  background: var(--graph-canvas-bg);
}

[data-theme="dark-navy"] .cm-graph-edge:not(.is-on) {
  stroke: var(--graph-edge-stroke);
}

[data-theme="dark-navy"] #cm-arrow path {
  fill: var(--graph-edge-stroke);
}

[data-theme="dark-navy"] .cm-graph-inspector {
  background: var(--color-surface-raised);
}

[data-theme="dark-navy"] :is(.cm-result-node, .cm-graph-inspector__hero) {
  --cm-kind-color: var(--color-text-muted);
  background: var(--color-surface-raised);
  border-color: var(--color-border);
  border-inline-start: 4px solid var(--cm-kind-color);
}

[data-theme="dark-navy"] :is(.cm-result-node, .cm-graph-inspector__hero):is([data-kind="blue"], [data-tone="blue"]) {
  --cm-kind-color: var(--color-primary);
}

[data-theme="dark-navy"] :is(.cm-result-node, .cm-graph-inspector__hero):is(
  [data-kind="event"], [data-kind="trajectory"], [data-kind="infrastructure"],
  [data-tone="event"], [data-tone="trajectory"], [data-tone="infrastructure"]
) {
  --cm-kind-color: var(--color-accent);
}

[data-theme="dark-navy"] :is(.cm-result-node, .cm-graph-inspector__hero):is(
  [data-kind="intent"], [data-kind="candidate"], [data-tone="intent"], [data-tone="candidate"]
) {
  --cm-kind-color: var(--color-analysis);
}

[data-theme="dark-navy"] :is(.cm-result-node, .cm-graph-inspector__hero):is(
  [data-kind="red"], [data-kind="threat"], [data-tone="red"], [data-tone="threat"]
) {
  --cm-kind-color: var(--color-danger);
}

[data-theme="dark-navy"] :is(.cm-result-node, .cm-graph-inspector__hero):is([data-kind="anomaly"], [data-tone="anomaly"]) {
  --cm-kind-color: var(--color-warning);
}

[data-theme="dark-navy"] :is(.cm-result-node, .cm-graph-inspector__hero):is([data-kind="assessment"], [data-tone="assessment"]) {
  --cm-kind-color: var(--color-success);
}

[data-theme="dark-navy"] .cm-graph-inspector__hero[data-tone] .cm-graph-inspector__kind-pill,
[data-theme="dark-navy"] .cm-result-node__kind {
  color: color-mix(in srgb, var(--cm-kind-color) 75%, var(--color-text-primary));
}

[data-theme="dark-navy"] .cm-graph-inspector__hero[data-tone] .cm-graph-inspector__kind-pill {
  background: color-mix(in srgb, var(--cm-kind-color) 16%, var(--color-surface-inset));
  border: 1px solid color-mix(in srgb, var(--cm-kind-color) 45%, var(--color-border));
}

[data-theme="dark-navy"] .cm-result-node.is-related {
  box-shadow: 0 0 0 1px var(--color-accent);
}

[data-theme="dark-navy"] .cm-result-node.is-on {
  background: var(--color-surface-active);
  box-shadow: 0 0 0 2px var(--color-primary);
}

[data-theme="dark-navy"] :is(.cm-guide__panel, .cm-guide__chip)[data-status="RUNNING"] {
  background: var(--color-processing-surface);
  border-color: var(--color-processing);
  box-shadow: none;
}

[data-theme="dark-navy"] .cm-guide__panel-qtag {
  color: var(--color-text-inverse);
}

[data-theme="dark-navy"] .cm-report-dialog {
  background: var(--color-surface-overlay);
  border-color: var(--color-border-strong);
}
</style>
