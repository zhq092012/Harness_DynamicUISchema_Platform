/**
 * 云图准备态的业务模型。
 * 字段对齐《云图 MCP 数据契约与 Harness Schema 规范》0.1.0 第 4 节。
 * 这不是 UI Schema v1.0。
 */

/**
 * 异常类别。契约枚举只有 EVENT 与 TRAJECTORY。
 */
export type CloudMapAnomalyType =
  /** 情报或事件异常。 */
  | "EVENT"
  /** 航空器轨迹异常。 */
  | "TRAJECTORY";

/**
 * 契约中的风险等级。缺失时用 null，不用 N/A。
 */
export type CloudMapThreatLevel =
  /** 低。 */
  | "LOW"
  /** 中。 */
  | "MEDIUM"
  /** 高。 */
  | "HIGH"
  /** 严重。 */
  | "CRITICAL"
  /** 上游无法判断。 */
  | "UNKNOWN";

/**
 * GeoJSON Point。coordinates 顺序是 [经度, 纬度]。
 */
export interface CloudMapPointGeometry {
  /** GeoJSON 类型。 */
  type: "Point";
  /** [经度, 纬度]，WGS84。 */
  coordinates: [number, number];
}

/**
 * GeoJSON LineString。至少两个真实采样点才允许存在。
 */
export interface CloudMapLineGeometry {
  /** GeoJSON 类型。 */
  type: "LineString";
  /** 每个顶点为 [经度, 纬度]。 */
  coordinates: Array<[number, number]>;
}

/**
 * 轨迹采样点。纬度、经度分字段，不能和 GeoJSON 坐标顺序混用。
 */
export interface CloudMapTrackPoint {
  /** 纬度。 */
  latitude: number;
  /** 经度。 */
  longitude: number;
  /** 航向，度。未知为 null。 */
  heading: number | null;
  /** ISO-8601 UTC。 */
  timestamp: string;
  /** 高度，米。未知为 null。 */
  altitudeMeters: number | null;
  /** 地速，米/秒。未知为 null。 */
  speedMetersPerSecond: number | null;
}

/**
 * 异常关联实体。
 */
export interface CloudMapEntity {
  /** 稳定实体 ID。 */
  entityId: string;
  /** article 或 aircraft。 */
  entityType: "article" | "aircraft";
  /** 展示名，不是主键。 */
  name: string;
  /** 轨迹 ICAO 地址。 */
  icao24?: string;
  /** 呼号。 */
  callsign?: string;
  /** 机型，对应 aircraftTypes 过滤。 */
  aircraftType?: string;
}

/**
 * 归一化评分。confidence 与 threatScore 的尺度是 0–100。
 */
export interface CloudMapScores {
  /** 规则分。轨迹可以为 null。 */
  ruleScore: number | null;
  /** 置信度，0–100。 */
  confidence: number | null;
  /** 威胁分，0–100。 */
  threatScore: number | null;
  /** 轨迹偏离度。事件可以为 null。 */
  deviationScore: number | null;
  /** 威胁等级。 */
  threatLevel: CloudMapThreatLevel | null;
}

/**
 * 记录来源。mock 由工具响应给出，前端不改写。
 */
export interface CloudMapRecordSource {
  /** 上游系统名，例如 anomaly_event 或 trajectory。 */
  system: string;
  /** 上游记录主键。 */
  recordId: string;
  /** 工具声明这是否为模拟数据。 */
  mock: boolean;
}

/**
 * 地图是否可画。没有坐标时列表仍展示，地图不补点。
 */
export interface CloudMapDisplay {
  /** false 表示没有可画几何。 */
  mapRenderable: boolean;
  /** point、track、polygon 或 none。 */
  geometryKind: "point" | "track" | "polygon" | "none";
}

/**
 * 查询结果中的一条异常。主键是 anomalyId。
 */
