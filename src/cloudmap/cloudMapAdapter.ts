/**
 * 云图准备态适配。
 * 把工作区表单转成 query_cloudmap_anomalies 入参，并把工具 envelope 读成异常列表。
 * 不调用 MCP，也不在缺坐标时补点。
 */
import type { Feature, FeatureCollection } from "geojson";
import { cloudMapAnomalyQuerySchema } from "./cloudMapQuerySchema.ts";
import type {
  CloudMapAnalysisHandoff,
  CloudMapAnomalyQuery,
  CloudMapAnomalyType,
  CloudMapAnomalyView,
  CloudMapDisplay,
  CloudMapEntity,
  CloudMapLineGeometry,
  CloudMapPointGeometry,
  CloudMapQueryContext,
  CloudMapQueryForm,
  CloudMapQueryStatus,
  CloudMapScenario,
  CloudMapScores,
  CloudMapSelectionState,
  CloudMapThreatLevel,
  CloudMapTrackPoint,
} from "./cloudMapTypes.ts";

/**
 * 已注册的云图工具。
 * 契约草案第 9 节不写死名字；这三个名字来自 harness-mcp-server 的 registerTool。
 */
export const CLOUDMAP_TOOLS = {
  /** 场景默认时间窗和支持的异常类别。 */
  scenario: "get_cloudmap_scenario",
  /** 事件与轨迹异常查询。准备态只调用这个查询工具。 */
  anomalies: "query_cloudmap_anomalies",
  /** 意图候选。确认后的下一阶段入参，准备态不调用。 */
  intent: "get_cloudmap_intent_candidates",
} as const;

/** 表单转查询的结果。 */
export type CloudMapQueryBuildResult =
  | {
      /** 可以发给工具。 */
      ok: true;
      /** 校验后的入参。 */
      query: CloudMapAnomalyQuery;
    }
  | {
      /** 不能发送。 */
      ok: false;
      /** 字段错误。 */
      errors: string[];
    };

/** 工具 envelope 解析结果。 */
export type CloudMapParsedQuery =
  | {
      /** success 且有记录。 */
      status: "success";
      /** 当前页异常。 */
      items: CloudMapAnomalyView[];
      /** 查询上下文。 */
      context: CloudMapQueryContext;
    }
  | {
      /** success 或 partial，但没有记录。 */
      status: "empty";
      /** 空列表。 */
      items: CloudMapAnomalyView[];
      /** 查询上下文。 */
      context: CloudMapQueryContext;
    }
  | {
      /** 工具声明失败，或响应不符合契约。 */
      status: "error";
      /** 可展示的错误。 */
      message: string;
      /** 工具错误码。没有时为 null。 */
      code: string | null;
    };

/**
 * 把表单收成工具入参。空的可选项省略。
 *
 * @param form - 工作区表单
 * @returns 校验通过的查询，或字段错误
 */
export function buildCloudMapAnomalyQuery(form: CloudMapQueryForm): CloudMapQueryBuildResult {
  const draft: Record<string, unknown> = {
    page: 1,
    pageSize: 100,
    sort: [{ field: "observedAt", direction: "desc" }],
  };
  if (form.anomalyTypes.length === 0) {
    return { ok: false, errors: ["至少选择一种异常类型"] };
  }
  draft.anomalyTypes = [...form.anomalyTypes];
  const start = form.timeStart.trim();
  const end = form.timeEnd.trim();
  if ((start && !end) || (!start && end)) {
    return { ok: false, errors: ["时间范围需要同时填写开始和结束"] };
  }
  if (start && end) {
    draft.timeRange = { start, end };
  }
  const keyword = form.keyword.trim();
  if (keyword) {
    draft.keyword = keyword;
  }
  const aircraftTypes = form.aircraftTypes
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  if (aircraftTypes.length > 0) {
    draft.aircraftTypes = aircraftTypes;
  }
  const threatText = form.minThreatScore.trim();
  if (threatText) {
    const score = Number(threatText);
    if (!Number.isFinite(score)) {
      return { ok: false, errors: ["威胁分下限不是数字"] };
    }
    draft.minThreatScore = score;
  }
  if (form.useBbox) {
    const west = Number(form.west);
    const south = Number(form.south);
    const east = Number(form.east);
    const north = Number(form.north);
    if (![west, south, east, north].every((item) => Number.isFinite(item))) {
      return { ok: false, errors: ["bbox 需要西、南、东、北四个数字"] };
    }
    if (west >= east || south >= north) {
      return { ok: false, errors: ["bbox 的西界必须小于东界，南界必须小于北界"] };
    }
    draft.region = { type: "bbox", bbox: [west, south, east, north] };
  }
  const parsed = cloudMapAnomalyQuerySchema.safeParse(draft);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((issue) => `${issue.path.join(".") || "query"}: ${issue.message}`),
    };
  }
  return { ok: true, query: parsed.data };
}

