import type {
  GraphViewData,
  GraphViewEdge,
  GraphViewLayout,
  GraphViewNode,
} from "@/types/graphViewData";

/** 规范化后的空图 */
export const EMPTY_GRAPH_VIEW_DATA: GraphViewData = {
  nodes: [],
  edges: [],
};

/** 业务节点 type → 填充色（Ant Design 5 主色/功能色 + G6 灰） */
export const GRAPH_NODE_TYPE_FILLS: Record<string, string> = {
  satellite: "#1677ff",
  "ground-station": "#52c41a",
  "data-center": "#722ed1",
  communication: "#8c8c8c",
};

/**
 * 读取字符串 id。
 *
 * @param value - 原始字段
 */
function readId(value: unknown): string {
  if (typeof value === "string" && value.trim().length > 0) {
    return value.trim();
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  return "";
}

/**
 * 规范化单个节点（非法项丢弃）。
 *
 * @param raw - 原始对象
 * @param index - 在数组中的下标
 */
function normalizeNode(raw: unknown, index: number): GraphViewNode | null {
  if (raw === null || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const id = readId(record.id) || `node-${index + 1}`;
  const label =
    typeof record.label === "string" && record.label.length > 0
      ? record.label
      : id;
  const type = typeof record.type === "string" ? record.type : undefined;
  const style =
    record.style !== null && typeof record.style === "object"
      ? (record.style as GraphViewNode["style"])
      : undefined;
  const data =
    record.data !== null && typeof record.data === "object"
      ? ({ ...(record.data as Record<string, unknown>) } as Record<string, unknown>)
      : undefined;
  return { id, label, type, style, data };
}

/**
 * 规范化单边。
 *
 * @param raw - 原始边
 * @param index - 下标
 * @param nodeIds - 有效节点 id 集
 */
function normalizeEdge(
  raw: unknown,
  index: number,
  nodeIds: Set<string>,
): GraphViewEdge | null {
  if (raw === null || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const source = readId(record.source);
  const target = readId(record.target);
  if (!source || !target || !nodeIds.has(source) || !nodeIds.has(target)) {
    return null;
  }
  const id = readId(record.id) || `edge-${index + 1}`;
  const label = typeof record.label === "string" ? record.label : undefined;
  const type = typeof record.type === "string" ? record.type : undefined;
  const directed = record.directed === false ? false : true;
  const style =
    record.style !== null && typeof record.style === "object"
      ? (record.style as GraphViewEdge["style"])
      : undefined;
  const data =
    record.data !== null && typeof record.data === "object"
      ? ({ ...(record.data as Record<string, unknown>) } as Record<string, unknown>)
      : undefined;
  return { id, source, target, label, type, directed, style, data };
}

/**
 * 将绑定输入规范化为 graph-view 协议对象。
 *
 * @param input - bindings.data 原始值
 * @returns 合法 GraphViewData
 */
export function normalizeGraphViewData(input: unknown): GraphViewData {
  if (input === null || typeof input !== "object") {
    return { nodes: [], edges: [] };
  }
  const record = input as Record<string, unknown>;
  const rawNodes = Array.isArray(record.nodes) ? record.nodes : [];
  const nodes: GraphViewNode[] = [];
  const seenNodeIds = new Set<string>();

  for (let index = 0; index < rawNodes.length; index += 1) {
    const node = normalizeNode(rawNodes[index], index);
    if (!node || seenNodeIds.has(node.id)) continue;
    seenNodeIds.add(node.id);
    nodes.push(node);
  }

  const rawEdges = Array.isArray(record.edges) ? record.edges : [];
  const edges: GraphViewEdge[] = [];
  const seenEdgeIds = new Set<string>();

  for (let index = 0; index < rawEdges.length; index += 1) {
    const edge = normalizeEdge(rawEdges[index], index, seenNodeIds);
    if (!edge || seenEdgeIds.has(edge.id)) continue;
    seenEdgeIds.add(edge.id);
    edges.push(edge);
  }

  return { nodes, edges };
}

/**
 * 图谱数据轻量指纹，用于判断是否需要重布局。
 *
 * @param data - 规范化后的数据
 */
export function fingerprintGraphViewData(data: GraphViewData): string {
  const nodePart = data.nodes
    .map((n) => `${n.id}|${n.label}|${n.type ?? ""}`)
    .join(";");
  const edgePart = data.edges
    .map((e) => `${e.id}|${e.source}->${e.target}|${e.label ?? ""}`)
    .join(";");
  return `n:${data.nodes.length}:${nodePart}#e:${data.edges.length}:${edgePart}`;
}

/**
 * 克隆图谱数据快照，供 BindingEngine 触发 G6 更新。
 *
 * @param data - 图谱数据
 */
export function cloneGraphViewDataSnapshot(data: GraphViewData): GraphViewData {
  return JSON.parse(JSON.stringify(data)) as GraphViewData;
}

/**
 * 按节点业务 type 解析默认填充色。
 *
 * @param nodeType - 业务 type
 */
export function resolveGraphNodeFill(nodeType: string | undefined): string {
  if (!nodeType) return GRAPH_NODE_TYPE_FILLS.communication ?? "#64748b";
  return GRAPH_NODE_TYPE_FILLS[nodeType] ?? "#64748b";
}

/** 力导向布局中节点碰撞直径（与 graph-view 节点 size 一致） */
const GRAPH_LAYOUT_NODE_SIZE = 32;

/**
 * Manifest 布局枚举 → G6 layout 配置。
 *
 * @param layout - graph-view layout prop
 * @param canvas - 画布尺寸，用于布局中心与斥力范围
 */
export function buildG6LayoutOptions(
  layout: GraphViewLayout,
  canvas?: { width: number; height: number },
): Record<string, unknown> {
  const dimension =
    canvas && canvas.width > 0 && canvas.height > 0
      ? {
          width: canvas.width,
          height: canvas.height,
          center: [canvas.width / 2, canvas.height / 2] as [number, number],
        }
      : {};

  switch (layout) {
    case "hierarchy":
      return { type: "dagre", rankdir: "TB", nodeSep: 48, rankSep: 72, ...dimension };
    case "grid":
      return { type: "grid", preventOverlap: true, nodeSize: GRAPH_LAYOUT_NODE_SIZE, ...dimension };
    case "circular":
      return { type: "circular", preventOverlap: true, nodeSize: GRAPH_LAYOUT_NODE_SIZE, ...dimension };
    case "force":
    default:
      return {
        type: "d3-force",
        preventOverlap: true,
        nodeSize: GRAPH_LAYOUT_NODE_SIZE,
        nodeSpacing: 16,
        linkDistance: 150,
        nodeStrength: -90,
        edgeStrength: 0.45,
        collideStrength: 0.85,
        collideIterations: 3,
        iterations: 120,
        ...dimension,
      };
  }
}