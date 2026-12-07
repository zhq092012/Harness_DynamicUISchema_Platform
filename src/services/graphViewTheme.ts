import { readThemeCssVar } from "@/theme/readThemeCssVar";

/** graph-view 运行时主题 Token（由 CSS 变量解析） */
export interface GraphViewThemeTokens {
  /** 画布与图表正文字体栈 */
  fontFamily: string;
  /** 节点直径 */
  nodeSize: number;
  /** 节点描边色 */
  nodeStroke: string;
  nodeLineWidth: number;
  /** 节点标签字号 */
  nodeLabelFontSize: number;
  /** 节点标签文字色 */
  nodeLabelFill: string;
  nodeLabelOffsetY: number;
  nodeLabelMaxWidth: number;
  /** 边描边色 */
  edgeStroke: string;
  edgeLineWidth: number;
  edgeLabelFontSize: number;
  edgeLabelFill: string;
  edgeLabelOffsetY: number;
  edgeSelectedLineWidth: number;
  /** 选中高亮色 */
  selectedStroke: string;
  selectedLineWidth: number;
  /** 未选中节点填充/描边弱化透明度 */
  inactiveNodeOpacity: number;
  /** 未选中节点标签透明度（独立于填充，保证深色背景下仍可读） */
  inactiveNodeLabelOpacity: number;
  /** 未选中边描边透明度 */
  inactiveEdgeStrokeOpacity: number;
  /** 未选中边标签文字透明度 */
  inactiveEdgeLabelOpacity: number;
  /** 边标签背景 */
  edgeLabelBackgroundFill: string;
}

const FONT_STACK =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'Noto Sans', 'PingFang SC', 'Microsoft YaHei', sans-serif";

/**
 * 读取 0~1 透明度类 CSS 变量。
 *
 * @param name - 变量名
 * @param fallback - 解析失败时的默认值
 */
function readOpacityThemeVar(name: string, fallback: number): number {
  const raw = readThemeCssVar(name, String(fallback));
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** Node 单测 / 无 DOM 时的 Light 回退 */
export const GRAPH_VIEW_THEME_LIGHT_FALLBACK: GraphViewThemeTokens = {
  fontFamily: FONT_STACK,
  nodeSize: 32,
  /** 与 G6 light 默认一致；线宽为 0 时不影响节点填充 */
  nodeStroke: "#000000",
  nodeLineWidth: 0,
  nodeLabelFontSize: 12,
  nodeLabelFill: "rgba(0, 0, 0, 0.65)",
  nodeLabelOffsetY: 2,
  nodeLabelMaxWidth: 88,
  edgeStroke: "#99ADD1",
  edgeLineWidth: 1,
  edgeLabelFontSize: 11,
  edgeLabelFill: "rgba(0, 0, 0, 0.55)",
  edgeLabelOffsetY: 12,
  edgeSelectedLineWidth: 2.5,
  selectedStroke: "#1677ff",
  selectedLineWidth: 2,
  inactiveNodeOpacity: 0.25,
  inactiveNodeLabelOpacity: 0.55,
  inactiveEdgeStrokeOpacity: 0.2,
  inactiveEdgeLabelOpacity: 0.62,
  edgeLabelBackgroundFill: "#ffffff",
};

/**
 * 从当前文档主题读取 graph-view 视觉 Token。
 */
export function getGraphViewThemeTokens(): GraphViewThemeTokens {
  const base = GRAPH_VIEW_THEME_LIGHT_FALLBACK;
  return {
    fontFamily: FONT_STACK,
    nodeSize: 32,
    nodeStroke: readThemeCssVar("--graph-node-stroke", base.nodeStroke),
    nodeLineWidth: 0,
    nodeLabelFontSize: 12,
    nodeLabelFill: readThemeCssVar("--graph-node-label", base.nodeLabelFill),
    nodeLabelOffsetY: 2,
    nodeLabelMaxWidth: 88,
    edgeStroke: readThemeCssVar("--graph-edge-stroke", base.edgeStroke),
    edgeLineWidth: 1,
    edgeLabelFontSize: 11,
    edgeLabelFill: readThemeCssVar("--graph-edge-label", base.edgeLabelFill),
    edgeLabelOffsetY: 12,
    edgeSelectedLineWidth: 2.5,
    selectedStroke: readThemeCssVar("--graph-selected-stroke", base.selectedStroke),
    selectedLineWidth: 2,
    inactiveNodeOpacity: 0.25,
    inactiveNodeLabelOpacity: readOpacityThemeVar(
      "--graph-inactive-node-label-opacity",
      base.inactiveNodeLabelOpacity,
    ),
    inactiveEdgeStrokeOpacity: readOpacityThemeVar(
      "--graph-inactive-edge-stroke-opacity",
      base.inactiveEdgeStrokeOpacity,
    ),
    inactiveEdgeLabelOpacity: readOpacityThemeVar(
      "--graph-inactive-edge-label-opacity",
      base.inactiveEdgeLabelOpacity,
    ),
    edgeLabelBackgroundFill: readThemeCssVar("--graph-edge-label-bg", base.edgeLabelBackgroundFill),
  };
}

/** @deprecated 使用 getGraphViewThemeTokens()；保留别名避免大范围重命名 */
export const GRAPH_VIEW_THEME = GRAPH_VIEW_THEME_LIGHT_FALLBACK;

/** 图例 / 文案用业务 type → 中文 */
export const GRAPH_NODE_TYPE_LABELS: Record<string, string> = {
  satellite: "卫星",
  "ground-station": "地面站",
  "data-center": "数据中心",
  default: "其他",
};