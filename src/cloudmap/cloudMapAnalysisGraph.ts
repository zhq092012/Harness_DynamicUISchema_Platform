/**
 * 把 Harness 问答轮次投影成「分析结果图」：每步全部节点上图，引用边只连被选中的那条链。
 * 不展示六步流程条本身。
 */
import type { CloudMapSelectedContext } from "@/agent/types";
import { adaptCloudMapAnswer } from "@/cloudmap/cloudMapTurnAdapter";
import { parseItemDetailsNumberedSections } from "@/cloudmap/cloudMapNodeInspectorParse";
import type { CloudMapAgentTurn } from "@/cloudmap/cloudMapAgentSession";
import {
  cloudMapChatStageTypeLabel,
  cloudMapChatStageLayerIndex,
  inferCloudMapChatStageId,
  type CloudMapChatStageId,
} from "@/cloudmap/cloudMapChatGraph";
import { cloudMapStepLabel } from "@/cloudmap/cloudMapHarnessMessages";

/** 结果图节点在六步链路中的展示类型（与顶部步骤语义一致）。 */
export type CloudMapAnalysisNodeKind =
  /** 事件清单条目 */
  | "event"
  /** 知识库轨迹入口条目 */
  | "trajectory"
  /** 知识库基础设施入口条目 */
  | "infrastructure"
  /** 异常分析条目共用 */
  | "anomaly"
  /** 意图分析 item */
  | "intent"
  /** 蓝方 COA item */
  | "blue"
  /** 红方 COA item */
  | "red"
  /** 评估 item 或报告 */
  | "assessment"
  /** 未匹配到步骤时的 item 兜底 */
  | "candidate"
  /** 威胁判断节点 */
  | "threat"
  /** 非 item 的 Markdown 轮次 */
  | "markdown";

/**
 * 结果图节点角标文案（卡片左上角）。
 *
 * @param kind - 节点类型
 */
