/**
 * Harness graph-view 节点样式（业务层，非 G6 实例字段）。
 */
export interface GraphViewNodeStyle {
  /** 节点填充色 */
  fill?: string;
  /** 节点描边色 */
  stroke?: string;
  /** 节点尺寸（直径，像素） */
  size?: number;
}

/**
 * Harness graph-view 边样式。
 */
export interface GraphViewEdgeStyle {
  /** 边颜色 */
  stroke?: string;
  /** 边宽度 */
  lineWidth?: number;
}

/**
 * graph-view 协议节点。
 */
export interface GraphViewNode {
  /** 唯一节点 id */
  id: string;
  /** 展示名称 */
  label: string;
  /** 业务类型（如 satellite / ground-station / data-center） */
  type?: string;
  /** 所属组合 id */
  combo?: string;
  /** 业务扩展样式 */
  style?: GraphViewNodeStyle;
  /** 业务数据，不含 G6 内部对象 */
  data?: Record<string, unknown>;
}

/**
 * graph-view 协议边。
 */
export interface GraphViewEdge {
  /** 唯一边 id */
  id: string;
  /** 源节点 id */
  source: string;
  /** 目标节点 id */
  target: string;
  /** 边标签 */
  label?: string;
  /** 关系类型 */
  type?: string;
  /** 是否为有向边；默认 true */
  directed?: boolean;
  style?: GraphViewEdgeStyle;
  data?: Record<string, unknown>;
}

/**
 * graph-view 绑定数据根结构。
 */
export interface GraphViewData {
  nodes: GraphViewNode[];
  edges: GraphViewEdge[];
  combos?: GraphViewCombo[];
}

export interface GraphViewCombo {
  id: string;
  label: string;
}

/** 支持的布局类型（Manifest 枚举与之一致） */
export type GraphViewLayout = "force" | "hierarchy" | "dagre" | "compact-box" | "dendrogram" | "mindmap" | "combo-force" | "grid" | "circular";
