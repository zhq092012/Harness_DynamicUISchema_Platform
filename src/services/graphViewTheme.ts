/**
 * graph-view 视觉 token：对齐 G6 `light` 主题与 Ant Design 5 默认字号/色值。
 */
export const GRAPH_VIEW_THEME = {
  /** 画布与图表正文字体栈 */
  fontFamily:
    "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'Noto Sans', 'PingFang SC', 'Microsoft YaHei', sans-serif",
  /** 节点直径（与 G6 light node.style.size 一致） */
  nodeSize: 32,
  /** 节点描边（G6 默认细描边） */
  nodeStroke: "#000000",
  nodeLineWidth: 0,
  /** 节点标签：12px、次要文字色 */
  nodeLabelFontSize: 12,
  nodeLabelFill: "rgba(0, 0, 0, 0.65)",
  nodeLabelOffsetY: 2,
  nodeLabelMaxWidth: 88,
  /** 边：G6 light 默认边色 */
  edgeStroke: "#99ADD1",
  edgeLineWidth: 1,
  /** 边标签比节点小一号（节点 12px） */
  edgeLabelFontSize: 11,
  edgeLabelFill: "rgba(0, 0, 0, 0.55)",
  /** 相对边的法向偏移，避免文字压在线上 */
  edgeLabelOffsetY: 12,
  /** 选中关联边：仅加粗线条，不使用 halo */
  edgeSelectedLineWidth: 2.5,
  /** 选中态：Ant Design 主色 */
  selectedStroke: "#1677ff",
  selectedLineWidth: 2,
  inactiveNodeOpacity: 0.25,
} as const;

/** 图例 / 文案用业务 type → 中文 */
export const GRAPH_NODE_TYPE_LABELS: Record<string, string> = {
  satellite: "卫星",
  "ground-station": "地面站",
  "data-center": "数据中心",
  default: "其他",
};