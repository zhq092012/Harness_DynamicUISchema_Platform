import type {
  Feature,
  FeatureCollection,
  GeoJsonProperties,
  Geometry,
} from "geojson";

/** 世界国界 GeoJSON 静态 URL（经 Vite 代理至 Express 3001） */
export const WORLD_GEOJSON_URL = "/geo/world.geojson";

/**
 * 世界 Admin GeoJSON 加载结果与性能指标。
 */
export interface WorldGeoJsonLoadResult {
  /** 标准化后的 FeatureCollection */
  collection: FeatureCollection;
  /** 有效 Feature 数量 */
  featureCount: number;
  /** 网络/读盘耗时（毫秒） */
  loadMs: number;
  /** JSON 解析与校验耗时（毫秒） */
  parseMs: number;
  /** 校验失败的 Feature 数量 */
  invalidFeatureCount: number;
}

/**
 * 加载状态（供地图组件展示；多实例共享同一份缓存 Promise）。
 */
export interface WorldGeoJsonLoadState {
  status: "idle" | "loading" | "ready" | "error";
  error?: string;
  metrics?: Pick<
    WorldGeoJsonLoadResult,
    "featureCount" | "loadMs" | "parseMs" | "invalidFeatureCount"
  >;
}

/** 单次 flight 缓存，避免 70MB 重复下载与解析 */
let cachedLoad: Promise<WorldGeoJsonLoadResult> | null = null;

/** 最近一次成功的性能指标（扩展矢量瓦片/分块加载时可复用此结构） */
let lastMetrics: WorldGeoJsonLoadResult | null = null;

/**
 * 将顶层 Feature 数组或 FeatureCollection 规范化为 FeatureCollection。
 *
 * @param raw - 解析后的 JSON
 */
export function normalizeToFeatureCollection(raw: unknown): FeatureCollection {
  if (
    raw !== null &&
    typeof raw === "object" &&
    (raw as FeatureCollection).type === "FeatureCollection" &&
    Array.isArray((raw as FeatureCollection).features)
  ) {
    return raw as FeatureCollection;
  }

  if (Array.isArray(raw)) {
    return {
      type: "FeatureCollection",
      features: raw as Feature[],
    };
  }

  throw new Error("world.geojson 顶层必须为 Feature[] 或 FeatureCollection");
}

/**
 * 判断单个 Feature 几何是否可用于 MapLibre fill/line。
 *
 * @param feature - GeoJSON Feature
 */
function isValidAdminFeature(feature: Feature): boolean {
  if (feature.type !== "Feature") return false;
  const geom = feature.geometry;
  if (!geom || typeof geom !== "object") return false;
  if (geom.type !== "Polygon" && geom.type !== "MultiPolygon") return false;
  const coords = (geom as Geometry & { coordinates?: unknown }).coordinates;
  return Array.isArray(coords) && coords.length > 0;
}

/**
 * 校验并过滤 Feature，保留原始 properties。
 *
 * @param features - 待校验列表
 */
function validateFeatures(features: Feature[]): {
  valid: Feature<Geometry, GeoJsonProperties>[];
  invalidCount: number;
} {
  const valid: Feature<Geometry, GeoJsonProperties>[] = [];
  let invalidCount = 0;

  for (const feature of features) {
    if (isValidAdminFeature(feature)) {
      valid.push(feature as Feature<Geometry, GeoJsonProperties>);
    } else {
      invalidCount += 1;
    }
  }

  return { valid, invalidCount };
}

/**
 * 加载并缓存世界 Admin-0 GeoJSON（不写入 Schema / Props）。
 *
 * @returns 标准化 FeatureCollection 与耗时指标
 */
export async function loadWorldAdminGeoJson(): Promise<WorldGeoJsonLoadResult> {
  if (cachedLoad) {
    return cachedLoad;
  }

  cachedLoad = (async (): Promise<WorldGeoJsonLoadResult> => {
    const loadStart = performance.now();
    const response = await fetch(WORLD_GEOJSON_URL);
    if (!response.ok) {
      throw new Error(
        `无法加载 ${WORLD_GEOJSON_URL}（HTTP ${response.status}）`,
      );
    }
    const text = await response.text();
    const loadMs = performance.now() - loadStart;

    const parseStart = performance.now();
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "JSON 解析失败";
      throw new Error(`world.geojson 解析失败: ${msg}`);
    }

    const collection = normalizeToFeatureCollection(json);
    const { valid, invalidCount } = validateFeatures(collection.features);
    const parseMs = performance.now() - parseStart;

    if (valid.length === 0) {
      throw new Error("world.geojson 无有效 Polygon/MultiPolygon Feature");
    }

    const result: WorldGeoJsonLoadResult = {
      collection: { type: "FeatureCollection", features: valid },
      featureCount: valid.length,
      loadMs,
      parseMs,
      invalidFeatureCount: invalidCount,
    };

    lastMetrics = result;
    console.info(
      `[geoJsonService] world Admin-0: features=${result.featureCount} invalid=${invalidCount} loadMs=${loadMs.toFixed(0)} parseMs=${parseMs.toFixed(0)}`,
    );

    return result;
  })();

  cachedLoad.catch(() => {
    cachedLoad = null;
  });

  return cachedLoad;
}

/**
 * 返回最近一次成功加载的性能指标（调试用）。
 */
export function getLastWorldGeoJsonMetrics(): WorldGeoJsonLoadResult | null {
  return lastMetrics;
}

/**
 * 清空缓存（仅测试/开发用）。
 */
export function resetWorldGeoJsonCache(): void {
  cachedLoad = null;
  lastMetrics = null;
}