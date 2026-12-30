/**
 * GraphView G6 服务
 */
import type { GraphData, EdgeData, ID, NodeData } from "@antv/g6";
import {
  buildG6LayoutOptions,
  resolveGraphNodeFill,
} from "@/services/graphViewData";
import { getGraphViewThemeTokens } from "@/services/graphViewTheme";
import type {
  GraphViewData,
  GraphViewLayout,
  GraphViewNode,
  GraphViewEdge,
} from "@/types/graphViewData";

/**
 * GraphView 显示控制（与 Props 子集一致）。
 */
export interface GraphViewDisplayOptions {
  showNodeLabels: boolean;
  showEdgeLabels: boolean;
}

/**
 * 将 Harness 节点转为 G6 NodeData（业务 data 放在 data 字段，非 G6 实例）。
 *
 * @param node - 协议节点
 * @param display - 标签显隐
 */
function toG6Node(node: GraphViewNode, display: GraphViewDisplayOptions): NodeData {
  /**
   * 获取主题 token
   */
  const theme = getGraphViewThemeTokens();
  /**
   * 获取节点填充颜色
   */
  const fill = node.style?.fill ?? resolveGraphNodeFill(node.type);
  /**
   * 获取节点大小
   */
  const size = node.style?.size ?? theme.nodeSize;
  /**
   * 返回 G6 NodeData
   */
  return {
    id: node.id,
    type: "circle",
    style: {
      size,
      fill,
      stroke: node.style?.stroke ?? theme.nodeStroke,
      lineWidth: node.style?.stroke ? 1 : theme.nodeLineWidth,
      labelText: display.showNodeLabels ? node.label : "",
      labelFill: theme.nodeLabelFill,
      labelFontSize: theme.nodeLabelFontSize,
      labelFontFamily: theme.fontFamily,
      labelPlacement: "bottom",
      labelOffsetY: theme.nodeLabelOffsetY,
      labelMaxWidth: theme.nodeLabelMaxWidth,
      labelWordWrap: true,
      labelBackground: false,
    },
    data: {
      harnessLabel: node.label,
      harnessType: node.type ?? "",
      harnessPayload: node.data ?? {},
    },
  };
}

/**
 * 将 Harness 边转为 G6 EdgeData。
 *
 * @param edge - 协议边
 * @param display - 标签显隐
 */
function toG6Edge(edge: GraphViewEdge, display: GraphViewDisplayOptions): EdgeData {
  const theme = getGraphViewThemeTokens();
  const stroke = edge.style?.stroke ?? theme.edgeStroke;
  const lineWidth = edge.style?.lineWidth ?? theme.edgeLineWidth;
  return {
    id: edge.id,
    source: edge.source,
    target: edge.target,
    style: {
      stroke,
      lineWidth,
      halo: false,
      endArrow: edge.directed !== false,
      labelText: display.showEdgeLabels && edge.label ? edge.label : "",
      labelFill: theme.edgeLabelFill,
      labelFontSize: theme.edgeLabelFontSize,
      labelFontFamily: theme.fontFamily,
      labelPlacement: "center",
      labelAutoRotate: true,
      labelOffsetX: 0,
      labelOffsetY: theme.edgeLabelOffsetY,
      labelBackground: true,
      labelBackgroundFill: theme.edgeLabelBackgroundFill,
      labelBackgroundOpacity: 0.92,
      labelBackgroundPadding: [2, 4, 2, 4] as [number, number, number, number],
      labelBackgroundLineWidth: 0,
    },
    data: {
      harnessType: edge.type ?? "",
      harnessDirected: edge.directed !== false,
      harnessPayload: edge.data ?? {},
    },
  };
}

/**
 * Harness graph-view 数据 → G6 GraphData。
 *
 * @param data - 规范化图谱
 * @param display - 显示选项
 */
export function toG6GraphData(
  data: GraphViewData,
  display: GraphViewDisplayOptions,
  showCombos = false,
): GraphData {
  return {
    nodes: data.nodes.map((node) => ({ ...toG6Node(node, display), ...(showCombos && node.combo ? { combo: node.combo } : {}) })),
    edges: data.edges.map((edge) => toG6Edge(edge, display)),
    ...(showCombos ? { combos: (data.combos ?? []).map(combo => ({ id: combo.id, style: { labelText: combo.label, fill: "#3b82f6", fillOpacity: 0.08, stroke: "#3b82f6", lineWidth: 1, labelFill: getGraphViewThemeTokens().nodeLabelFill } })) } : {}),
  };
}