/**
 * 读取场景工具的成功 envelope。
 *
 * @param payload - get_cloudmap_scenario 的 structuredContent
 * @returns 场景
 * @throws 响应不是成功 envelope 或缺少 scenarioId
 */
export function parseCloudMapScenario(payload: unknown): CloudMapScenario {
  const envelope = asRecord(payload, "场景响应");
  if (envelope.status !== "success") {
    throw new Error(readErrorMessage(envelope, "场景工具未返回 success"));
  }
  const data = asRecord(envelope.data, "场景 data");
  if (typeof data.scenarioId !== "string" || !data.scenarioId) {
    throw new Error("场景 data.scenarioId 缺失");
  }
  if (typeof data.name !== "string" || !data.name) {
    throw new Error("场景 data.name 缺失");
  }
  const timeRange = asRecord(data.defaultTimeRange, "场景 defaultTimeRange");
  if (typeof timeRange.start !== "string" || typeof timeRange.end !== "string") {
    throw new Error("场景 defaultTimeRange.start/end 缺失");
  }
  const types = data.supportedAnomalyTypes;
  if (!Array.isArray(types) || types.some((item) => item !== "EVENT" && item !== "TRAJECTORY")) {
    throw new Error("场景 supportedAnomalyTypes 不是 EVENT/TRAJECTORY 数组");
  }
  const dataSource = asRecord(data.dataSource, "场景 dataSource");
  if (typeof dataSource.mock !== "boolean") {
    throw new Error("场景 dataSource.mock 缺失");
  }
  if (typeof dataSource.system !== "string" || typeof dataSource.datasetVersion !== "string") {
    throw new Error("场景 dataSource.system 或 datasetVersion 缺失");
  }
  return {
    scenarioId: data.scenarioId,
    name: data.name,
    contractVersion: typeof envelope.contractVersion === "string" ? envelope.contractVersion : "",
    defaultTimeRange: { start: timeRange.start, end: timeRange.end },
    supportedAnomalyTypes: types,
    dataSource: {
      mock: dataSource.mock,
      system: dataSource.system,
      datasetVersion: dataSource.datasetVersion,
      description: typeof dataSource.description === "string" ? dataSource.description : "",
    },
  };
}

/**
 * 读取异常查询 envelope。
 *
 * @param payload - query_cloudmap_anomalies 的 structuredContent
 * @param filters - 本次提交的过滤器，写入查询上下文
 */
export function parseCloudMapQueryResult(
  payload: unknown,
  filters: CloudMapAnomalyQuery,
): CloudMapParsedQuery {
  let envelope: Record<string, unknown>;
  try {
    envelope = asRecord(payload, "异常查询响应");
  } catch (error) {
    return { status: "error", message: errorMessage(error), code: "DATA_CONTRACT_VIOLATION" };
  }
  if (envelope.status === "error") {
    return {
      status: "error",
      message: readErrorMessage(envelope, "异常查询失败"),
      code: readErrorCode(envelope),
    };
  }
  if (envelope.status !== "success" && envelope.status !== "partial") {
    return {
      status: "error",
      message: `异常查询 status 无法识别: ${String(envelope.status)}`,
      code: "DATA_CONTRACT_VIOLATION",
    };
  }
  try {
    const data = asRecord(envelope.data, "异常查询 data");
    if (!Array.isArray(data.items)) {
      throw new Error("异常查询 data.items 不是数组");
    }
    if (typeof data.querySnapshotId !== "string" || !data.querySnapshotId) {
      throw new Error("异常查询 data.querySnapshotId 缺失");
    }
    if (typeof data.total !== "number") {
      throw new Error("异常查询 data.total 缺失");
    }
    const items = data.items.map((item, index) => readAnomaly(item, index));
    const meta = asRecord(envelope.meta, "异常查询 meta");
    if (typeof meta.mock !== "boolean" || typeof meta.source !== "string") {
      throw new Error("异常查询 meta.mock 或 meta.source 缺失");
    }
    const context: CloudMapQueryContext = {
      tool: "query_cloudmap_anomalies",
      querySnapshotId: data.querySnapshotId,
      filters,
      source: meta.source,
      mock: meta.mock,
      datasetVersion: typeof meta.datasetVersion === "string" ? meta.datasetVersion : null,
      warnings: Array.isArray(meta.warnings)
        ? meta.warnings.filter((item): item is string => typeof item === "string")
        : [],
      total: data.total,
      hasMore: data.hasMore === true,
    };
    if (items.length === 0) {
      return { status: "empty", items, context };
    }
    return { status: "success", items, context };
  } catch (error) {
    return { status: "error", message: errorMessage(error), code: "DATA_CONTRACT_VIOLATION" };
  }
}

