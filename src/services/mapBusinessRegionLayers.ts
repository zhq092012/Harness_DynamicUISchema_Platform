import type { FeatureCollection } from "geojson";
import type {
  FillLayerSpecification,
  LineLayerSpecification,
  Map,
  SymbolLayerSpecification,
} from "maplibre-gl";
import { BUSINESS_TRACK_LAYER_ID } from "@/services/mapBusinessTrackLayers";

/** 区域 GeoJSON Source id */
export const BUSINESS_REGIONS_SOURCE_ID = "business-regions";

/** 区域填充图层 id */
export const BUSINESS_REGION_FILL_LAYER_ID = "business-region-fill";

/** 区域边界图层 id */
export const BUSINESS_REGION_LINE_LAYER_ID = "business-region-line";

/** 区域名称标签图层 id */
export const BUSINESS_REGION_LABEL_LAYER_ID = "business-region-label";

/** 空区域 FeatureCollection */
export const EMPTY_REGION_COLLECTION: FeatureCollection = {
  type: "FeatureCollection",
  features: [],
};

/**
 * 区域图层显隐 Props。
 */
export interface BusinessRegionStyleProps {
  /** 是否显示区域填充与边界 */
  showRegions: boolean;
  /** 是否显示区域名称 */
  showRegionLabels: boolean;
}

/** 是否已为该 Map 实例创建区域 Source/Layer */
const installedByMap = new WeakMap<Map, boolean>();

interface PendingBusinessRegions {
  collection: FeatureCollection;
  style: BusinessRegionStyleProps;
  sequence: number;
}

const pendingByMap = new WeakMap<Map, PendingBusinessRegions>();
const flushScheduledByMap = new WeakMap<Map, boolean>();
let businessRegionSequence = 0;

const selectedRegionIdByMap = new WeakMap<Map, string | null>();

/**
 * 规范化区域 GeoJSON 输入。
 *
 * @param input - bindings.regions
 */
export function normalizeBusinessRegionGeoJson(input: unknown): FeatureCollection {
  if (
    input !== null &&
    typeof input === "object" &&
    (input as FeatureCollection).type === "FeatureCollection" &&
    Array.isArray((input as FeatureCollection).features)
  ) {
    return input as FeatureCollection;
  }
  return EMPTY_REGION_COLLECTION;
}

/**
 * 区域集合轻量指纹。
 *
 * @param collection - 区域 GeoJSON
 */
export function fingerprintRegionCollection(collection: FeatureCollection): string {
  const parts: string[] = [];
  for (const feature of collection.features) {
    const id = String(feature.properties?.id ?? feature.id ?? "");
    const name = String(feature.properties?.name ?? "");
    const geom = feature.geometry;
    const kind = geom?.type ?? "";
    parts.push(`${id}|${name}|${kind}`);
  }
  return `${collection.features.length}:${parts.join(";")}`;
}

/**
 * 区域要素 id 表达式（属性 id 与 GeoJSON feature.id 均可）。
 */
export function regionFeatureIdExpression(): unknown[] {
  return ["coalesce", ["to-string", ["get", "id"]], ["to-string", ["id"]]];
}

/**
 * 选中区域判断表达式。
 *
 * @param selectedRegionId - 当前选中区域 id
 */
function selectedRegionMatch(selectedRegionId: string | null): unknown[] {
  if (!selectedRegionId) return ["literal", false];
  return ["==", regionFeatureIdExpression(), selectedRegionId];
}

/**
 * 区域填充 paint（支持 properties.color / fillOpacity；选中加亮）。
 *
 * @param selectedRegionId - 选中区域
 */
function buildRegionFillPaint(
  selectedRegionId: string | null,
): NonNullable<FillLayerSpecification["paint"]> {
  const selected = selectedRegionMatch(selectedRegionId);
  const baseColor = ["coalesce", ["get", "color"], "#3388ff"] as unknown;
  return {
    "fill-color": [
      "case",
      selected,
      "#f59e0b",
      baseColor,
    ],
    "fill-opacity": [
      "case",
      selected,
      0.35,
      ["coalesce", ["get", "fillOpacity"], 0.25],
    ],
  } as unknown as NonNullable<FillLayerSpecification["paint"]>;
}

/**
 * 区域边界 paint。
 *
 * @param selectedRegionId - 选中区域
 */
function buildRegionLinePaint(
  selectedRegionId: string | null,
): NonNullable<LineLayerSpecification["paint"]> {
  const selected = selectedRegionMatch(selectedRegionId);
  const lineColor = [
    "coalesce",
    ["get", "lineColor"],
    ["get", "color"],
    "#3388ff",
  ] as unknown;
  return {
    "line-color": ["case", selected, "#d97706", lineColor],
    "line-width": [
      "case",
      selected,
      ["+", ["coalesce", ["get", "lineWidth"], 2], 2],
      ["coalesce", ["get", "lineWidth"], 2],
    ],
    "line-opacity": 1,
  } as unknown as NonNullable<LineLayerSpecification["paint"]>;
}

