import type { FeatureCollection } from "geojson";
import type { LineLayerSpecification, Map } from "maplibre-gl";
import { parseMapReplay, replayTracks } from "../../shared/mapReplay.ts";
import {
  BUSINESS_POINT_LAYER_ID,
  businessFeatureSelectedExpression,
  type BusinessFeatureSelection,
} from "./mapBusinessPointLayers.ts";

/** 卫星轨迹 GeoJSON Source id */
export const BUSINESS_TRACKS_SOURCE_ID = "business-tracks";

/** 卫星轨迹线图层 id */
export const BUSINESS_TRACK_LAYER_ID = "business-track-layer";

/** 空轨迹 FeatureCollection */
export const EMPTY_TRACK_COLLECTION: FeatureCollection = {
  type: "FeatureCollection",
  features: [],
};

/**
 * 轨迹图层显隐 Props。
 */
export interface BusinessTrackStyleProps {
  /** 是否显示卫星轨迹线 */
  showSatelliteTracks: boolean;
}

/** 是否已为该 Map 实例创建轨迹 Source/Layer */
const installedByMap = new WeakMap<Map, boolean>();

/** 待提交的轨迹数据（永远只保留最新一份） */
interface PendingBusinessTracks {
  collection: FeatureCollection;
  style: BusinessTrackStyleProps;
  sequence: number;
}

const pendingByMap = new WeakMap<Map, PendingBusinessTracks>();
const flushScheduledByMap = new WeakMap<Map, boolean>();

/** 全局单调递增序号，用于合并连续更新 */
let businessTrackSequence = 0;

/**
 * 将未知输入规范化为轨迹 FeatureCollection。
 *
 * @param input - binding 合并后的 props.tracks
 * @returns 合法 FeatureCollection 或空集合
 */
export function normalizeBusinessTrackGeoJson(input: unknown): FeatureCollection {
  if (
    input !== null &&
    typeof input === "object" &&
    (input as FeatureCollection).type === "FeatureCollection" &&
    Array.isArray((input as FeatureCollection).features)
  ) {
    const collection = input as FeatureCollection;
    if (!collection.features.some(feature => feature.geometry?.type === "MultiLineString")) return collection;
    return { ...collection, features: collection.features.flatMap(feature => {
      if (feature.geometry?.type !== "MultiLineString") return [feature];
      const parsed = parseMapReplay({ mode: "geojson", geojson: feature.geometry });
      if (!parsed.segments) return [];
      return replayTracks([...parsed.segments]).features.map(line => ({
        ...line, id: undefined, properties: {
          ...feature.properties,
          id: feature.properties?.id ?? feature.id,
          segmentColor: feature.properties?.segmentColor ?? line.properties?.segmentColor,
        },
      }));
    }) };
  }
  if (input) {
    const parsed = parseMapReplay({ mode: "geojson", geojson: input });
    if (parsed.segments) return replayTracks([...parsed.segments]);
  }
  return EMPTY_TRACK_COLLECTION;
}

/**
 * 将 LineString 坐标序列展平为字符串，用于指纹。
 *
 * @param coordinates - GeoJSON LineString coordinates
 */
function flattenLineCoordinates(coordinates: unknown): string {
  if (!Array.isArray(coordinates)) return "";
  const parts: string[] = [];
  for (const pt of coordinates) {
    if (Array.isArray(pt) && pt.length >= 2) {
      parts.push(`${pt[0]},${pt[1]}`);
    }
  }
  return parts.join(",");
}

/**
 * 生成轨迹 FeatureCollection 轻量指纹（含 LineString 顶点序列）。
 *
 * @param collection - 轨迹 GeoJSON
 * @returns 可用于日志与变更识别的指纹字符串
 */
export function fingerprintTrackCollection(collection: FeatureCollection): string {
  const parts: string[] = [];
  for (const feature of collection.features) {
    const id = String(feature.properties?.id ?? feature.id ?? "");
    const geom = feature.geometry;
    const name = String(feature.properties?.name ?? "");
    const kind = String(feature.properties?.kind ?? "");
    const coord =
      geom && geom.type === "LineString"
        ? flattenLineCoordinates(geom.coordinates)
        : "";
    parts.push(`${id}|${kind}|${name}|${feature.properties?.segmentColor ?? ""}|${coord}`);
  }
  return `${collection.features.length}:${parts.join(";")}`;
}

/** 每个地图当前高亮。null 表示无选中。 */
const selectedFeatureIdByMap = new WeakMap<Map, BusinessFeatureSelection>();

/**
 * 轨迹线 paint：普通态细且半透明；选中态加粗高亮。
 *
 * @param selectedFeatureId - 当前选中的业务 id
 */
function buildTrackLinePaint(
  selectedFeatureId: BusinessFeatureSelection,
): NonNullable<LineLayerSpecification["paint"]> {
  const selected = businessFeatureSelectedExpression(selectedFeatureId);
  return {
    "line-color": ["case", selected, "#f59e0b", ["to-color", ["get", "segmentColor"], "rgba(59, 130, 246, 0.55)"]],
    "line-width": ["case", selected, 4, 2],
    "line-opacity": 1,
  } as unknown as NonNullable<LineLayerSpecification["paint"]>;
}

/**
 * 用 Paint 表达式更新轨迹选中高亮，不调用 setData。
 *
 * @param map - MapLibre 地图
 * @param selectedFeatureId - 选中 id；null 或空数组恢复普通样式
 */
