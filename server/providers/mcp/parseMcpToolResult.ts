/**
 * MCP 工具结果解析。
 */
import { z } from "zod";
import type {
  SatelliteDetail,
  SatelliteListResult,
  SatelliteMapDataSnapshot,
  SatelliteMetrics,
  SatelliteRecord,
  SatelliteRegistrySnapshot,
  SatelliteTopologyGraphSnapshot,
  SimulationScenarioDefaults,
} from "../../../shared/data/satelliteProviderTypes.ts";

/**
 * harness-mcp-server `get_satellite_metrics` 返回的静态遥测样本（单星）。
 */
interface HarnessMcpTelemetrySample {
  key: string;
  value: number;
  unit?: string;
  timestamp?: string;
}

/**
 * MCP tools/call 结果（SDK 形状子集）。
 */
export interface McpCallToolResultShape {
  isError?: boolean;
  content?: Array<{ type: string; text?: string }>;
  structuredContent?: unknown;
}

/** 卫星记录模式 */
const satelliteRecordSchema = z
  .object({
    id: z.union([z.string(), z.number()]).transform(String),
    name: z.string(),
    type: z.string(),
    status: z.string(),
  })
  .passthrough();

/** 卫星列表结果模式 */
const listResultSchema = z.object({
  total: z.number(),
  returned: z.number(),
  items: z.array(satelliteRecordSchema),
});

/** 卫星聚合指标结果模式 */
const metricsResultSchema = z.object({
  overview: z.object({
    total: z.number(),
    normal: z.number(),
    abnormal: z.number(),
    coverage: z.number(),
  }),
  typeStats: z.object({
    rows: z.array(z.record(z.string(), z.unknown())),
  }),
  trend: z.object({
    rows: z.array(z.record(z.string(), z.unknown())),
  }),
});

/**
 * 从 MCP Tool 返回体中提取可解析的 JSON 对象。
 *
 * @param result - tools/call 返回值
 */
export function extractJsonPayloadFromMcpResult(result: McpCallToolResultShape): unknown {
  if (result.isError) {
    const text = result.content?.map((c) => c.text ?? "").join("\n").trim();
    throw new Error(text || "MCP Tool 返回 isError");
  }

  if (result.structuredContent !== undefined && result.structuredContent !== null) {
    return result.structuredContent;
  }

  const textParts = result.content
    ?.filter((block) => block.type === "text" && typeof block.text === "string")
    .map((block) => block.text!.trim())
    .filter(Boolean);

  if (!textParts?.length) {
    throw new Error("MCP Tool 未返回 structuredContent 或可解析的 text 内容");
  }

  const combined = textParts.join("\n");
  try {
    return JSON.parse(combined);
  } catch (e) {
    const message = e instanceof Error ? e.message : "JSON 解析失败";
    throw new Error(`MCP Tool text 内容不是合法 JSON: ${message}`);
  }
}

/**
 * 标准化卫星列表 Tool 结果（兼容 items / satellites / rows 字段名）。
 *
 * @param payload - 解析后的 JSON
 */
export function normalizeSatelliteListPayload(payload: unknown): SatelliteListResult {
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    const record = payload as Record<string, unknown>;
    if (Array.isArray(record.items)) {
      return listResultSchema.parse(payload);
    }
    if (Array.isArray(record.satellites)) {
      const items = record.satellites as SatelliteRecord[];
      return listResultSchema.parse({
        total: Number(record.total ?? items.length),
        returned: Number(record.returned ?? items.length),
        items,
      });
    }
    if (Array.isArray(record.rows)) {
      const items = record.rows as SatelliteRecord[];
      return {
        total: Number(record.total ?? items.length),
        returned: items.length,
        items,
      };
    }
  }
  if (Array.isArray(payload)) {
    const items = payload as SatelliteRecord[];
    return {
      total: items.length,
      returned: items.length,
      items,
    };
  }
  throw new Error("卫星列表 MCP 响应缺少 items/satellites/rows 数组");
}

