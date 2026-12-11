import type { FeatureCollection } from "geojson";
import type { CircleLayerSpecification, FilterSpecification, Map } from "maplibre-gl";
import {
  summarizeSat001,
  traceMapMockPipeline,
} from "@/dev/mapMockDataTrace";
/** 业务点 GeoJSON Source id */
export const BUSINESS_POINTS_SOURCE_ID = "business-points";

/** 业务点圆点图层 id */
export const BUSINESS_POINT_LAYER_ID = "business-point-layer";

/** 业务点名称标签图层 id */
export const BUSINESS_POINT_LABEL_LAYER_ID = "business-point-label-layer";

/** 云图异常图标图层。卫星圆点不使用这层。 */
export const CLOUDMAP_MARKER_LAYER_ID = "cloudmap-anomaly-marker-layer";

const AIRCRAFT_ICON_ID = "cloudmap-aircraft";
const EVENT_ICON_ID = "cloudmap-event-alert";

/** 圆点只画没有专用图标的点，避免卫星和云图图标叠在一起。 */
const BUSINESS_CIRCLE_FILTER = [
  "all",
  ["==", ["geometry-type"], "Point"],
  ["!", ["in", ["coalesce", ["get", "marker"], ""], ["literal", ["aircraft", "event"]]]],
] as const;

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

/** 待提交的业务点数据（永远只保留最新一份） */
interface PendingBusinessPoints {
  collection: FeatureCollection;
  style: BusinessPointStyleProps;
  sequence: number;
}

const pendingByMap = new WeakMap<Map, PendingBusinessPoints>();
const flushScheduledByMap = new WeakMap<Map, boolean>();

/** 全局单调递增序号，用于合并连续更新 */
let businessPointSequence = 0;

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
 * 地图高亮。卫星页面传一个 id；云图传当前选中的 anomalyId 列表。
 */
export type BusinessFeatureSelection = string | readonly string[] | null;

/** 每个地图当前高亮。null 表示无选中。 */
const selectedFeatureIdByMap = new WeakMap<Map, BusinessFeatureSelection>();

/**
 * 选中判断表达式。无选中时恒为 false，避免误高亮。
 *
 * @param selected - 一个 id、一组 id，或 null
 */
export function businessFeatureSelectedExpression(selected: BusinessFeatureSelection): unknown[] {
  if (Array.isArray(selected)) {
    if (selected.length === 0) {
      return ["literal", false];
    }
    return ["in", ["get", "id"], ["literal", [...selected]]];
  }
  if (!selected) return ["literal", false];
  return ["==", ["get", "id"], selected];
}

/**
 * 圆点样式：kind/status 区分颜色；selectedFeatureId 只加大半径和描边。
 *
 * @param selectedFeatureId - 当前选中的业务 id
 */
function buildCirclePaint(
  selectedFeatureId: BusinessFeatureSelection,
): NonNullable<CircleLayerSpecification["paint"]> {
  const selected = businessFeatureSelectedExpression(selectedFeatureId);
  return {
    "circle-radius": ["case", selected, 12, 7],
    "circle-stroke-width": ["case", selected, 3, 1.5],
    "circle-stroke-color": ["case", selected, "#f59e0b", "#ffffff"],
    "circle-color": [
      "case",
      ["==", ["get", "status"], "abnormal"],
      "#ef4444",
      ["case", ["==", ["get", "kind"], "ground-station"], "#22c55e", "#3b82f6"],
    ],
  } as unknown as NonNullable<CircleLayerSpecification["paint"]>;
}

/**
 * 用 Paint 表达式更新选中高亮，不调用 setData、不重建 Source。
 *
 * @param map - MapLibre 地图
 * @param selectedFeatureId - 选中 id；null 或空数组恢复普通样式
 */
export function syncBusinessPointSelection(
  map: Map,
  selectedFeatureId: BusinessFeatureSelection,
): void {
  selectedFeatureIdByMap.set(map, selectedFeatureId);
  if (!map.getLayer(BUSINESS_POINT_LAYER_ID)) return;
  const paint = buildCirclePaint(selectedFeatureId);
  map.setPaintProperty(
    BUSINESS_POINT_LAYER_ID,
    "circle-radius",
    paint["circle-radius"],
  );
  map.setPaintProperty(
    BUSINESS_POINT_LAYER_ID,
    "circle-stroke-width",
    paint["circle-stroke-width"],
  );
  map.setPaintProperty(
    BUSINESS_POINT_LAYER_ID,
    "circle-stroke-color",
    paint["circle-stroke-color"],
  );
  map.setPaintProperty(
    BUSINESS_POINT_LAYER_ID,
    "circle-color",
    paint["circle-color"],
  );
}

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
  if (map.getLayer(CLOUDMAP_MARKER_LAYER_ID)) {
    map.setLayoutProperty(CLOUDMAP_MARKER_LAYER_ID, "visibility", pointVis);
  }
  if (map.getLayer(BUSINESS_POINT_LABEL_LAYER_ID)) {
    map.setLayoutProperty(BUSINESS_POINT_LABEL_LAYER_ID, "visibility", labelVis);
  }
}