const POLYGON_GEOMETRY_FILTER = [
  "in",
  ["geometry-type"],
  ["literal", ["Polygon", "MultiPolygon"]],
] as const;

/**
 * 区域名称标签图层 filter：`all` 的子项必须是完整表达式，不能展开 `in` 运算符数组。
 *
 * @returns MapLibre symbol layer filter
 */
export function buildBusinessRegionLabelFilter(): SymbolLayerSpecification["filter"] {
  return [
    "all",
    ["in", ["geometry-type"], ["literal", ["Polygon", "MultiPolygon"]]],
    ["!=", ["get", "showLabel"], false],
  ];
}

/**
 * 同步区域选中高亮（只更新 paint，不 setData）。
 *
 * @param map - MapLibre
 * @param selectedRegionId - 选中 id 或 null
 */
export function syncBusinessRegionSelection(
  map: Map,
  selectedRegionId: string | null,
): void {
  selectedRegionIdByMap.set(map, selectedRegionId);
  if (!map.getLayer(BUSINESS_REGION_FILL_LAYER_ID)) return;
  const fillPaint = buildRegionFillPaint(selectedRegionId);
  const linePaint = buildRegionLinePaint(selectedRegionId);
  map.setPaintProperty(
    BUSINESS_REGION_FILL_LAYER_ID,
    "fill-color",
    fillPaint["fill-color"],
  );
  map.setPaintProperty(
    BUSINESS_REGION_FILL_LAYER_ID,
    "fill-opacity",
    fillPaint["fill-opacity"],
  );
  if (map.getLayer(BUSINESS_REGION_LINE_LAYER_ID)) {
    map.setPaintProperty(
      BUSINESS_REGION_LINE_LAYER_ID,
      "line-color",
      linePaint["line-color"],
    );
    map.setPaintProperty(
      BUSINESS_REGION_LINE_LAYER_ID,
      "line-width",
      linePaint["line-width"],
    );
  }
}

/**
 * 同步区域显隐。
 *
 * @param map - MapLibre
 * @param style - 显隐 Props
 */
export function syncBusinessRegionVisibility(
  map: Map,
  style: BusinessRegionStyleProps,
): void {
  if (!installedByMap.get(map)) return;
  const regionVis = style.showRegions ? "visible" : "none";
  for (const layerId of [
    BUSINESS_REGION_FILL_LAYER_ID,
    BUSINESS_REGION_LINE_LAYER_ID,
    BUSINESS_REGION_LABEL_LAYER_ID,
  ]) {
    if (map.getLayer(layerId)) {
      const vis =
        layerId === BUSINESS_REGION_LABEL_LAYER_ID
          ? style.showRegions && style.showRegionLabels
            ? "visible"
            : "none"
          : regionVis;
      map.setLayoutProperty(layerId, "visibility", vis);
    }
  }
}

/**
 * 排队提交区域数据。
 *
 * @param map - MapLibre
 * @param collection - 区域 FeatureCollection
 * @param style - 显隐
 */
export function requestBusinessRegionSync(
  map: Map,
  collection: FeatureCollection,
  style: BusinessRegionStyleProps,
): void {
  businessRegionSequence += 1;
  pendingByMap.set(map, {
    collection,
    style,
    sequence: businessRegionSequence,
  });
  scheduleBusinessRegionFlush(map);
}

export function prepareBusinessRegionsForStyleChange(map: Map): void {
  clearBusinessRegionLayerState(map);
}

function canCommitBusinessRegions(map: Map): boolean {
  if (map.getSource(BUSINESS_REGIONS_SOURCE_ID)) return true;
  return Boolean(map.isStyleLoaded());
}

function scheduleBusinessRegionFlush(map: Map): void {
  if (flushScheduledByMap.get(map)) return;
  flushScheduledByMap.set(map, true);

  const run = (): void => {
    flushScheduledByMap.set(map, false);
    flushBusinessRegionSync(map);
  };

  if (canCommitBusinessRegions(map)) {
    queueMicrotask(run);
    return;
  }
  map.once("idle", run);
}

function flushBusinessRegionSync(map: Map): void {
  const pending = pendingByMap.get(map);
  if (!pending) return;

  if (!canCommitBusinessRegions(map)) {
    scheduleBusinessRegionFlush(map);
    return;
  }

  const appliedSeq = pending.sequence;
  try {
    ensureBusinessRegionLayers(map, pending.collection, pending.style);
  } catch {
    map.once("idle", () => scheduleBusinessRegionFlush(map));
    return;
  }

  const latest = pendingByMap.get(map);
  if (latest && latest.sequence > appliedSeq) {
    scheduleBusinessRegionFlush(map);
  }
}

