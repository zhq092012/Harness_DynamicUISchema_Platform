import type { FeatureCollection } from "geojson";
import type { CircleLayerSpecification, Map } from "maplibre-gl";
/** 业务点 GeoJSON Source id */
export const BUSINESS_POINTS_SOURCE_ID = "business-points";

/** 业务点圆点图层 id */
export const BUSINESS_POINT_LAYER_ID = "business-point-layer";

/** 业务点名称标签图层 id */
export const BUSINESS_POINT_LABEL_LAYER_ID = "business-point-label-layer";

/** 空 FeatureCollection，避免重复分配 */
export const EMPTY_FEATURE_COLLECTION: FeatureCollection = {
  type: "FeatureCollection",
  features: [],
};

/**
 * 业务点图层显隐 Props。
 */
export interface BusinessPointStyleProps {
  showBusinessPoints: boolean;
  showPointLabels: boolean;
}

/** 是否已为该 Map 实例创建业务点 Source/Layer */
const installedByMap = new WeakMap<Map, boolean>();

/** 上次 setData 的内容指纹，避免无变化时重复 setData */
const dataFingerprintByMap = new WeakMap<Map, string>();

/**
 * 将未知输入规范化为 FeatureCollection。
 *
 * @param input - binding 合并后的 props.geojson
 */
export function normalizeBusinessGeoJson(input: unknown): FeatureCollection {
  if (
    input !== null &&
    typeof input === "object" &&
    (input as FeatureCollection).type === "FeatureCollection" &&
    Array.isArray((input as FeatureCollection).features)
  ) {
    return input as FeatureCollection;
  }
  return EMPTY_FEATURE_COLLECTION;
}

/**
 * 生成轻量指纹，用于判断 FeatureCollection 是否变化。
 *
 * @param collection - 业务 GeoJSON
 */
export function fingerprintFeatureCollection(
  collection: FeatureCollection,
): string {
  const parts: string[] = [];
  for (const feature of collection.features) {
    const id = String(feature.id ?? feature.properties?.id ?? "");
    const geom = feature.geometry;
    const status = String(feature.properties?.status ?? "");
    const name = String(feature.properties?.name ?? "");
    const kind = String(feature.properties?.kind ?? "");
    const coord =
      geom && geom.type === "Point"
        ? `${geom.coordinates[0]},${geom.coordinates[1]}`
        : "";
    parts.push(`${id}|${coord}|${kind}|${status}|${name}`);
  }
  return `${collection.features.length}:${parts.join(";")}`;
}

/**
 * 圆点样式：kind 区分卫星/地面站，status=abnormal 优先红色。
 */
const CIRCLE_PAINT: NonNullable<CircleLayerSpecification["paint"]> = {
  "circle-radius": 7,
  "circle-stroke-width": 1.5,
  "circle-stroke-color": "#ffffff",
  "circle-color": [
    "case",
    ["==", ["get", "status"], "abnormal"],
    "#ef4444",
    [
      "case",
      ["==", ["get", "kind"], "ground-station"],
      "#22c55e",
      "#3b82f6",
    ],
  ],
};

/**
 * 同步业务点与标签图层显隐。
 *
 * @param map - MapLibre 地图
 * @param style - 显隐 Props
 */
export function syncBusinessPointVisibility(
  map: Map,
  style: BusinessPointStyleProps,
): void {
  if (!installedByMap.get(map)) return;

  const pointVis = style.showBusinessPoints ? "visible" : "none";
  const labelVis =
    style.showBusinessPoints && style.showPointLabels ? "visible" : "none";

  if (map.getLayer(BUSINESS_POINT_LAYER_ID)) {
    map.setLayoutProperty(BUSINESS_POINT_LAYER_ID, "visibility", pointVis);
  }
  if (map.getLayer(BUSINESS_POINT_LABEL_LAYER_ID)) {
    map.setLayoutProperty(BUSINESS_POINT_LABEL_LAYER_ID, "visibility", labelVis);
  }
}

/**
 * 幂等创建 Source/Layer，并用 setData 更新业务点（不重建地图）。
 *
 * @param map - MapLibre 地图
 * @param collection - 业务 FeatureCollection
 * @param style - 显隐
 */
export function ensureBusinessPointLayers(
  map: Map,
  collection: FeatureCollection,
  style: BusinessPointStyleProps,
): void {
  if (!map.isStyleLoaded()) return;

  const fingerprint = fingerprintFeatureCollection(collection);
  const prev = dataFingerprintByMap.get(map);

  if (!map.getSource(BUSINESS_POINTS_SOURCE_ID)) {
    map.addSource(BUSINESS_POINTS_SOURCE_ID, {
      type: "geojson",
      data: collection,
    });
    dataFingerprintByMap.set(map, fingerprint);
  } else if (fingerprint !== prev) {
    const src = map.getSource(BUSINESS_POINTS_SOURCE_ID);
    if (src && "setData" in src && typeof src.setData === "function") {
      src.setData(collection);
      dataFingerprintByMap.set(map, fingerprint);
    }
  }

  if (!map.getLayer(BUSINESS_POINT_LAYER_ID)) {
    map.addLayer({
      id: BUSINESS_POINT_LAYER_ID,
      type: "circle",
      source: BUSINESS_POINTS_SOURCE_ID,
      filter: ["==", ["geometry-type"], "Point"],
      paint: CIRCLE_PAINT,
      layout: {
        visibility: style.showBusinessPoints ? "visible" : "none",
      },
    });
  }

  if (!map.getLayer(BUSINESS_POINT_LABEL_LAYER_ID)) {
    map.addLayer({
      id: BUSINESS_POINT_LABEL_LAYER_ID,
      type: "symbol",
      source: BUSINESS_POINTS_SOURCE_ID,
      filter: ["==", ["geometry-type"], "Point"],
      layout: {
        "text-field": ["coalesce", ["get", "name"], ""],
        "text-size": 11,
        "text-anchor": "top",
        "text-offset": [0, 0.85],
        visibility:
          style.showBusinessPoints && style.showPointLabels
            ? "visible"
            : "none",
      },
      paint: {
        "text-color": "#0f172a",
        "text-halo-color": "#ffffff",
        "text-halo-width": 1.5,
      },
    });
  }

  installedByMap.set(map, true);
  syncBusinessPointVisibility(map, style);
}

/**
 * 销毁地图时清理 WeakMap 状态。
 *
 * @param map - MapLibre 实例
 */
export function clearBusinessPointLayerState(map: Map): void {
  installedByMap.delete(map);
  dataFingerprintByMap.delete(map);
}