/**
 * 判断卫星状态是否视为「正常/在轨可用」。
 *
 * @param status - 列表行中的 status 字段
 */
function isOperationalSatelliteStatus(status: string): boolean {
  const normalized = status.trim().toLowerCase();
  return (
    normalized === "active" ||
    normalized === "正常" ||
    normalized === "normal" ||
    normalized === "ok"
  );
}

/**
 * 由 `get_satellite_list` 聚合态势大屏所需的 overview / 类型统计 / 趋势（与 harness-mcp-server 列表契约对齐）。
 *
 * @param list - 标准化列表结果（`items` 可为分页子集，`total` 为全库数量）
 */
export function buildSatelliteMetricsFromList(list: SatelliteListResult): SatelliteMetrics {
  const items = list.items;
  const total = list.total;

  let normalInPage = 0;
  for (const item of items) {
    if (isOperationalSatelliteStatus(String(item.status ?? ""))) {
      normalInPage += 1;
    }
  }
  const abnormalInPage = items.length - normalInPage;

  let normal = normalInPage;
  let abnormal = abnormalInPage;
  if (items.length > 0 && total > items.length) {
    const ratio = normalInPage / items.length;
    normal = Math.min(total, Math.round(total * ratio));
    abnormal = total - normal;
  } else if (items.length === 0) {
    normal = 0;
    abnormal = total;
  }

  const typeCounts = new Map<string, number>();
  for (const item of items) {
    const category = String(item.type ?? "未知");
    typeCounts.set(category, (typeCounts.get(category) ?? 0) + 1);
  }

  const coverage = total > 0 ? Math.round((normal / total) * 1000) / 10 : 0;
  const nowLabel = new Date().toISOString().slice(11, 16);

  return {
    overview: { total, normal, abnormal, coverage },
    typeStats: {
      rows: [...typeCounts.entries()].map(([category, count]) => ({ category, count })),
    },
    trend: {
      rows: [{ time: nowLabel, normal, abnormal }],
    },
  };
}

/**
 * 将 harness-mcp-server 单星遥测 Tool 输出映射为 DataSource 可用的指标形状。
 *
 * @param record - 含 `satelliteId` 与 `metrics[]` 的对象
 */
function normalizeHarnessMcpTelemetryMetrics(record: Record<string, unknown>): SatelliteMetrics {
  const samples = record.metrics as HarnessMcpTelemetrySample[];
  const battery =
    samples.find((sample) => sample.key === "batteryPercent")?.value ??
    samples[0]?.value ??
    90;

  const name = typeof record.name === "string" ? record.name : String(record.satelliteId ?? "卫星");

  return {
    overview: {
      total: 1,
      normal: 1,
      abnormal: 0,
      coverage: Math.min(100, Math.max(0, Math.round(battery))),
    },
    typeStats: {
      rows: [{ category: name, count: 1 }],
    },
    trend: {
      rows: samples.map((sample) => ({
        time: sample.timestamp?.slice(11, 16) ?? "12:00",
        normal: Math.round(sample.value),
        abnormal: 0,
        metricKey: sample.key,
        unit: sample.unit,
      })),
    },
  };
}

/**
 * 标准化 metrics Tool 结果（兼容扁平 overview 字段或 metrics 包装）。
 *
 * @param payload - 解析后的 JSON
 */
