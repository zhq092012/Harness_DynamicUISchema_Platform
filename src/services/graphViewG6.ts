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
): GraphData {
  return {
    nodes: data.nodes.map((node) => toG6Node(node, display)),
    edges: data.edges.map((edge) => toG6Edge(edge, display)),
  };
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
  const stateMap: Record<ID, string[]> = {};
  for (const node of data.nodes ?? []) {
    if (node.id) stateMap[node.id] = [];
  }
  for (const edge of data.edges ?? []) {
    if (edge.id) stateMap[edge.id] = [];
  }

  if (!selectedNodeId || !Object.hasOwn(stateMap, selectedNodeId)) {
    return stateMap;
  }

  const neighborIds = new Set<string>();
  for (const edge of data.edges ?? []) {
    if (!edge.id) continue;
    const source = String(edge.source ?? "");
    const target = String(edge.target ?? "");
    if (source === selectedNodeId || target === selectedNodeId) {
      stateMap[edge.id] = ["selected"];
      const other = source === selectedNodeId ? target : source;
      if (other) neighborIds.add(other);
    } else {
      stateMap[edge.id] = ["inactive"];
    }
  }

  for (const node of data.nodes ?? []) {
    if (!node.id) continue;
    if (node.id === selectedNodeId) {
      stateMap[node.id] = ["selected"];
    } else if (neighborIds.has(node.id)) {
      stateMap[node.id] = ["neighbor"];
    } else {
      stateMap[node.id] = ["inactive"];
    }
  }
  return stateMap;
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