/**
 * 记录最新 GeoJSON，并在地图与 Style 就绪后提交（合并连续变更）。
 *
 * @param map - MapLibre 地图
 * @param collection - 业务 FeatureCollection
 * @param style - 显隐
 */
export function requestBusinessPointSync(
  map: Map,
  collection: FeatureCollection,
  style: BusinessPointStyleProps,
): void {
  businessPointSequence += 1;
  pendingByMap.set(map, {
    collection,
    style,
    sequence: businessPointSequence,
  });
  traceMapMockPipeline(7, "requestBusinessPointSync 入队", {
    sequence: businessPointSequence,
    sat001: summarizeSat001(collection),
    featureCount: collection.features.length,
  });
  scheduleBusinessPointFlush(map);
}

/**
 * Style 被替换前调用，避免 WeakMap 认为图层仍存在。
 *
 * @param map - MapLibre 地图
 */
export function prepareBusinessPointsForStyleChange(map: Map): void {
  clearBusinessPointLayerState(map);
}

/**
 * 已有 Source 时可 setData；仅在需要新建 Source 时才要求 Style 已加载。
 * 首次 load 之后 isStyleLoaded() 经常为 false，不能只等 load（该事件不会再来）。
 *
 * @param map - MapLibre 地图
 */
function canCommitBusinessPoints(map: Map): boolean {
  if (map.getSource(BUSINESS_POINTS_SOURCE_ID)) return true;
  return Boolean(map.isStyleLoaded());
}

function scheduleBusinessPointFlush(map: Map): void {
  if (flushScheduledByMap.get(map)) return;
  flushScheduledByMap.set(map, true);

  const run = (): void => {
    flushScheduledByMap.set(map, false);
    flushBusinessPointSync(map);
  };

  if (canCommitBusinessPoints(map)) {
    queueMicrotask(run);
    return;
  }

  traceMapMockPipeline(8, "Style 未就绪，等待 idle 后提交（不依赖已结束的 load）");
  map.once("idle", run);
}

/**
 * 将 pending 中的最新数据写入 Source/Layer。
 *
 * @param map - MapLibre 地图
 */