/**
 * 只把带真实坐标的异常画成点或线。
 *
 * @param items - 当前页异常
 * @returns 业务点、轨迹，以及没有坐标的 anomalyId
 */
export function anomaliesToMapCollections(items: readonly CloudMapAnomalyView[]): {
  points: FeatureCollection;
  tracks: FeatureCollection;
  unmappedIds: string[];
} {
  const points: Feature[] = [];
  const tracks: Feature[] = [];
  const unmappedIds: string[] = [];
  for (const item of items) {
    const line = lineFromAnomaly(item);
    const point = pointFromAnomaly(item);
    if (line) {
      tracks.push({
        type: "Feature",
        properties: {
          id: item.anomalyId,
          name: item.title,
          kind: "anomaly",
          status: threatStatus(item),
        },
        geometry: { type: "LineString", coordinates: line },
      });
      const aircraftAt = line[line.length - 1];
      if (aircraftAt) {
        points.push(anomalyPointFeature(item, aircraftAt));
      }
      continue;
    }
    if (point) {
      points.push(anomalyPointFeature(item, point));
      continue;
    }
    unmappedIds.push(item.anomalyId);
  }
  return {
    points: { type: "FeatureCollection", features: points },
    tracks: { type: "FeatureCollection", features: tracks },
    unmappedIds,
  };
}

/**
 * 地图点击与列表勾选共用的切换。
 *
 * @param selected - 当前 anomalyId 列表
 * @param anomalyId - 被点击的稳定 ID
 * @returns 新的选择列表
 * @throws anomalyId 为空
 */
export function toggleAnomalyId(selected: readonly string[], anomalyId: string): string[] {
  if (!anomalyId.trim()) {
    throw new Error("anomalyId 不能为空");
  }
  if (selected.includes(anomalyId)) {
    return selected.filter((id) => id !== anomalyId);
  }
  return [...selected, anomalyId];
}

/**
 * 地图点击：切换选择，并记下焦点。不在这里移动相机。
 *
 * @param state - 当前选择
 * @param anomalyId - 地图要素上的 anomalyId
 */
export function syncSelectionFromMapClick(
  state: CloudMapSelectionState,
  anomalyId: string,
): CloudMapSelectionState {
  return {
    selectedAnomalyIds: toggleAnomalyId(state.selectedAnomalyIds, anomalyId),
    focusedAnomalyId: anomalyId,
  };
}

/**
 * 列表点击：切换选择。仍选中时对准它，取消后保留原来的焦点。
 *
 * @param state - 当前选择
 * @param anomalyId - 列表行的 anomalyId
 */
export function syncSelectionFromList(
  state: CloudMapSelectionState,
  anomalyId: string,
): CloudMapSelectionState {
  const selectedAnomalyIds = toggleAnomalyId(state.selectedAnomalyIds, anomalyId);
  return {
    selectedAnomalyIds,
    focusedAnomalyId: selectedAnomalyIds.includes(anomalyId) ? anomalyId : state.focusedAnomalyId,
  };
}

/**
 * 确认开始分析。未选择、没有成功结果、ID 不在当前快照、或已经确认时拒绝。
 *
 * @param input - 当前准备态和本次要冻结的 ID
 */