export interface CloudMapAnomalyView {
  /** 稳定异常 ID。选择和确认都使用它。 */
  anomalyId: string;
  /** EVENT 或 TRAJECTORY。 */
  anomalyType: CloudMapAnomalyType;
  /** 列表标题。 */
  title: string;
  /** 摘要。 */
  summary: string;
  /** 观测时间，ISO-8601。 */
  observedAt: string | null;
  /** 事件点、地名，或没有位置时的 null。 */
  location: CloudMapPointGeometry | string | null;
  /** 关联实体。 */
  entity: CloudMapEntity | null;
  /** 轨迹线。事件为 null。单点不得被补成线。 */
  geometry: CloudMapLineGeometry | null;
  /** 轨迹采样点。 */
  trackPoints: CloudMapTrackPoint[];
  /** 评分。 */
  scores: CloudMapScores;
  /** 来源。 */
  source: CloudMapRecordSource;
  /** 地图展示提示。 */
  display: CloudMapDisplay;
  /** 源字段，供详情追溯。 */
  raw: Record<string, unknown>;
}

/**
 * bbox 区域。[west, south, east, north]。
 */
export interface CloudMapBBoxRegion {
  /** 区域类型。 */
  type: "bbox";
  /** [西, 南, 东, 北]。 */
  bbox: [number, number, number, number];
}

/**
 * 圆形区域。
 */
export interface CloudMapCircleRegion {
  /** 区域类型。 */
  type: "circle";
  /** 圆心。 */
  center: {
    /** 纬度。 */
    latitude: number;
    /** 经度。 */
    longitude: number;
  };
  /** 半径，米。 */
  radiusMeters: number;
}

/**
 * 多边形区域。coordinates 为 [经度, 纬度]。
 */
export interface CloudMapPolygonRegion {
  /** 区域类型。 */
  type: "polygon";
  /** GeoJSON Polygon。 */
  polygon: {
    /** GeoJSON 类型。 */
    type: "Polygon";
    /** 环，至少 4 个点。 */
    coordinates: Array<Array<[number, number]>>;
  };
}

/**
 * query_cloudmap_anomalies 接受的区域。
 */
export type CloudMapRegion =
  | CloudMapBBoxRegion
  | CloudMapCircleRegion
  | CloudMapPolygonRegion;

/**
 * 发给 query_cloudmap_anomalies 的过滤器。
 * 未填写的可选字段不出现，避免把空字符串发给工具。
 */
export interface CloudMapAnomalyQuery {
  /** 不传表示工具按默认返回两类。准备态界面要求至少勾选一类。 */
  anomalyTypes?: CloudMapAnomalyType[];
  /** ISO-8601 闭区间。 */
  timeRange?: {
    /** 开始。 */
    start: string;
    /** 结束。 */
    end: string;
  };
  /** 空间范围。 */
  region?: CloudMapRegion;
  /** 标题、摘要、实体名匹配。 */
  keyword?: string;
  /** 机型。 */
  aircraftTypes?: string[];
  /** threatScore 下限，0–100。 */
  minThreatScore?: number;
  /** 页码，从 1 开始。 */
  page?: number;
  /** 页大小，1–100。 */
  pageSize?: number;
  /** 只支持 observedAt。 */
  sort?: Array<{
    /** 排序字段。 */
    field: "observedAt";
    /** 方向。 */
    direction: "asc" | "desc";
  }>;
}

/**
 * 工作区里的查询表单。时间用 ISO 字符串，不在这里换成别的字段名。
 */
export interface CloudMapQueryForm {
  /** 用户原文，只留在 Harness 准备态，不作为 MCP 过滤字段。 */
  userQuery: string;
  /** 勾选的异常类别。 */
  anomalyTypes: CloudMapAnomalyType[];
  /** timeRange.start。空字符串表示不传。 */
  timeStart: string;
  /** timeRange.end。空字符串表示不传。 */
  timeEnd: string;
  /** keyword。 */
  keyword: string;
  /** 为 true 时提交 bbox。 */
  useBbox: boolean;
  /** bbox 西界。 */
  west: string;
  /** bbox 南界。 */
  south: string;
  /** bbox 东界。 */
  east: string;
  /** bbox 北界。 */
  north: string;
  /** 逗号分隔的 aircraftTypes。 */
  aircraftTypes: string;
  /** minThreatScore 文本。空字符串表示不传。 */
  minThreatScore: string;
}

/**
 * get_cloudmap_scenario 成功数据里准备态需要的字段。
 */