export function normalizeSatelliteMetricsPayload(payload: unknown): SatelliteMetrics {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("卫星指标 MCP 响应不是对象");
  }
  const record = payload as Record<string, unknown>;

  if (typeof record.satelliteId === "string" && Array.isArray(record.metrics)) {
    return normalizeHarnessMcpTelemetryMetrics(record);
  }

  if (record.overview && record.typeStats && record.trend) {
    return metricsResultSchema.parse(payload);
  }

  if (
    record.metrics &&
    typeof record.metrics === "object" &&
    !Array.isArray(record.metrics)
  ) {
    return metricsResultSchema.parse(record.metrics);
  }

  if (
    typeof record.total === "number" &&
    Array.isArray(record.typeStatsRows ?? record.typeStats)
  ) {
    return metricsResultSchema.parse({
      overview: {
        total: record.total,
        normal: Number(record.normal ?? 0),
        abnormal: Number(record.abnormal ?? 0),
        coverage: Number(record.coverage ?? 0),
      },
      typeStats: {
        rows: (record.typeStatsRows ?? record.typeStats ?? []) as Array<Record<string, unknown>>,
      },
      trend: {
        rows: (record.trendRows ?? record.trend ?? []) as Array<Record<string, unknown>>,
      },
    });
  }

  throw new Error(
    "卫星指标 MCP 响应结构不匹配（需要 overview+typeStats+trend 或可读扁平字段）",
  );
}

/**
 * 标准化卫星详情 Tool 结果。
 *
 * @param payload - 解析后的 JSON
 * @param id - 请求的卫星 id
 */
export function normalizeSatelliteDetailPayload(payload: unknown, id: string): SatelliteDetail {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("卫星详情 MCP 响应不是对象");
  }
  const record = payload as Record<string, unknown>;
  const nested =
    record.satellite && typeof record.satellite === "object"
      ? (record.satellite as Record<string, unknown>)
      : record;

  const base = satelliteRecordSchema.parse({
    id: nested.id ?? id,
    name: nested.name ?? "未知",
    type: nested.type ?? "未知",
    status: nested.status ?? "未知",
    ...nested,
  });

  return {
    ...base,
    description: typeof nested.description === "string" ? nested.description : undefined,
    orbit:
      nested.orbit && typeof nested.orbit === "object"
        ? (nested.orbit as Record<string, unknown>)
        : undefined,
    metrics:
      nested.metrics && typeof nested.metrics === "object"
        ? (nested.metrics as Record<string, unknown>)
        : undefined,
  };
}

/**
 * 将未知值转换为对象记录。
 *
 * @param value - 未知值
 */
function asObjectRecord(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return undefined;
}

/**
 * 标准化 MCP 地图 bundle（featureCollection / trackCollection / regionCollection）。
 *
 * @param payload - tools/call JSON
 */
export function normalizeSatelliteMapBundlePayload(payload: unknown): SatelliteMapDataSnapshot {
  const record = asObjectRecord(payload);
  if (!record) {
    throw new Error("地图 bundle MCP 响应不是对象");
  }
  const featureCollection =
    asObjectRecord(record.featureCollection) ?? asObjectRecord(record.points);
  const trackCollection =
    asObjectRecord(record.trackCollection) ?? asObjectRecord(record.tracks);
  const regionCollection =
    asObjectRecord(record.regionCollection) ?? asObjectRecord(record.regions);
  if (!featureCollection || !trackCollection || !regionCollection) {
    throw new Error("地图 bundle 缺少 featureCollection/trackCollection/regionCollection");
  }
  return { featureCollection, trackCollection, regionCollection };
}

/**
 * 标准化拓扑图谱 Tool 结果。
 *
 * @param payload - tools/call JSON
 */
export function normalizeTopologyGraphPayload(payload: unknown): SatelliteTopologyGraphSnapshot {
  const record = asObjectRecord(payload);
  if (!record) {
    throw new Error("拓扑图谱 MCP 响应不是对象");
  }
  const graph = asObjectRecord(record.graph);
  const nodes = (Array.isArray(record.nodes)
    ? record.nodes
    : graph && Array.isArray(graph.nodes)
      ? graph.nodes
      : undefined) as Array<Record<string, unknown>> | undefined;
  const edges = (Array.isArray(record.edges)
    ? record.edges
    : graph && Array.isArray(graph.edges)
      ? graph.edges
      : undefined) as Array<Record<string, unknown>> | undefined;
  if (!nodes || !edges) {
    throw new Error("拓扑图谱缺少 nodes/edges");
  }
  return { nodes, edges };
}