/** 检索/高亮状态优先级：选中 > 关联 > 弱化 */
const GRAPH_HIGHLIGHT_PRIORITY: Record<string, number> = {
  selected: 3,
  neighbor: 2,
  inactive: 1,
};

/** 检索最大深度，与示例图谱五层关系一致 */
export const GRAPH_SEARCH_MAX_DEPTH = 5;

function setHigherState(
  stateMap: Record<ID, string[]>,
  id: ID,
  state: string,
): void {
  const current = stateMap[id]?.[0] ?? "";
  if ((GRAPH_HIGHLIGHT_PRIORITY[state] ?? 0) > (GRAPH_HIGHLIGHT_PRIORITY[current] ?? 0)) {
    stateMap[id] = [state];
  }
}

/**
 * 按节点名称、ID、类型或业务数据检索匹配节点。
 *
 * @param data - G6 图数据
 * @param query - 检索词
 */
export function matchGraphSearchNodeIds(data: GraphData, query: string): string[] {
  const keyword = query.trim().toLowerCase();
  if (!keyword) return [];
  const matched: string[] = [];
  for (const node of data.nodes ?? []) {
    if (!node.id) continue;
    const payload = node.data?.harnessPayload;
    const searchable = [
      node.id,
      String(node.data?.harnessLabel ?? ""),
      String(node.data?.harnessType ?? ""),
      payload && typeof payload === "object" ? JSON.stringify(payload) : "",
    ].join(" ").toLowerCase();
    if (searchable.includes(keyword)) matched.push(node.id);
  }
  return matched;
}

/**
 * 计算高亮状态映射：检索匹配节点 + 指定深度的层级关系，以及选中节点及其直接关联节点高亮。
 *
 * @param data - G6 图数据
 * @param options - 选中节点、检索词与检索深度
 */
export function buildGraphHighlightStates(
  data: GraphData,
  options: {
    selectedNodeId?: string | null;
    searchQuery?: string;
    searchDepth?: number;
  },
): Record<ID, string[]> {
  const stateMap: Record<ID, string[]> = {};
  for (const node of data.nodes ?? []) {
    if (node.id) stateMap[node.id] = [];
  }
  for (const edge of data.edges ?? []) {
    if (edge.id) stateMap[edge.id] = [];
  }

  const matchedIds = matchGraphSearchNodeIds(data, options.searchQuery ?? "");
  const selectedId = options.selectedNodeId && Object.hasOwn(stateMap, options.selectedNodeId)
    ? options.selectedNodeId
    : null;
  const depth = Math.max(1, Math.min(GRAPH_SEARCH_MAX_DEPTH, Math.floor(options.searchDepth ?? 1)));

  const adjacency = new Map<string, Array<{ neighbor: string; edgeId: string }>>();
  for (const edge of data.edges ?? []) {
    if (!edge.id) continue;
    const source = String(edge.source ?? "");
    const target = String(edge.target ?? "");
    if (!source || !target) continue;
    if (!adjacency.has(source)) adjacency.set(source, []);
    if (!adjacency.has(target)) adjacency.set(target, []);
    adjacency.get(source)!.push({ neighbor: target, edgeId: edge.id });
    adjacency.get(target)!.push({ neighbor: source, edgeId: edge.id });
  }

  /**
   * 从根节点按广度优先扩展至指定深度，沿途节点与边一起高亮。
   */
  const expandFrom = (roots: Iterable<string>, maxDepth: number): void => {
    const visited = new Set<string>(roots);
    let frontier = [...roots];
    for (let level = 0; level < maxDepth && frontier.length > 0; level += 1) {
      const next: string[] = [];
      for (const current of frontier) {
        for (const link of adjacency.get(current) ?? []) {
          setHigherState(stateMap, link.edgeId, "selected");
          if (visited.has(link.neighbor)) continue;
          visited.add(link.neighbor);
          setHigherState(stateMap, link.neighbor, "neighbor");
          next.push(link.neighbor);
        }
      }
      frontier = next;
    }
    for (const root of roots) setHigherState(stateMap, root, "selected");
  };

  if (matchedIds.length > 0) expandFrom(matchedIds, depth);
  if (selectedId) expandFrom([selectedId], 1);

  if (matchedIds.length > 0 || selectedId) {
    for (const id of Object.keys(stateMap)) {
      if (stateMap[id].length === 0) stateMap[id] = ["inactive"];
    }
  }
  return stateMap;
}