export interface CloudMapScenario {
  /** 场景 ID。夹具为 cloudmap。 */
  scenarioId: string;
  /** 场景名称。 */
  name: string;
  /** 契约版本。以工具响应为准。 */
  contractVersion: string;
  /** 默认时间窗，用来填表，不当作已经执行的查询。 */
  defaultTimeRange: {
    /** 开始。 */
    start: string;
    /** 结束。 */
    end: string;
  };
  /** 工具声明支持的异常类别。 */
  supportedAnomalyTypes: CloudMapAnomalyType[];
  /** 数据来源说明。 */
  dataSource: {
    /** 工具是否标明为模拟数据。 */
    mock: boolean;
    /** 来源系统。 */
    system: string;
    /** 数据集版本。 */
    datasetVersion: string;
    /** 说明。 */
    description: string;
  };
}

/**
 * 一次查询的上下文。确认分析时冻结其中的 querySnapshotId。
 */
export interface CloudMapQueryContext {
  /** 工具名。 */
  tool: "query_cloudmap_anomalies";
  /** 响应里的查询快照 ID。 */
  querySnapshotId: string;
  /** 本次实际提交的过滤器。 */
  filters: CloudMapAnomalyQuery;
  /** 响应 meta.source。 */
  source: string;
  /** 响应 meta.mock。 */
  mock: boolean;
  /** 响应 meta.datasetVersion。没有则为 null。 */
  datasetVersion: string | null;
  /** 响应警告。 */
  warnings: string[];
  /** 服务端 total。 */
  total: number;
  /** 是否还有下一页。准备态只取当前页。 */
  hasMore: boolean;
}

/**
 * 查询状态。
 */
export type CloudMapQueryStatus =
  /** 尚未查询。 */
  | "idle"
  /** 请求进行中。 */
  | "loading"
  /** 至少返回 0 条且契约可读。空结果另用 empty。 */
  | "success"
  /** 成功但没有异常。 */
  | "empty"
  /** 工具、网络或契约错误。 */
  | "error";

/**
 * 用户确认后冻结的准备态快照。
 * 下一阶段工具是 get_cloudmap_intent_candidates，本阶段不调用。
 */
export interface CloudMapAnalysisHandoff {
  /** 本次准备 ID。 */
  preparationId: string;
  /** 场景 ID。 */
  scenarioId: string;
  /** 确认时的用户原文。 */
  userQuery: string;
  /** 冻结的查询快照。 */
  querySnapshotId: string;
  /** 冻结的异常 ID。副本，不随后续勾选变化。 */
  selectedAnomalyIds: string[];
  /** 选择记录。 */
  selection: {
    /** 选择 ID。 */
    selectionId: string;
    /** 确认时间，ISO-8601。 */
    selectedAt: string;
    /** 由用户确认，不是 Agent 代选。 */
    selectedBy: "user";
    /** 本次确认为第 1 版。 */
    revision: number;
  };
  /** 冻结的过滤器。 */
  filters: CloudMapAnomalyQuery;
  /** 数据来源。mock 取自工具响应。 */
  source: {
    /** 查询工具。 */
    tool: "query_cloudmap_anomalies";
    /** 工具 meta.mock。 */
    mock: boolean;
    /** 数据集版本。 */
    datasetVersion: string | null;
    /** meta.source。 */
    system: string;
  };
  /** 下一阶段名称。只作为接入点，不在本任务执行。 */
  nextStage: "INTENT_ANALYSIS";
  /**
   * 已在 MCP Server 注册的下一工具。
   * 契约草案第 9 节不预设名字；该名字来自当前 harness-mcp-server 的注册结果。
   */
  nextTool: "get_cloudmap_intent_candidates";
  /** 下一工具的入参形状。本阶段不发送。 */
  nextToolInput: {
    /** 场景 ID。 */
    scenarioId: string;
    /** 已确认的异常 ID。 */
    selectedAnomalyIds: string[];
  };
}

/**
 * 列表与地图共用的选择状态。
 */
export interface CloudMapSelectionState {
  /** 当前勾选的 anomalyId。 */
  selectedAnomalyIds: string[];
  /** 地图相机对准的异常。取消勾选后可以仍保留上一个焦点。 */
  focusedAnomalyId: string | null;
}