export function confirmCloudMapAnalysis(input: {
  scenarioId: string | null;
  userQuery: string;
  queryStatus: CloudMapQueryStatus;
  context: CloudMapQueryContext | null;
  anomalies: readonly CloudMapAnomalyView[];
  selectedAnomalyIds: readonly string[];
  existingHandoff: CloudMapAnalysisHandoff | null;
  pending: boolean;
  now: string;
  preparationId: string;
  selectionId: string;
}):
  | { ok: true; handoff: CloudMapAnalysisHandoff }
  | { ok: false; reason: "pending" | "already-confirmed" | "no-selection" | "too-many" | "no-result" | "stale" | "no-scenario"; message: string } {
  if (input.pending) {
    return { ok: false, reason: "pending", message: "分析确认正在提交" };
  }
  if (input.existingHandoff) {
    return { ok: false, reason: "already-confirmed", message: "本次选择已经冻结，请先解除确认" };
  }
  if (!input.scenarioId) {
    return { ok: false, reason: "no-scenario", message: "场景尚未加载" };
  }
  if (input.queryStatus !== "success" || !input.context) {
    return { ok: false, reason: "no-result", message: "需要一次成功的异常查询后才能开始分析" };
  }
  if (input.selectedAnomalyIds.length === 0) {
    return { ok: false, reason: "no-selection", message: "至少选择一条异常" };
  }
  if (input.selectedAnomalyIds.length > 100) {
    return { ok: false, reason: "too-many", message: "一次最多选择 100 条异常" };
  }
  const known = new Set(input.anomalies.map((item) => item.anomalyId));
  const missing = input.selectedAnomalyIds.filter((id) => !known.has(id));
  if (missing.length > 0) {
    return {
      ok: false,
      reason: "stale",
      message: `所选异常不在当前查询快照中: ${missing.join(", ")}`,
    };
  }
  const selectedAnomalyIds = [...input.selectedAnomalyIds];
  return {
    ok: true,
    handoff: {
      preparationId: input.preparationId,
      scenarioId: input.scenarioId,
      userQuery: input.userQuery,
      querySnapshotId: input.context.querySnapshotId,
      selectedAnomalyIds,
      selection: {
        selectionId: input.selectionId,
        selectedAt: input.now,
        selectedBy: "user",
        revision: 1,
      },
      filters: input.context.filters,
      source: {
        tool: "query_cloudmap_anomalies",
        mock: input.context.mock,
        datasetVersion: input.context.datasetVersion,
        system: input.context.source,
      },
      nextStage: "INTENT_ANALYSIS",
      nextTool: "get_cloudmap_intent_candidates",
      nextToolInput: {
        scenarioId: input.scenarioId,
        selectedAnomalyIds,
      },
    },
  };
}

/**
 * 查询进行中时不再发下一次查询。
 *
 * @param status - 当前查询状态
 */
export function canSubmitCloudMapQuery(status: CloudMapQueryStatus): boolean {
  return status !== "loading";
}

/**
 * 取地图相机使用的第一个真实坐标。[经度, 纬度]。没有则返回 null。
 *
 * @param item - 异常
 */
export function firstRenderableCoordinate(item: CloudMapAnomalyView): [number, number] | null {
  const line = lineFromAnomaly(item);
  if (line && line.length > 0) {
    return line[0] ?? null;
  }
  return pointFromAnomaly(item);
}

/**
 * @param value - 未知值
 * @param label - 诊断用字段名
 */