export function cloudMapAnalysisNodeKindLabel(kind: CloudMapAnalysisNodeKind): string {
  switch (kind) {
    case "event":
      return "事件";
    case "trajectory":
      return "轨迹";
    case "infrastructure":
      return "基础设施";
    case "anomaly":
      return "异常";
    case "intent":
      return "意图";
    case "blue":
      return "蓝方方案";
    case "red":
      return "红方方案";
    case "assessment":
      return "评估";
    case "threat":
      return "威胁";
    case "candidate":
      return "候选";
    case "markdown":
      return "正文";
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

/**
 * @param userMessage - 本轮用户问题
 */
function nodeKindForAnomalyItemList(userMessage: string): CloudMapAnalysisNodeKind {
  return nodeKindForKnowledgeEntryTurn(userMessage);
}

/**
 * 知识库入口问法（事件步）在结果图上的节点类型。
 *
 * @param userMessage - 用户问题
 */
function nodeKindForKnowledgeEntryTurn(userMessage: string): CloudMapAnalysisNodeKind {
  const text = userMessage.trim();
  if (/有哪些(全部|所有).*轨迹/.test(text)) {
    return "trajectory";
  }
  if (/有哪些(全部|所有).*基础设施/.test(text)) {
    return "infrastructure";
  }
  return "anomaly";
}

/**
 * 结果图角标与顶部六步一致；多步 COA 首步参谋与末步方案同属蓝方/红方等一步。
 *
 * @param chatStageId - 本轮所属六步
 */
function nodeKindForCandidateList(chatStageId: CloudMapChatStageId | null): CloudMapAnalysisNodeKind {
  switch (chatStageId) {
    case "assessment":
      return "assessment";
    case "anomaly":
      return "anomaly";
    case "intent":
      return "intent";
    case "blue":
      return "blue";
    case "red":
      return "red";
    default:
      return "markdown";
  }
}

/**
 * 结果图列号：按六步固定列展示，不随错误引用叠在同一列。
 *
 * @param userMessage - 本轮用户问题
 * @param parentLayer - 引用父节点列号（无法识别步骤时回退为 parent+1）
 */
function resolveTurnDisplayLayer(userMessage: string, parentLayer: number): number {
  const stageId = inferCloudMapChatStageId(userMessage);
  if (stageId) {
    return cloudMapChatStageLayerIndex(stageId);
  }
  return parentLayer + 1;
}

/** 图右侧说明区展示的章节。 */
export interface CloudMapAnalysisPanelSection {
  /** 章节标题。 */
  title: string;
  /** 章节正文。 */
  content: string;
}

/** 分析结果图中的一个节点。 */
export interface CloudMapAnalysisGraphNode {
  /** 图内唯一 id。 */
  id: string;
  /** 来源轮次。 */
  turnId: string;
  /** 适配块 id。 */
  blockId: string;
  /** 节点类型。 */
  kind: CloudMapAnalysisNodeKind;
  /** 卡片角标文案；未设时用 kind 默认（如事件、红方方案）。 */
  badgeLabel?: string;
  /** 主标题。 */
  title: string;
  /** 副标题或摘要。 */
  subtitle: string;
  /** 送入下一轮引用的原文。 */
  citeContent: string;
  /** 引用形态。 */
  citeContentType: CloudMapSelectedContext["contentType"];
  /** 层级，用于布局。 */
  layer: number;
  /** 布局 x。 */
  x: number;
  /** 布局 y。 */
  y: number;
  /** 布局用高度，与卡片实际占位一致，避免长标题叠在一起。 */
  layoutHeight: number;
  /** 是否被剪枝（候选）。 */
  pruned: boolean;
  /** 用于提取坐标的原文片段。 */
  geoSource: string;
  /** 威胁节点选中时，侧栏展示的其它异常分析章节。 */
  panelSections: CloudMapAnalysisPanelSection[];
  /** 威胁节点在侧栏展示的威胁判断全文。 */
  threatDetail: string | null;
}

/** 父子引用边。 */
export interface CloudMapAnalysisGraphEdge {
  /** 起点节点 id。 */
  from: string;
  /** 终点节点 id。 */
  to: string;
}

/** 布局常量。 */
const NODE_W = 172;
const NODE_H = 76;
const GAP_X = 96;
const GAP_Y = 20;
const PAD = 32;

/**
 * 从轮次构建分析结果图。
 *
 * @param turns - 当前会话轮次
 */
export function buildCloudMapAnalysisGraph(turns: readonly CloudMapAgentTurn[]): {
  nodes: CloudMapAnalysisGraphNode[];
  edges: CloudMapAnalysisGraphEdge[];
  width: number;
  height: number;
} {
  const nodes: CloudMapAnalysisGraphNode[] = [];
  const edges: CloudMapAnalysisGraphEdge[] = [];

  for (const turn of turns) {
    if (turn.status !== "success" || !turn.assistantMessage.trim()) {
      continue;
    }
    let parentId = resolveParentNodeId(turn.selectedContext, nodes);
    if (!parentId) {
      parentId = resolveChainTipParent(turn.userMessage, nodes, edges);
    }
    const parentLayer = parentId ? (nodes.find((item) => item.id === parentId)?.layer ?? 0) : -1;
    const layer = resolveTurnDisplayLayer(turn.userMessage, parentLayer);
    const adapted = adaptCloudMapAnswer(turn.assistantMessage, { userMessage: turn.userMessage });
    const chatStageId = inferCloudMapChatStageId(turn.userMessage);
    const stepBadge = cloudMapStepLabel(turn.userMessage);
    const stageTypeLabel = cloudMapChatStageTypeLabel(chatStageId);
    const typeBadge = stageTypeLabel ? `type: ${stageTypeLabel}` : undefined;
    const created: CloudMapAnalysisGraphNode[] = [];
    const candidateLists = adapted.blocks.filter((block): block is Extract<typeof block, { type: "candidate-list" }> => block.type === "candidate-list");

    for (const block of adapted.blocks) {
      if (block.type === "event-list") {
        const entryKind = nodeKindForKnowledgeEntryTurn(turn.userMessage);
        const listKind = entryKind === "anomaly" ? "event" : entryKind;
        for (const event of block.events) {
          created.push(makeNode({
            turnId: turn.turnId,
            blockId: event.localId,
            kind: listKind,
            title: event.title,
            subtitle: Object.values(event.fields).slice(0, 2).join(" · "),
            citeContent: event.raw,
            citeContentType: "markdown",
            layer,
            pruned: false,
            geoSource: event.raw,
          }));
        }
      } else if (block.type === "candidate-list") {
        const listOrdinal = candidateLists.indexOf(block);
        const isFinalCoaList = listOrdinal === candidateLists.length - 1;
        const listKind = nodeKindForCandidateList(chatStageId);
        const isAssessment = listKind === "assessment";
        const listBadge = listKind === "markdown" ? stepBadge : undefined;
        /** 同一步内多条方案（含参谋 item）同一列并列，不用 listOrdinal 拉出「前后」列。 */
        const itemLayer = layer;
        for (const item of block.items) {
          const confidenceLabel = item.confidence !== null ? `置信度 ${item.confidence}` : "";
          const numberedSections = !isFinalCoaList
            ? parseItemDetailsNumberedSections(item.details)
            : [];
          const node = makeNode({
            turnId: turn.turnId,
            blockId: item.localId,
            kind: listKind,
            badgeLabel: typeBadge ?? listBadge,
            title: item.summary || item.localId,
            subtitle: isAssessment
              ? [confidenceLabel, fieldFromItemRaw(item.raw, "riskLevel")].filter(Boolean).join(" · ")
              : !isFinalCoaList && block.stageTitle
                ? (block.stageTitle.match(/·\s*([^】]+)/)?.[1]?.trim() ?? block.stageTitle)
                : item.details.slice(0, 80),
            citeContent: item.raw,
            citeContentType: "text",
            layer: itemLayer,
            pruned: item.pruned,
            geoSource: item.raw,
            panelSections: numberedSections.map((section) => ({
              title: section.title,
              content: section.content,
            })),
          });
          created.push(node);
        }
      } else if (block.type === "anomaly-item-list") {
        const listKind = nodeKindForAnomalyItemList(turn.userMessage);
        for (const item of block.items) {
          created.push(makeNode({
            turnId: turn.turnId,
            blockId: item.localId,
            kind: listKind,
            badgeLabel: typeBadge,
            title: item.title,
            subtitle: item.anomalyPoint ?? item.raw.slice(0, 80),
            citeContent: item.raw,
            citeContentType: "markdown",
            layer,
            pruned: false,
            geoSource: item.raw,
          }));
        }
      } else if (block.type === "anomaly-analysis") {
        const level = block.threat.content.match(/威胁等级[：:]\s*([^\n]+)/)?.[1]?.trim();
        created.push(makeNode({
          turnId: turn.turnId,
          blockId: block.threat.localId,
          kind: "threat",
          badgeLabel: typeBadge ?? "异常分析",
          title: "威胁判断",
          subtitle: level ?? block.threat.content.slice(0, 72),
          citeContent: block.threat.raw,
          citeContentType: "markdown",
          layer,
          pruned: false,
          geoSource: block.threat.raw,
          panelSections: block.sections.map((section) => ({
            title: section.heading,
            content: section.content,
          })),
          threatDetail: block.threat.raw,
        }));
      } else if (block.type === "markdown") {
        const markdownKind: CloudMapAnalysisNodeKind = chatStageId === "assessment"
          ? "assessment"
          : chatStageId === "anomaly"
            ? "anomaly"
            : chatStageId === "intent"
              ? "intent"
              : "markdown";
        created.push(makeNode({
          turnId: turn.turnId,
          blockId: block.id,
          kind: markdownKind,
          badgeLabel: typeBadge ?? stepBadge,
          title: chatStageId === "assessment"
            ? (turn.userMessage.slice(0, 20) || "评估报告")
            : stepBadge,
          subtitle: block.content.slice(0, 80),
          citeContent: block.content,
          citeContentType: "markdown",
          layer,
          pruned: false,
          geoSource: block.content,
          panelSections: [],
          threatDetail: null,
        }));
      }
    }

    nodes.push(...created);
    if (parentId && created.length > 0) {
      for (const node of created) {
        edges.push({ from: parentId, to: node.id });
      }
    }
  }

  layoutNodes(nodes);
  const width = Math.max(PAD * 2 + NODE_W, ...nodes.map((node) => node.x + NODE_W + PAD));
  const height = Math.max(
    PAD * 2 + NODE_H,
    ...nodes.map((node) => node.y + node.layoutHeight + PAD),
    PAD * 2 + NODE_H,
  );
  return { nodes, edges, width, height };
}

/**
 * @param raw - item 原文
 * @param name - 字段名
 */
function fieldFromItemRaw(raw: string, name: string): string | null {
  const match = raw.match(new RegExp(`^${name}:\\s*(.+)$`, "m"));
  return match?.[1]?.trim() ?? null;
}

/**
 * @param input - 节点字段
 */
function makeNode(input: {
  turnId: string;
  blockId: string;
  kind: CloudMapAnalysisNodeKind;
  title: string;
  subtitle: string;
  citeContent: string;
  citeContentType: CloudMapSelectedContext["contentType"];
  layer: number;
  pruned: boolean;
  geoSource: string;
  panelSections?: CloudMapAnalysisPanelSection[];
  threatDetail?: string | null;
  badgeLabel?: string;
}): CloudMapAnalysisGraphNode {
  return {
    id: `${input.turnId}|${input.blockId}`,
    turnId: input.turnId,
    blockId: input.blockId,
    kind: input.kind,
    badgeLabel: input.badgeLabel,
    title: input.title,
    subtitle: input.subtitle,
    citeContent: input.citeContent,
    citeContentType: input.citeContentType,
    layer: input.layer,
    x: 0,
    y: 0,
    layoutHeight: NODE_H,
    pruned: input.pruned,
    geoSource: input.geoSource,
    panelSections: input.panelSections ?? [],
    threatDetail: input.threatDetail ?? null,
  };
}

/**
 * @param selected - 本轮发送时的引用
 * @param nodes - 已生成的图节点
 */
function resolveParentNodeId(
  selected: CloudMapSelectedContext | null,
  nodes: readonly CloudMapAnalysisGraphNode[],
): string | null {
  if (!selected) {
    return null;
  }
  const turnId = selected.sourceTurnId.trim();
  const blockId = selected.sourceBlockId?.trim();
  if (blockId) {
    const byId = nodes.find((node) => node.turnId === turnId && node.blockId === blockId);
    if (byId) {
      return byId.id;
    }
  }
  const needle = selected.content.trim();
  if (!needle) {
    return null;
  }
  const sameTurn = nodes.filter((node) => node.turnId === turnId);
  const exact = sameTurn.find((node) => node.citeContent.trim() === needle);
  if (exact) {
    return exact.id;
  }
  const byContent = sameTurn.find(
    (node) => node.citeContent.includes(needle) || needle.includes(node.citeContent.slice(0, Math.min(needle.length, 120))),
  );
  return byContent?.id ?? null;
}

/**
 * 上一步无法精确解析引用时，取上一列链路上最近一个已连出的节点作为父节点。
 *
 * @param userMessage - 本轮用户问题
 * @param nodes - 已有节点
 * @param edges - 已有边
 */
function resolveChainTipParent(
  userMessage: string,
  nodes: readonly CloudMapAnalysisGraphNode[],
  edges: readonly CloudMapAnalysisGraphEdge[],
): string | null {
  const stageId = inferCloudMapChatStageId(userMessage);
  if (!stageId || stageId === "events") {
    return null;
  }
  const prevLayer = cloudMapChatStageLayerIndex(stageId) - 1;
  if (prevLayer < 0) {
    return null;
  }
  const prevNodes = nodes.filter((node) => node.layer === prevLayer);
  if (prevNodes.length === 0) {
    return null;
  }
  const outgoing = new Set(edges.map((edge) => edge.from));
  const tips = prevNodes.filter((node) => outgoing.has(node.id));
  if (tips.length === 1) {
    return tips[0]?.id ?? null;
  }
  const turnOrder = new Map<string, number>();
  nodes.forEach((node, index) => {
    if (!turnOrder.has(node.turnId)) {
      turnOrder.set(node.turnId, index);
    }
  });
  const sorted = [...prevNodes].sort((a, b) => (turnOrder.get(a.turnId) ?? 0) - (turnOrder.get(b.turnId) ?? 0));
  return sorted[sorted.length - 1]?.id ?? null;
}

/**
 * 按层纵向排布节点。
 *
 * @param nodes - 待布局节点
 */
function layoutNodes(nodes: CloudMapAnalysisGraphNode[]): void {
  const layers = new Map<number, CloudMapAnalysisGraphNode[]>();
  for (const node of nodes) {
    const bucket = layers.get(node.layer) ?? [];
    bucket.push(node);
    layers.set(node.layer, bucket);
  }
  for (const [layer, row] of layers.entries()) {
    let y = PAD;
    for (const node of row) {
      node.layoutHeight = estimateLayoutHeight(node);
      node.x = PAD + layer * (NODE_W + GAP_X);
      node.y = y;
      y += node.layoutHeight + GAP_Y;
    }
  }
}

/**
 * 按标题与摘要行数估算节点高度（与界面字号、宽度一致）。
 *
 * @param node - 图节点
 */
function estimateLayoutHeight(node: CloudMapAnalysisGraphNode): number {
  const charsPerLine = 12;
  const titleLines = Math.max(1, Math.ceil(node.title.length / charsPerLine));
  const subtitleLines = node.subtitle
    ? Math.min(2, Math.ceil(node.subtitle.length / charsPerLine))
    : 0;
  const kindRow = 14;
  const padding = 20;
  const gaps = 8;
  const body = kindRow + padding + gaps + titleLines * 18 + subtitleLines * 16;
  return Math.max(NODE_H, body);
}

/**
 * @param node - 图节点
 */
export function nodeCenter(node: CloudMapAnalysisGraphNode): { cx: number; cy: number } {
  return { cx: node.x + NODE_W / 2, cy: node.y + node.layoutHeight / 2 };
}

/** 节点连线锚点（画布坐标）。 */
export interface CloudMapNodeAnchor {
  /** x */
  x: number;
  /** y */
  y: number;
}

/**
 * 按层级取出口/入口瞄点：右侧列连到左侧列，同列则上下相连，减少穿过卡片中心。
 *
 * @param from - 边起点节点
 * @param to - 边终点节点
 * @param nodeWidth - 卡片宽度
 */
export function resolveAnalysisEdgeAnchors(
  from: CloudMapAnalysisGraphNode,
  to: CloudMapAnalysisGraphNode,
  nodeWidth: number = NODE_W,
): { start: CloudMapNodeAnchor; end: CloudMapNodeAnchor } {
  const fromCy = from.y + from.layoutHeight / 2;
  const toCy = to.y + to.layoutHeight / 2;
  if (to.x >= from.x + nodeWidth * 0.4) {
    return {
      start: { x: from.x + nodeWidth, y: fromCy },
      end: { x: to.x, y: toCy },
    };
  }
  if (from.x >= to.x + nodeWidth * 0.4) {
    return {
      start: { x: from.x, y: fromCy },
      end: { x: to.x + nodeWidth, y: toCy },
    };
  }
  const fromCx = from.x + nodeWidth / 2;
  const toCx = to.x + nodeWidth / 2;
  if (to.y >= from.y + from.layoutHeight) {
    return {
      start: { x: fromCx, y: from.y + from.layoutHeight },
      end: { x: toCx, y: to.y },
    };
  }
  if (from.y >= to.y + to.layoutHeight) {
    return {
      start: { x: fromCx, y: from.y },
      end: { x: toCx, y: to.y + to.layoutHeight },
    };
  }
  if (toCy >= fromCy) {
    return {
      start: { x: from.x + nodeWidth, y: fromCy },
      end: { x: to.x, y: toCy },
    };
  }
  return {
    start: { x: from.x + nodeWidth, y: fromCy },
    end: { x: to.x, y: toCy },
  };
}

/**
 * 生成沿列间隙走的三次贝塞尔路径，供 SVG path 使用。
 *
 * @param from - 起点节点
 * @param to - 终点节点
 * @param nodeWidth - 卡片宽度
 */
export function buildAnalysisEdgePath(
  from: CloudMapAnalysisGraphNode,
  to: CloudMapAnalysisGraphNode,
  nodeWidth: number = NODE_W,
): string {
  const { start, end } = resolveAnalysisEdgeAnchors(from, to, nodeWidth);
  const span = Math.abs(end.x - start.x);
  const bend = Math.max(56, span * 0.55);
  const cx1 = start.x + (end.x >= start.x ? bend : -bend);
  const cx2 = end.x + (end.x >= start.x ? -bend : bend);
  return `M ${start.x} ${start.y} C ${cx1} ${start.y}, ${cx2} ${end.y}, ${end.x} ${end.y}`;
}

/**
 * 从焦点沿引用边逆向追溯到根，高亮整条上游链（含焦点与链上连线）。
 *
 * @param focusId - 当前选中节点
 * @param edges - 图中的父子边（from 引用来源 → to 本轮产出）
 */
export function collectAnalysisGraphHighlightToRoot(
  focusId: string,
  edges: readonly CloudMapAnalysisGraphEdge[],
): { nodeIds: Set<string>; edgeKeys: Set<string> } {
  const nodeIds = new Set<string>([focusId]);
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const edge of edges) {
      if (nodeIds.has(edge.to) && !nodeIds.has(edge.from)) {
        nodeIds.add(edge.from);
        expanded = true;
      }
    }
  }
  const edgeKeys = new Set<string>();
  for (const edge of edges) {
    if (nodeIds.has(edge.from) && nodeIds.has(edge.to)) {
      edgeKeys.add(`${edge.from}|${edge.to}`);
    }
  }
  return { nodeIds, edgeKeys };
}

export const ANALYSIS_NODE_W = NODE_W;
export const ANALYSIS_NODE_H = NODE_H;