/**
 * 计算选中节点时的元素状态映射：选中节点、直接关联节点与关联边高亮，其余弱化。
 *
 * @param data - G6 图数据
 * @param selectedNodeId - 选中节点 id 或 null
 */
export function buildGraphSelectionStates(
  data: GraphData,
  selectedNodeId: string | null,
): Record<ID, string[]> {
  return buildGraphHighlightStates(data, { selectedNodeId });
}

/**
 * 构建 G6 Graph 初始化选项中的 node/edge 状态样式。
 */
export function graphViewG6ElementOptions(): {
  node: Record<string, unknown>;
  edge: Record<string, unknown>;
} {
  const theme = getGraphViewThemeTokens();
  return {
    node: {
      state: {
        selected: {
          stroke: theme.selectedStroke,
          lineWidth: theme.selectedLineWidth,
          halo: true,
          haloStroke: theme.selectedStroke,
          haloLineWidth: 12,
          haloStrokeOpacity: 0.15,
          labelFontSize: theme.nodeLabelFontSize,
          labelFontWeight: 600,
        },
        neighbor: {
          stroke: theme.selectedStroke,
          lineWidth: theme.selectedLineWidth,
          halo: true,
          haloStroke: theme.selectedStroke,
          haloLineWidth: 6,
          haloStrokeOpacity: 0.08,
          labelFontSize: theme.nodeLabelFontSize,
          labelFontWeight: 500,
        },
        inactive: {
          fillOpacity: theme.inactiveNodeOpacity,
          strokeOpacity: theme.inactiveNodeOpacity,
          labelFill: theme.nodeLabelFill,
          labelFillOpacity: theme.inactiveNodeLabelOpacity,
        },
      },
    },
    edge: {
      style: {
        halo: false,
      },
      state: {
        selected: {
          halo: false,
          stroke: theme.selectedStroke,
          lineWidth: theme.edgeSelectedLineWidth,
        },
        inactive: {
          halo: false,
          strokeOpacity: theme.inactiveEdgeStrokeOpacity,
          labelFill: theme.edgeLabelFill,
          labelFillOpacity: theme.inactiveEdgeLabelOpacity,
          labelBackgroundFill: theme.edgeLabelBackgroundFill,
          labelBackgroundOpacity: 0.92,
        },
      },
    },
  };
}

/**
 * 组合 G6 布局配置。
 *
 * @param layout - 布局类型
 * @param canvas - 画布尺寸
 */
export function resolveG6Layout(
  layout: GraphViewLayout,
  canvas?: { width: number; height: number },
): Record<string, unknown> {
  return buildG6LayoutOptions(layout, canvas);
}

/**
 * 根据 G6 节点 data 构造 node-click 事件载荷。
 *
 * @param nodeId - 节点 id
 * @param nodeData - G6 节点 data 字段
 */
export function buildGraphNodeClickPayload(
  nodeId: string,
  nodeData: Record<string, unknown> | undefined,
): {
  nodeId: string;
  label: string;
  type: string;
  data: Record<string, unknown>;
} {
  const label =
    typeof nodeData?.harnessLabel === "string" ? nodeData.harnessLabel : nodeId;
  const type =
    typeof nodeData?.harnessType === "string" ? nodeData.harnessType : "";
  const data =
    nodeData?.harnessPayload !== null && typeof nodeData?.harnessPayload === "object"
      ? (nodeData.harnessPayload as Record<string, unknown>)
      : {};
  return { nodeId, label, type, data };
}

/**
 * 根据 G6 边 data 构造 edge-click 事件载荷。
 *
 * @param edgeId - 边 id
 * @param source - 源
 * @param target - 目标
 * @param edgeData - G6 边 data
 */
export function buildGraphEdgeClickPayload(
  edgeId: string,
  source: string,
  target: string,
  edgeData: Record<string, unknown> | undefined,
): {
  edgeId: string;
  source: string;
  target: string;
  type: string;
  data: Record<string, unknown>;
} {
  const type =
    typeof edgeData?.harnessType === "string" ? edgeData.harnessType : "";
  const data =
    edgeData?.harnessPayload !== null && typeof edgeData?.harnessPayload === "object"
      ? (edgeData.harnessPayload as Record<string, unknown>)
      : {};
  return { edgeId, source, target, type, data };
}