/**
 * 选择插入点：区域在轨迹/点位之下。
 *
 * @param map - MapLibre
 */
function resolveRegionInsertBefore(map: Map): string | undefined {
  if (map.getLayer(BUSINESS_TRACK_LAYER_ID)) {
    return BUSINESS_TRACK_LAYER_ID;
  }
  return undefined;
}

/**
 * 幂等创建区域 Source/Layers；Polygon 与 MultiPolygon 均支持。
 *
 * @param map - MapLibre
 * @param collection - 区域数据
 * @param style - 显隐
 */
export function ensureBusinessRegionLayers(
  map: Map,
  collection: FeatureCollection,
  style: BusinessRegionStyleProps,
): void {
  const plain = JSON.parse(JSON.stringify(collection)) as FeatureCollection;
  void fingerprintRegionCollection(plain);

  const selected = selectedRegionIdByMap.get(map) ?? null;

  if (!map.getSource(BUSINESS_REGIONS_SOURCE_ID)) {
    map.addSource(BUSINESS_REGIONS_SOURCE_ID, {
      type: "geojson",
      data: plain,
      promoteId: "id",
    });
  } else {
    const src = map.getSource(BUSINESS_REGIONS_SOURCE_ID);
    if (src && "setData" in src && typeof src.setData === "function") {
      src.setData(plain);
    }
  }

  const beforeId = resolveRegionInsertBefore(map);

  if (!map.getLayer(BUSINESS_REGION_FILL_LAYER_ID)) {
    const fillSpec: FillLayerSpecification = {
      id: BUSINESS_REGION_FILL_LAYER_ID,
      type: "fill",
      source: BUSINESS_REGIONS_SOURCE_ID,
      filter: POLYGON_GEOMETRY_FILTER as FillLayerSpecification["filter"],
      paint: buildRegionFillPaint(selected),
      layout: { visibility: style.showRegions ? "visible" : "none" },
    };
    if (beforeId) map.addLayer(fillSpec, beforeId);
    else map.addLayer(fillSpec);
  }

  if (!map.getLayer(BUSINESS_REGION_LINE_LAYER_ID)) {
    const lineSpec: LineLayerSpecification = {
      id: BUSINESS_REGION_LINE_LAYER_ID,
      type: "line",
      source: BUSINESS_REGIONS_SOURCE_ID,
      filter: ["in", ["geometry-type"], ["literal", ["Polygon", "MultiPolygon", "LineString", "MultiLineString"]]],
      paint: buildRegionLinePaint(selected),
      layout: { visibility: style.showRegions ? "visible" : "none" },
    };
    const insertBefore = map.getLayer(BUSINESS_TRACK_LAYER_ID)
      ? BUSINESS_TRACK_LAYER_ID
      : beforeId;
    if (insertBefore) map.addLayer(lineSpec, insertBefore);
    else map.addLayer(lineSpec);
  }

  const regionLabelFilter = buildBusinessRegionLabelFilter();

  if (!map.getLayer(BUSINESS_REGION_LABEL_LAYER_ID)) {
    const labelSpec: SymbolLayerSpecification = {
      id: BUSINESS_REGION_LABEL_LAYER_ID,
      type: "symbol",
      source: BUSINESS_REGIONS_SOURCE_ID,
      filter: regionLabelFilter,
      layout: {
        visibility:
          style.showRegions && style.showRegionLabels ? "visible" : "none",
        "text-field": ["coalesce", ["get", "name"], ["get", "id"]],
        "text-size": 12,
        "text-anchor": "center",
        "text-allow-overlap": false,
      },
      paint: {
        "text-color": "#1e293b",
        "text-halo-color": "#ffffff",
        "text-halo-width": 1.5,
      },
    };
    const insertBefore =
      map.getLayer(BUSINESS_TRACK_LAYER_ID) ? BUSINESS_TRACK_LAYER_ID : beforeId;
    if (insertBefore) map.addLayer(labelSpec, insertBefore);
    else map.addLayer(labelSpec);
  } else {
    map.setFilter(BUSINESS_REGION_LABEL_LAYER_ID, regionLabelFilter);
  }

  installedByMap.set(map, true);
  syncBusinessRegionVisibility(map, style);
  syncBusinessRegionSelection(map, selected);
}

/**
 * 销毁时清理 WeakMap。
 *
 * @param map - MapLibre
 */
export function clearBusinessRegionLayerState(map: Map): void {
  installedByMap.delete(map);
  pendingByMap.delete(map);
  flushScheduledByMap.delete(map);
  selectedRegionIdByMap.delete(map);
}