/**
 * 标准化仿真场景默认参数。
 *
 * @param payload - tools/call JSON
 */
export function normalizeSimulationDefaultsPayload(payload: unknown): SimulationScenarioDefaults {
  const record = asObjectRecord(payload);
  if (!record) {
    throw new Error("仿真默认值 MCP 响应不是对象");
  }
  return {
    startTime: Number(record.startTime ?? 0),
    endTime: Number(record.endTime ?? 60_000),
    defaultPlaybackSpeed: Number(record.defaultPlaybackSpeed ?? record.playbackSpeed ?? 1),
  };
}

/**
 * 将舰队 summary Tool 结果转为 SatelliteMetrics 形状。
 *
 * @param payload - tools/call JSON
 */
export function normalizeFleetSummaryToMetrics(payload: unknown): SatelliteMetrics {
  const record = asObjectRecord(payload);
  if (!record) {
    throw new Error("舰队 summary 不是对象");
  }
  if (record.overview && record.typeStats && record.trend) {
    return normalizeSatelliteMetricsPayload(payload);
  }
  if (record.satelliteOverview && record.satelliteTypeStats && record.satelliteTrend) {
    return normalizeSatelliteMetricsPayload({
      overview: record.satelliteOverview,
      typeStats: record.satelliteTypeStats,
      trend: record.satelliteTrend,
    });
  }
  return normalizeSatelliteMetricsPayload(payload);
}

/**
 * 标准化 get_registry_snapshot 整包响应。
 *
 * @param payload - tools/call JSON
 */
export function normalizeRegistrySnapshotPayload(payload: unknown): SatelliteRegistrySnapshot {
  const record = asObjectRecord(payload);
  if (!record) {
    throw new Error("Registry 快照不是对象");
  }

  const overviewSource =
    asObjectRecord(record.satelliteOverview) ?? asObjectRecord(record.overview);
  const typeStatsSource =
    asObjectRecord(record.satelliteTypeStats) ?? asObjectRecord(record.typeStats);
  const trendSource = asObjectRecord(record.satelliteTrend) ?? asObjectRecord(record.trend);
  const inventorySource =
    asObjectRecord(record.satelliteInventory) ?? asObjectRecord(record.inventory);

  const metrics = normalizeSatelliteMetricsPayload({
    overview: overviewSource,
    typeStats: typeStatsSource,
    trend: trendSource,
  });

  let rows: SatelliteRecord[] = [];
  if (inventorySource && Array.isArray(inventorySource.rows)) {
    rows = inventorySource.rows as SatelliteRecord[];
  } else if (Array.isArray(record.items)) {
    const list = normalizeSatelliteListPayload({
      total: Number(record.total ?? record.items.length),
      returned: record.items.length,
      items: record.items,
    });
    rows = list.items;
  } else {
    throw new Error("Registry 快照缺少 satelliteInventory.rows 或 items");
  }

  const snapshot: SatelliteRegistrySnapshot = {
    satelliteOverview: { ...metrics.overview },
    satelliteTypeStats: { rows: [...metrics.typeStats.rows] },
    satelliteTrend: { rows: [...metrics.trend.rows] },
    satelliteInventory: { rows },
  };

  const mapRaw = record.satelliteMapData ?? record.map;
  if (mapRaw) {
    snapshot.satelliteMapData = normalizeSatelliteMapBundlePayload(mapRaw);
  }

  const graphRaw = record.satelliteTopologyGraph ?? record.topologyGraph ?? record.graph;
  if (graphRaw) {
    snapshot.satelliteTopologyGraph = normalizeTopologyGraphPayload(graphRaw);
  }

  const simRaw = record.simulationScenarioDefaults ?? record.simulationDefaults;
  if (simRaw) {
    snapshot.simulationScenarioDefaults = normalizeSimulationDefaultsPayload(simRaw);
  }

  return snapshot;
}