export function syncBusinessTrackSelection(
  map: Map,
  selectedFeatureId: BusinessFeatureSelection,
): void {
  selectedFeatureIdByMap.set(map, selectedFeatureId);
  if (!map.getLayer(BUSINESS_TRACK_LAYER_ID)) return;
  const paint = buildTrackLinePaint(selectedFeatureId);
  map.setPaintProperty(BUSINESS_TRACK_LAYER_ID, "line-color", paint["line-color"]);
  map.setPaintProperty(BUSINESS_TRACK_LAYER_ID, "line-width", paint["line-width"]);
}

/**
 * 同步轨迹图层显隐。
 *
 * @param map - MapLibre 地图
 * @param style - 显隐 Props
 */
export function syncBusinessTrackVisibility(
  map: Map,
  style: BusinessTrackStyleProps,
): void {
  if (!installedByMap.get(map)) return;
  const vis = style.showSatelliteTracks ? "visible" : "none";
  if (map.getLayer(BUSINESS_TRACK_LAYER_ID)) {
    map.setLayoutProperty(BUSINESS_TRACK_LAYER_ID, "visibility", vis);
  }
}

/**
 * 记录最新轨迹 GeoJSON，并在地图与 Style 就绪后提交。
 *
 * @param map - MapLibre 地图
 * @param collection - 轨迹 FeatureCollection
 * @param style - 显隐
 */
export function requestBusinessTrackSync(
  map: Map,
  collection: FeatureCollection,
  style: BusinessTrackStyleProps,
): void {
  businessTrackSequence += 1;
  pendingByMap.set(map, {
    collection,
    style,
    sequence: businessTrackSequence,
  });
  scheduleBusinessTrackFlush(map);
}

/**
 * Style 被替换前调用，避免 WeakMap 认为图层仍存在。
 *
 * @param map - MapLibre 地图
 */
export function prepareBusinessTracksForStyleChange(map: Map): void {
  clearBusinessTrackLayerState(map);
}

/**
 * 已有 Source 时可 setData；仅在需要新建 Source 时才要求 Style 已加载。
 *
 * @param map - MapLibre 地图
 */
function canCommitBusinessTracks(map: Map): boolean {
  if (map.getSource(BUSINESS_TRACKS_SOURCE_ID)) return true;
  return Boolean(map.isStyleLoaded());
}

/**
 * 调度轨迹 flush（合并连续变更）。
 *
 * @param map - MapLibre 地图
 */
function scheduleBusinessTrackFlush(map: Map): void {
  if (flushScheduledByMap.get(map)) return;
  flushScheduledByMap.set(map, true);

  const run = (): void => {
    flushScheduledByMap.set(map, false);
    flushBusinessTrackSync(map);
  };

  if (canCommitBusinessTracks(map)) {
    queueMicrotask(run);
    return;
  }

  map.once("idle", run);
}

/**
 * 将 pending 中的最新轨迹数据写入 Source/Layer。
 *
 * @param map - MapLibre 地图
 */
function flushBusinessTrackSync(map: Map): void {
  const pending = pendingByMap.get(map);
  if (!pending) return;

  if (!canCommitBusinessTracks(map)) {
    scheduleBusinessTrackFlush(map);
    return;
  }

  const appliedSeq = pending.sequence;
  try {
    ensureBusinessTrackLayers(map, pending.collection, pending.style);
  } catch {
    map.once("idle", () => scheduleBusinessTrackFlush(map));
    return;
  }

  const latest = pendingByMap.get(map);
  if (latest && latest.sequence > appliedSeq) {
    scheduleBusinessTrackFlush(map);
  }
}

/**
 * 幂等创建轨迹 Source/Layer，并用 setData 更新（不重建地图）。
 * 轨迹图层插在业务点圆点图层下方，避免遮挡点位与标签。
 *
 * @param map - MapLibre 地图
 * @param collection - 轨迹 FeatureCollection
 * @param style - 显隐
 */
export function ensureBusinessTrackLayers(
  map: Map,
  collection: FeatureCollection,
  style: BusinessTrackStyleProps,
): void {
  const plain = JSON.parse(JSON.stringify(collection)) as FeatureCollection;
  void fingerprintTrackCollection(plain);

  if (!map.getSource(BUSINESS_TRACKS_SOURCE_ID)) {
    map.addSource(BUSINESS_TRACKS_SOURCE_ID, {
      type: "geojson",
      data: plain,
    });
  } else {
    const src = map.getSource(BUSINESS_TRACKS_SOURCE_ID);
    if (src && "setData" in src && typeof src.setData === "function") {
      src.setData(plain);
    }
  }

  if (!map.getLayer(BUSINESS_TRACK_LAYER_ID)) {
    const layerSpec: LineLayerSpecification = {
      id: BUSINESS_TRACK_LAYER_ID,
      type: "line",
      source: BUSINESS_TRACKS_SOURCE_ID,
      filter: ["==", ["geometry-type"], "LineString"],
      paint: buildTrackLinePaint(selectedFeatureIdByMap.get(map) ?? null),
      layout: {
        visibility: style.showSatelliteTracks ? "visible" : "none",
      },
    };
    const beforeId = map.getLayer(BUSINESS_POINT_LAYER_ID)
      ? BUSINESS_POINT_LAYER_ID
      : undefined;
    if (beforeId) {
      map.addLayer(layerSpec, beforeId);
    } else {
      map.addLayer(layerSpec);
    }
  }

  installedByMap.set(map, true);
  syncBusinessTrackVisibility(map, style);
  syncBusinessTrackSelection(map, selectedFeatureIdByMap.get(map) ?? null);
}

/**
 * 销毁地图时清理轨迹 WeakMap 状态。
 *
 * @param map - MapLibre 实例
 */
export function clearBusinessTrackLayerState(map: Map): void {
  installedByMap.delete(map);
  pendingByMap.delete(map);
  flushScheduledByMap.delete(map);
  selectedFeatureIdByMap.delete(map);
}