function flushBusinessPointSync(map: Map): void {
  const pending = pendingByMap.get(map);
  if (!pending) return;

  if (!canCommitBusinessPoints(map)) {
    scheduleBusinessPointFlush(map);
    return;
  }

  const appliedSeq = pending.sequence;
  try {
    ensureBusinessPointLayers(map, pending.collection, pending.style);
  } catch (error) {
    traceMapMockPipeline(8, "setData 失败，idle 后重试", error);
    map.once("idle", () => scheduleBusinessPointFlush(map));
    return;
  }

  const latest = pendingByMap.get(map);
  if (latest && latest.sequence > appliedSeq) {
    scheduleBusinessPointFlush(map);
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
  const plain = JSON.parse(JSON.stringify(collection)) as FeatureCollection;
  const fingerprint = fingerprintFeatureCollection(plain);

  const sourceExists = Boolean(map.getSource(BUSINESS_POINTS_SOURCE_ID));
  traceMapMockPipeline(8, "ensureBusinessPointLayers", {
    styleLoaded: map.isStyleLoaded(),
    sourceExists,
    fingerprint,
    sat001: summarizeSat001(plain),
  });

  if (!map.getSource(BUSINESS_POINTS_SOURCE_ID)) {
    map.addSource(BUSINESS_POINTS_SOURCE_ID, {
      type: "geojson",
      data: plain,
    });
    traceMapMockPipeline(9, "addSource business-points", { fingerprint });
  } else {
    const src = map.getSource(BUSINESS_POINTS_SOURCE_ID);
    if (src && "setData" in src && typeof src.setData === "function") {
      src.setData(plain);
      traceMapMockPipeline(9, "GeoJSONSource.setData", { fingerprint });
    }
  }

  if (!map.getLayer(BUSINESS_POINT_LAYER_ID)) {
    map.addLayer({
      id: BUSINESS_POINT_LAYER_ID,
      type: "circle",
      source: BUSINESS_POINTS_SOURCE_ID,
      filter: BUSINESS_CIRCLE_FILTER as unknown as FilterSpecification,
      paint: buildCirclePaint(selectedFeatureIdByMap.get(map) ?? null),
      layout: {
        visibility: style.showBusinessPoints ? "visible" : "none",
      },
    });
  } else {
    map.setFilter(BUSINESS_POINT_LAYER_ID, BUSINESS_CIRCLE_FILTER as unknown as FilterSpecification);
  }

  ensureCloudMapIcons(map);
  if (!map.getLayer(CLOUDMAP_MARKER_LAYER_ID)) {
    map.addLayer({
      id: CLOUDMAP_MARKER_LAYER_ID,
      type: "symbol",
      source: BUSINESS_POINTS_SOURCE_ID,
      filter: ["in", ["coalesce", ["get", "marker"], ""], ["literal", ["aircraft", "event"]]],
      layout: {
        "icon-image": [
          "match",
          ["get", "marker"],
          "aircraft",
          AIRCRAFT_ICON_ID,
          EVENT_ICON_ID,
        ],
        "icon-size": 0.9,
        "icon-padding": 6,
        "icon-rotate": ["coalesce", ["get", "heading"], 0],
        "icon-rotation-alignment": "map",
        "icon-allow-overlap": true,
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
  syncBusinessPointSelection(map, selectedFeatureIdByMap.get(map) ?? null);
}

/**
 * 销毁地图时清理 WeakMap 状态。
 *
 * @param map - MapLibre 实例
 */
/**
 * 注册云图飞机和事件图标。飞机朝上，航向用 icon-rotate 旋转。
 *
 * @param map - MapLibre 地图
 */
function ensureCloudMapIcons(map: Map): void {
  if (!map.hasImage(AIRCRAFT_ICON_ID)) {
    map.addImage(AIRCRAFT_ICON_ID, drawAircraftIcon(), { pixelRatio: 2 });
  }
  if (!map.hasImage(EVENT_ICON_ID)) {
    map.addImage(EVENT_ICON_ID, drawEventIcon(), { pixelRatio: 2 });
  }
}

/**
 * 军用红色飞机，机头朝上，中心有白点。
 */
function drawAircraftIcon(): ImageData {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("无法创建飞机图标画布");
  }
  const path = new Path2D("M499.260235 128.602353c-39.815529 19.877647-72.583529 70.475294-72.583529 136.824471l-0.030118 120.199529-262.806588 219.075765a26.352941 26.352941 0 0 0-9.487059 20.239058v70.264471l0.210824 3.403294a26.352941 26.352941 0 0 0 37.948235 20.178824l242.928941-121.494589v107.91153l-83.817412 134.174118-1.505882 2.68047c-10.059294 20.781176 10.480941 44.423529 33.099294 35.960471l131.282824-49.272471 131.312941 49.272471 2.921412 0.903529c22.377412 5.752471 41.472-19.094588 28.672-39.54447l-83.84753-134.174118v-107.91153l242.959059 121.494589a26.352941 26.352941 0 0 0 38.159059-23.582118V624.941176l-0.210824-3.312941a26.352941 26.352941 0 0 0-9.276235-16.926117L602.352941 385.626353v-120.169412c0-69.029647-35.448471-120.982588-77.402353-139.083294a26.352941 26.352941 0 0 0-20.871529 0l-4.818824 2.258824z");
  context.translate(size / 2, size / 2);
  context.scale(size / 1024, size / 1024);
  context.translate(-512, -512);
  context.fillStyle = "#b91c1c";
  context.strokeStyle = "#ffffff";
  context.lineWidth = 18;
  context.fill(path);
  context.stroke(path);
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.beginPath();
  context.arc(size / 2, size / 2, 6, 0, Math.PI * 2);
  context.fillStyle = "#ffffff";
  context.fill();
  context.beginPath();
  context.arc(size / 2, size / 2, 3, 0, Math.PI * 2);
  context.fillStyle = "#b91c1c";
  context.fill();
  return context.getImageData(0, 0, size, size);
}

/**
 * 事件异常：黄色圆底加感叹号。
 */
function drawEventIcon(): ImageData {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("无法创建事件图标画布");
  }
  context.beginPath();
  context.arc(size / 2, size / 2, 24, 0, Math.PI * 2);
  context.fillStyle = "#facc15";
  context.fill();
  context.lineWidth = 4;
  context.strokeStyle = "#713f12";
  context.stroke();
  context.fillStyle = "#713f12";
  context.font = "bold 36px sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText("!", size / 2, size / 2 + 2);
  return context.getImageData(0, 0, size, size);
}

export function clearBusinessPointLayerState(map: Map): void {
  installedByMap.delete(map);
  pendingByMap.delete(map);
  flushScheduledByMap.delete(map);
  selectedFeatureIdByMap.delete(map);
}