/**
 * 卫星列表查询参数（MCP / Provider 通用）。
 */
export interface SatelliteQuery {
  /** 最大返回条数 */
  limit?: number;
  /** 类型筛选 */
  type?: string;
  /** 状态筛选 */
  status?: string;
}

/**
 * 单颗卫星记录（与 DataTable / satelliteInventory 行结构兼容）。
 */
export interface SatelliteRecord {
  id: string;
  name: string;
  type: string;
  status: string;
  [key: string]: unknown;
}

/**
 * get_satellite_list 标准化结果。
 */
export interface SatelliteListResult {
  total: number;
  returned: number;
  items: SatelliteRecord[];
}

/**
 * 指标时间序列查询（与 MCP `get_satellite_metrics` 对齐）。
 */
export interface MetricsQuery {
  /** 卫星目录 id（MCP 必填；未传时可由 MCP_METRICS_SATELLITE_ID 或列表首条兜底） */
  id?: string;
  /** 时间范围描述（由 MCP Server 解释，如 7d） */
  range?: string;
  /** 可选指标键子集；省略则返回全部示例指标 */
  metricKeys?: string[];
}

/**
 * 态势概览（与 satelliteOverview DataSource 一致）。
 */
export interface SatelliteOverviewMetrics {
  total: number;
  normal: number;
  abnormal: number;
  coverage: number;
}

/**
 * get_satellite_metrics 标准化结果。
 */
export interface SatelliteMetrics {
  overview: SatelliteOverviewMetrics;
  typeStats: { rows: Array<Record<string, unknown>> };
  trend: { rows: Array<Record<string, unknown>> };
}

/**
 * 单星详情（MCP get_satellite_detail；字段随 Server 契约可扩展）。
 */
export interface SatelliteDetail extends SatelliteRecord {
  description?: string;
  orbit?: Record<string, unknown>;
  metrics?: Record<string, unknown>;
}

/**
 * Map2D 业务 GeoJSON 快照（对应 satelliteMapData DataSource）。
 */
export interface SatelliteMapDataSnapshot {
  featureCollection: Record<string, unknown>;
  trackCollection: Record<string, unknown>;
  regionCollection: Record<string, unknown>;
}

/**
 * 关系图谱快照（对应 satelliteTopologyGraph）。
 */
export interface SatelliteTopologyGraphSnapshot {
  nodes: Array<Record<string, unknown>>;
  edges: Array<Record<string, unknown>>;
}

/**
 * 仿真场景默认时间窗（写入 simulationState 初始值，playback 仍由前端 Action 驱动）。
 */
export interface SimulationScenarioDefaults {
  startTime: number;
  endTime: number;
  defaultPlaybackSpeed: number;
}

/**
 * 写入前端 DataSource Registry 的快照（不含 uiState / satelliteView / simulationMapView）。
 */
export interface SatelliteRegistrySnapshot {
  satelliteOverview: SatelliteOverviewMetrics;
  satelliteTypeStats: { rows: Array<Record<string, unknown>> };
  satelliteTrend: { rows: Array<Record<string, unknown>> };
  satelliteInventory: { rows: SatelliteRecord[] };
  /** 可选：静态地图点位/轨迹/区域 */
  satelliteMapData?: SatelliteMapDataSnapshot;
  /** 可选：拓扑 nodes/edges */
  satelliteTopologyGraph?: SatelliteTopologyGraphSnapshot;
  /** 可选：时间轴默认范围 */
  simulationScenarioDefaults?: SimulationScenarioDefaults;
}

/**
 * API 刷新响应元信息。
 */
export interface DataRefreshMeta {
  /** 配置的 Provider：mock | mcp */
  provider: DataProviderKind;
  /** 实际数据来源（fallback 时与 provider 不同） */
  effectiveProvider: DataProviderKind;
  /** 是否发生显式配置的 fallback */
  degraded?: boolean;
  /** ISO 时间戳 */
  refreshedAt: string;
  /** 可选说明 */
  message?: string;
}

/** Provider 种类 */
export type DataProviderKind = "mock" | "mcp";

/**
 * 统一业务数据 Provider（服务端实现；浏览器不直接调用）。
 */
export interface DataProvider {
  /** Provider 标识 （mock | mcp） */
  readonly kind: DataProviderKind;
  /** 获取卫星列表 */
  getSatelliteList(params?: SatelliteQuery): Promise<SatelliteListResult>;
  /** 获取卫星详情 */
  getSatelliteDetail(id: string): Promise<SatelliteDetail>;
  /** 获取卫星聚合指标 */
  getSatelliteMetrics(params?: MetricsQuery): Promise<SatelliteMetrics>;
  /**
   * 加载卫星业务快照
   */
  loadRegistrySnapshot(): Promise<SatelliteRegistrySnapshot>;
  /** 释放连接 */
  close?(): Promise<void>;
}