function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} 不是对象`);
  }
  return value as Record<string, unknown>;
}

/**
 * @param error - 捕获的异常
 */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "云图响应无法解析";
}

/**
 * @param envelope - 工具 envelope
 * @param fallback - error.message 缺失时的说明
 */
function readErrorMessage(envelope: Record<string, unknown>, fallback: string): string {
  const error = envelope.error;
  if (error && typeof error === "object" && !Array.isArray(error)) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message) {
      return message;
    }
  }
  return fallback;
}

/**
 * @param envelope - 工具 envelope
 */
function readErrorCode(envelope: Record<string, unknown>): string | null {
  const error = envelope.error;
  if (error && typeof error === "object" && !Array.isArray(error)) {
    const code = (error as { code?: unknown }).code;
    return typeof code === "string" ? code : null;
  }
  return null;
}

/**
 * @param value - items 中的一项
 * @param index - 下标，只用于错误定位
 */
function readAnomaly(value: unknown, index: number): CloudMapAnomalyView {
  const row = asRecord(value, `items[${index}]`);
  if (typeof row.anomalyId !== "string" || !row.anomalyId) {
    throw new Error(`items[${index}].anomalyId 缺失`);
  }
  if (row.anomalyType !== "EVENT" && row.anomalyType !== "TRAJECTORY") {
    throw new Error(`items[${index}].anomalyType 不是 EVENT 或 TRAJECTORY`);
  }
  const source = asRecord(row.source, `items[${index}].source`);
  if (typeof source.system !== "string" || typeof source.recordId !== "string" || typeof source.mock !== "boolean") {
    throw new Error(`items[${index}].source.system/recordId/mock 缺失`);
  }
  const display = readDisplay(row.display, index);
  return {
    anomalyId: row.anomalyId,
    anomalyType: row.anomalyType,
    title: typeof row.title === "string" ? row.title : row.anomalyId,
    summary: typeof row.summary === "string" ? row.summary : "",
    observedAt: typeof row.observedAt === "string" ? row.observedAt : null,
    location: readLocation(row.location, index),
    entity: readEntity(row.entity, index),
    geometry: readLine(row.geometry, index),
    trackPoints: readTrackPoints(row.trackPoints, index),
    scores: readScores(row.scores),
    source: { system: source.system, recordId: source.recordId, mock: source.mock },
    display,
    raw: row.raw && typeof row.raw === "object" && !Array.isArray(row.raw) ? (row.raw as Record<string, unknown>) : {},
  };
}

/**
 * @param value - display
 * @param index - 记录下标
 */
function readDisplay(value: unknown, index: number): CloudMapDisplay {
  const display = asRecord(value, `items[${index}].display`);
  if (typeof display.mapRenderable !== "boolean") {
    throw new Error(`items[${index}].display.mapRenderable 缺失`);
  }
  const kind = display.geometryKind;
  if (kind !== "point" && kind !== "track" && kind !== "polygon" && kind !== "none") {
    throw new Error(`items[${index}].display.geometryKind 无法识别`);
  }
  return { mapRenderable: display.mapRenderable, geometryKind: kind };
}

/**
 * @param value - location
 * @param index - 记录下标
 */
function readLocation(value: unknown, index: number): CloudMapPointGeometry | string | null {
  if (value == null) {
    return null;
  }
  if (typeof value === "string") {
    return value;
  }
  const point = asRecord(value, `items[${index}].location`);
  if (point.type !== "Point" || !Array.isArray(point.coordinates) || point.coordinates.length < 2) {
    throw new Error(`items[${index}].location 既不是地名也不是 Point`);
  }
  const lon = point.coordinates[0];
  const lat = point.coordinates[1];
  if (!isLongitude(lon) || !isLatitude(lat)) {
    throw new Error(`items[${index}].location.coordinates 超出经纬度范围`);
  }
  return { type: "Point", coordinates: [lon, lat] };
}

/**
 * @param value - geometry
 * @param index - 记录下标
 */
function readLine(value: unknown, index: number): CloudMapLineGeometry | null {
  if (value == null) {
    return null;
  }
  const line = asRecord(value, `items[${index}].geometry`);
  if (line.type !== "LineString" || !Array.isArray(line.coordinates)) {
    throw new Error(`items[${index}].geometry 不是 LineString`);
  }
  if (line.coordinates.length < 2) {
    throw new Error(`items[${index}].geometry 少于两个点，不能当作轨迹线`);
  }
  const coordinates = line.coordinates.map((pair, pairIndex) => {
    if (!Array.isArray(pair) || !isLongitude(pair[0]) || !isLatitude(pair[1])) {
      throw new Error(`items[${index}].geometry.coordinates[${pairIndex}] 不是 [经度, 纬度]`);
    }
    return [pair[0], pair[1]] as [number, number];
  });
  return { type: "LineString", coordinates };
}

/**
 * @param value - entity
 * @param index - 记录下标
 */
function readEntity(value: unknown, index: number): CloudMapEntity | null {
  if (value == null) {
    return null;
  }
  const entity = asRecord(value, `items[${index}].entity`);
  if (typeof entity.entityId !== "string" || (entity.entityType !== "article" && entity.entityType !== "aircraft")) {
    throw new Error(`items[${index}].entity.entityId 或 entityType 缺失`);
  }
  return {
    entityId: entity.entityId,
    entityType: entity.entityType,
    name: typeof entity.name === "string" ? entity.name : entity.entityId,
    icao24: typeof entity.icao24 === "string" ? entity.icao24 : undefined,
    callsign: typeof entity.callsign === "string" ? entity.callsign : undefined,
    aircraftType: typeof entity.aircraftType === "string" ? entity.aircraftType : undefined,
  };
}

/**
 * @param value - trackPoints
 * @param index - 记录下标
 */
function readTrackPoints(value: unknown, index: number): CloudMapTrackPoint[] {
  if (value == null) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new Error(`items[${index}].trackPoints 不是数组`);
  }
  return value.map((point, pointIndex) => {
    const row = asRecord(point, `items[${index}].trackPoints[${pointIndex}]`);
    if (!isLatitude(row.latitude) || !isLongitude(row.longitude) || typeof row.timestamp !== "string") {
      throw new Error(`items[${index}].trackPoints[${pointIndex}] 缺少经纬度或时间`);
    }
    return {
      latitude: row.latitude,
      longitude: row.longitude,
      heading: typeof row.heading === "number" ? row.heading : null,
      timestamp: row.timestamp,
      altitudeMeters: typeof row.altitudeMeters === "number" ? row.altitudeMeters : null,
      speedMetersPerSecond: typeof row.speedMetersPerSecond === "number" ? row.speedMetersPerSecond : null,
    };
  });
}

/**
 * @param value - scores。缺失的分数保持 null。
 */
function readScores(value: unknown): CloudMapScores {
  const scores = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  return {
    ruleScore: typeof scores.ruleScore === "number" ? scores.ruleScore : null,
    confidence: typeof scores.confidence === "number" ? scores.confidence : null,
    threatScore: typeof scores.threatScore === "number" ? scores.threatScore : null,
    deviationScore: typeof scores.deviationScore === "number" ? scores.deviationScore : null,
    threatLevel: readThreatLevel(scores.threatLevel),
  };
}

/**
 * @param value - threatLevel
 */
function readThreatLevel(value: unknown): CloudMapThreatLevel | null {
  if (value == null) {
    return null;
  }
  if (value === "LOW" || value === "MEDIUM" || value === "HIGH" || value === "CRITICAL" || value === "UNKNOWN") {
    return value;
  }
  throw new Error(`threatLevel 无法识别: ${String(value)}`);
}

/**
 * 轨迹优先使用 geometry。没有线但有至少两个采样点时，用采样点本身连线。
 * 只有一个点时不生成线。
 *
 * @param item - 异常
 */
function lineFromAnomaly(item: CloudMapAnomalyView): Array<[number, number]> | null {
  if (!item.display.mapRenderable) {
    return null;
  }
  if (item.geometry && item.geometry.coordinates.length >= 2) {
    return item.geometry.coordinates;
  }
  if (item.trackPoints.length >= 2) {
    return item.trackPoints.map((point) => [point.longitude, point.latitude]);
  }
  return null;
}

/**
 * 事件点使用 location Point。轨迹只有一个采样点时画这个点。
 *
 * @param item - 异常
 */
function pointFromAnomaly(item: CloudMapAnomalyView): [number, number] | null {
  if (!item.display.mapRenderable) {
    return null;
  }
  if (item.location && typeof item.location !== "string") {
    return item.location.coordinates;
  }
  if (item.trackPoints.length === 1) {
    const point = item.trackPoints[0];
    if (!point) {
      return null;
    }
    return [point.longitude, point.latitude];
  }
  return null;
}

/**
 * @param item - 异常
 */
/**
 * 事件用感叹号，轨迹用飞机。航向取最后一个采样点。
 *
 * @param item - 异常
 * @param coordinates - [经度, 纬度]
 */
function anomalyPointFeature(
  item: CloudMapAnomalyView,
  coordinates: [number, number],
): Feature {
  const lastHeading = [...item.trackPoints].reverse().find((point) => typeof point.heading === "number")?.heading;
  return {
    type: "Feature",
    properties: {
      id: item.anomalyId,
      name: item.title,
      kind: "anomaly",
      status: threatStatus(item),
      marker: item.anomalyType === "TRAJECTORY" ? "aircraft" : "event",
      heading: lastHeading ?? 0,
    },
    geometry: { type: "Point", coordinates },
  };
}

function threatStatus(item: CloudMapAnomalyView): "abnormal" | "normal" {
  return item.scores.threatLevel === "HIGH" || item.scores.threatLevel === "CRITICAL" ? "abnormal" : "normal";
}

/**
 * @param value - 经度候选
 */
function isLongitude(value: unknown): value is number {
  return typeof value === "number" && value >= -180 && value <= 180;
}

/**
 * @param value - 纬度候选
 */
function isLatitude(value: unknown): value is number {
  return typeof value === "number" && value >= -90 && value <= 90;
}

/**
 * 供界面展示的类别中文。
 *
 * @param type - 异常类别
 */
export function cloudMapAnomalyTypeLabel(type: CloudMapAnomalyType): string {
  return type === "EVENT" ? "事件异常" : "轨迹异常";
}
