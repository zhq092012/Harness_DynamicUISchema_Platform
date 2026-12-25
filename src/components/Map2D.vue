<script setup lang="ts">
import {
  Map,
  NavigationControl,
  setWorkerUrl,
  type MapGeoJSONFeature,
  type MapMouseEvent,
  type StyleSpecification,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import type { Feature, FeatureCollection, LineString, MultiLineString } from "geojson";
import {
  computed,
  nextTick,
  onMounted,
  onUnmounted,
  ref,
  shallowRef,
  watch,
} from "vue";
import { dataSourceBindRevision } from "@/data/dataSources";
import { summarizeSat001, traceMapMockPipeline } from "@/dev/mapMockDataTrace";
import { getLastWorldGeoJsonMetrics } from "@/services/geoJsonService";
import {
  BUSINESS_POINT_LABEL_LAYER_ID,
  BUSINESS_POINT_LAYER_ID,
  CLOUDMAP_MARKER_LAYER_ID,
  clearBusinessPointLayerState,
  EMPTY_FEATURE_COLLECTION,
  normalizeBusinessGeoJson,
  prepareBusinessPointsForStyleChange,
  requestBusinessPointSync,
  syncBusinessPointSelection,
  syncBusinessPointVisibility,
  type BusinessPointStyleProps,
} from "@/services/mapBusinessPointLayers";
import {
  BUSINESS_TRACK_LAYER_ID,
  clearBusinessTrackLayerState,
  EMPTY_TRACK_COLLECTION,
  normalizeBusinessTrackGeoJson,
  prepareBusinessTracksForStyleChange,
  requestBusinessTrackSync,
  syncBusinessTrackSelection,
  syncBusinessTrackVisibility,
  type BusinessTrackStyleProps,
} from "@/services/mapBusinessTrackLayers";
import {
  BUSINESS_REGION_FILL_LAYER_ID,
  BUSINESS_REGION_LABEL_LAYER_ID,
  BUSINESS_REGION_LINE_LAYER_ID,
  clearBusinessRegionLayerState,
  EMPTY_REGION_COLLECTION,
  normalizeBusinessRegionGeoJson,
  prepareBusinessRegionsForStyleChange,
  requestBusinessRegionSync,
  syncBusinessRegionSelection,
  syncBusinessRegionVisibility,
  type BusinessRegionStyleProps,
} from "@/services/mapBusinessRegionLayers";
import {
  clearWorldAdminLayerState,
  ensureWorldAdminLayers,
  syncWorldAdminLayerStyle,
  type WorldLayerStyleProps,
} from "@/services/mapWorldAdminLayers";
import { useFullscreenPanel } from "@/composables/useFullscreenPanel";
import { useTheme } from "@/composables/useTheme";
import { readThemeCssVar } from "@/theme/readThemeCssVar";

setWorkerUrl(maplibreWorkerUrl);

/** 栅格瓦片 Y 轴编号方案 */
export type Map2DTileScheme = "xyz" | "tms";

/**
 * Map2D 组件 Props（不直接读取 Mock DataSource；bindings 由 SchemaRenderer 注入）。
 */
export interface Map2DProps {
  /** 地图区块标题 */
  title?: string;
  /** 地图容器高度（像素）。fill 为 true 时忽略。 */
  height?: number;
  /** 为 true 时地图占满父容器剩余高度，而不是固定像素。 */
  fill?: boolean;
  /** 初始中心点 [经度, 纬度] WGS84 */
  center?: [number, number];
  /** 初始缩放级别 */
  zoom?: number;
  /** 地图最小缩放 */
  minZoom?: number;
  /** 地图最大缩放 */
  maxZoom?: number;
  /** 离线瓦片 scheme（默认 xyz，已验证） */
  tileScheme?: Map2DTileScheme;
  /** 是否显示国家边界线 */
  showWorldBoundary?: boolean;
  /** 是否显示国家区域填充 */
  showWorldFill?: boolean;
  /** 国家边界颜色 */
  worldBoundaryColor?: string;
  /** 边界线宽度 */
  worldBoundaryWidth?: number;
  /** 国家填充颜色 */
  worldFillColor?: string;
  /** 填充透明度 */
  worldFillOpacity?: number;
  /** 业务空间数据（BindingEngine 注入，非 DataSource 直读） */
  geojson?: FeatureCollection;
  /** 轨迹 GeoJSON，支持线要素集合、单条线或多段线。 */
  tracks?: FeatureCollection | Feature<LineString | MultiLineString> | LineString | MultiLineString;
  /** 是否显示卫星轨迹线 */
  showSatelliteTracks?: boolean;
  /** 是否显示业务点圆点 */
  showBusinessPoints?: boolean;
  /** 是否显示点位名称标签 */
  showPointLabels?: boolean;
  /** 当前选中卫星 id，由 uiState.selectedSatelliteId 绑定注入 */
  selectedFeatureId?: string | null;
  /** 云图多选高亮。传入后优先于 selectedFeatureId。 */
  selectedFeatureIds?: string[];
  /** 为 true 时，带 id 的业务点和轨迹都可以点击，不只限 kind=satellite。 */
  enableBusinessFeatureClick?: boolean;
  /** 区域和等高线 GeoJSON（Polygon / MultiPolygon / LineString / MultiLineString） */
  regions?: FeatureCollection;
  /** 是否显示区域填充与边界 */
  showRegions?: boolean;
  /** 是否显示区域名称 */
  showRegionLabels?: boolean;
  /** 选中区域 id，绑定 uiState.selectedRegionId */
  selectedRegionId?: string | null;
}

const props = withDefaults(defineProps<Map2DProps>(), {
  title: "二维地图",
  height: 420,
  fill: false,
  center: () => [116.4, 39.9],
  zoom: 5,
  minZoom: 4,
  maxZoom: 8,
  tileScheme: "xyz",
  showWorldBoundary: true,
  showWorldFill: true,
  worldBoundaryWidth: 0.8,
  worldFillOpacity: 0.08,
  geojson: () => EMPTY_FEATURE_COLLECTION,
  tracks: () => EMPTY_TRACK_COLLECTION,
  showSatelliteTracks: true,
  showBusinessPoints: true,
  showPointLabels: true,
  selectedFeatureId: null,
  enableBusinessFeatureClick: false,
  regions: () => EMPTY_REGION_COLLECTION,
  showRegions: false,
  showRegionLabels: true,
  selectedRegionId: null,
});

const emit = defineEmits<{
  /**
   * 点击卫星业务点。地面站与空白区域不触发。
   * 组件不修改 uiState，由 Schema events 交给 EventEngine。
   */
  "feature-click": [payload: { id: string; kind: "satellite" | "business" }];
  /**
   * 点击监视区域（Polygon / MultiPolygon）。
   */
  "region-click": [
    payload: {
      regionId: string;
      regionName: string;
      areaType: string;
      properties: Record<string, unknown>;
    },
  ];
}>();

/** 主题变更时刷新世界国界配色与地图衬底 */
const { themeRevision } = useTheme();

/** 组件根节点（全屏目标） */
const panelRoot = ref<HTMLElement | null>(null);

/** 地图 DOM 容器 */
const mapRoot = ref<HTMLDivElement | null>(null);

const { isFullscreen, toggleFullscreen } = useFullscreenPanel(panelRoot, () => {
  mapInstance.value?.resize();
});

/** 全屏时占满视口，否则使用 Schema height */
const canvasHeightPx = computed(() => {
  if (isFullscreen.value) {
    return Math.max(320, window.innerHeight - 96);
  }
  return props.height;
});

/** MapLibre 实例（避免深层响应式） */
const mapInstance = shallowRef<Map | null>(null);
defineExpose({
  fitBounds(bounds: [[number, number], [number, number]]) {
    const map = mapInstance.value;
    if (!map) return;
    map.resize();
    map.fitBounds(bounds, { padding: 24, maxZoom: props.maxZoom, duration: 0 });
  },
});

/** 用户可见状态/错误信息（未选中区域时展示） */
const mapStatus = ref<string>("");

/** 云图点击后的悬浮框锚点。坐标相对地图组件根节点。 */
const clickPopup = ref<{ id: string; x: number; y: number } | null>(null);

/**
 * 计算悬浮框位置。
 * 返回相对根节点的 left/top。靠近右下时改向左上展开。
 * 作用：详情出现在点击处，而不是固定在地图底部。
 */
const popupStyle = computed(() => {
  const popup = clickPopup.value;
  const root = panelRoot.value;
  if (!popup) {
    return {};
  }
  const width = root?.clientWidth ?? 0;
  const height = root?.clientHeight ?? 0;
  const shiftX = width > 0 && popup.x > width * 0.62;
  const shiftY = height > 0 && popup.y > height * 0.62;
  return {
    left: `${popup.x}px`,
    top: `${popup.y}px`,
    transform: `translate(${shiftX ? "calc(-100% - 12px)" : "12px"}, ${shiftY ? "calc(-100% - 12px)" : "12px"})`,
  };
});

/**
 * 关闭点击悬浮框。
 */
function clearClickPopup(): void {
  clickPopup.value = null;
}

/**
 * 把悬浮框放到这次点击的位置。
 *
 * @param event - 地图点击
 * @param id - 业务要素 id
 */
function placeClickPopup(event: MapMouseEvent, id: string): void {
  const root = panelRoot.value;
  const nativeEvent = event.originalEvent;
  if (!root || !nativeEvent) {
    clickPopup.value = { id, x: event.point.x, y: event.point.y };
    return;
  }
  const rect = root.getBoundingClientRect();
  clickPopup.value = {
    id,
    x: nativeEvent.clientX - rect.left,
    y: nativeEvent.clientY - rect.top,
  };
}

/** 监视区域 areaType → 中文说明 */
const REGION_AREA_TYPE_LABELS: Record<string, string> = {
  monitoring: "监视区",
  restricted: "禁飞警戒区",
};

/**
 * 在区域集合中按 id 查找要素。
 *
 * @param collection - 区域 GeoJSON
 * @param regionId - 选中区域 id
 */
function findRegionFeature(
  collection: FeatureCollection,
  regionId: string,
): Feature | undefined {
  return collection.features.find((feature) => {
    const pid = feature.properties?.id;
    const fid = feature.id;
    return String(pid ?? fid ?? "") === regionId;
  });
}

/**
 * 标题旁副文案：选中区域时展示名称与类型等信息。
 */
const regionSelectionSummary = computed(() => {
  const regionId = props.selectedRegionId;
  if (!regionId) return "";
  const collection = normalizeBusinessRegionGeoJson(props.regions);
  const feature = findRegionFeature(collection, regionId);
  if (!feature) {
    return `选中区域：${regionId}`;
  }
  const properties = feature.properties ?? {};
  const name =
    typeof properties.name === "string" && properties.name.length > 0
      ? properties.name
      : regionId;
  const areaTypeRaw =
    typeof properties.areaType === "string" ? properties.areaType : "";
  const areaTypeLabel = areaTypeRaw
    ? (REGION_AREA_TYPE_LABELS[areaTypeRaw] ?? areaTypeRaw)
  : "";
  const parts = [`选中：${name}（${regionId}）`];
  if (areaTypeLabel) {
    parts.push(`类型：${areaTypeLabel}`);
  }
  return parts.join(" · ");
});

/** 地图标题右侧一行：优先展示选中区域信息 */
const headerStatusText = computed(() => {
  if (regionSelectionSummary.value) {
    return regionSelectionSummary.value;
  }
  return mapStatus.value;
});

let resizeObserver: ResizeObserver | null = null;

/** 世界图层样式 Props（集中供 layer 同步使用） */
const worldLayerStyle = computed<WorldLayerStyleProps>(() => {
  void themeRevision.value;
  return {
    showWorldBoundary: props.showWorldBoundary,
    showWorldFill: props.showWorldFill,
    worldBoundaryColor:
      props.worldBoundaryColor ??
      readThemeCssVar("--map-world-boundary", "#64748b"),
    worldBoundaryWidth: props.worldBoundaryWidth,
    worldFillColor:
      props.worldFillColor ?? readThemeCssVar("--map-world-fill", "#3b82f6"),
    worldFillOpacity: props.worldFillOpacity,
  };
});

const businessPointStyle = computed<BusinessPointStyleProps>(() => ({
  showBusinessPoints: props.showBusinessPoints,
  showPointLabels: props.showPointLabels,
}));

const businessTrackStyle = computed<BusinessTrackStyleProps>(() => ({
  showSatelliteTracks: props.showSatelliteTracks,
}));

const businessRegionStyle = computed<BusinessRegionStyleProps>(() => ({
  showRegions: props.showRegions,
  showRegionLabels: props.showRegionLabels,
}));

const businessRegionPayload = computed(() => ({
  collection: normalizeBusinessRegionGeoJson(props.regions),
  style: businessRegionStyle.value,
  revision: dataSourceBindRevision.value,
}));

/** 轨迹数据 + 绑定修订号（独立于业务点 payload） */
const businessTrackPayload = computed(() => ({
  collection: normalizeBusinessTrackGeoJson(props.tracks),
  style: businessTrackStyle.value,
  revision: dataSourceBindRevision.value,
}));

/** 业务点数据 + 绑定修订号（单一路径驱动 MapLibre 提交） */
const businessPointPayload = computed(() => ({
  collection: normalizeBusinessGeoJson(props.geojson),
  style: businessPointStyle.value,
  revision: dataSourceBindRevision.value,
}));

/**
 * 将当前 Props 中的业务点数据排队提交到 MapLibre。
 *
 * @param map - MapLibre 实例
 */
/**
 * 将当前 Props 中的轨迹数据排队提交到 MapLibre（先于或独立于业务点）。
 *
 * @param map - MapLibre 实例
 */
function queueBusinessRegionCommit(map: Map): void {
  const payload = businessRegionPayload.value;
  syncBusinessRegionSelection(map, props.selectedRegionId ?? null);
  requestBusinessRegionSync(map, payload.collection, payload.style);
}

function queueBusinessTrackCommit(map: Map): void {
  const payload = businessTrackPayload.value;
  syncBusinessTrackSelection(map, currentFeatureSelection());
  requestBusinessTrackSync(map, payload.collection, payload.style);
}

function queueBusinessPointCommit(map: Map): void {
  const payload = businessPointPayload.value;
  const sat001 = summarizeSat001(payload.collection);
  traceMapMockPipeline(5, "Map2D queueBusinessPointCommit", {
    revision: payload.revision,
    styleLoaded: map.isStyleLoaded(),
    hasSource: Boolean(map.getSource("business-points")),
    sat001,
  });
  if (sat001 && Array.isArray(sat001.coordinates)) {
    mapStatus.value = `业务点同步 SAT-001 [${sat001.coordinates[0]}, ${sat001.coordinates[1]}] ${String(sat001.status ?? "")}`;
  }
  syncBusinessPointSelection(map, currentFeatureSelection());
  requestBusinessPointSync(map, payload.collection, payload.style);
  bindBusinessPointPointer(map);
}

/** 参与命中测试的业务/区域图层（顺序无关，由 queryRenderedFeatures 自顶向下返回） */
const MAP_POINTER_QUERY_LAYERS = [
  CLOUDMAP_MARKER_LAYER_ID,
  BUSINESS_POINT_LAYER_ID,
  BUSINESS_POINT_LABEL_LAYER_ID,
  BUSINESS_TRACK_LAYER_ID,
  BUSINESS_REGION_FILL_LAYER_ID,
  BUSINESS_REGION_LINE_LAYER_ID,
  BUSINESS_REGION_LABEL_LAYER_ID,
] as const;

/**
 * 当前高亮。云图传入 selectedFeatureIds 时用这组 anomalyId。
 */
function currentFeatureSelection(): string | readonly string[] | null {
  if (props.selectedFeatureIds) {
    return props.selectedFeatureIds;
  }
  return props.selectedFeatureId ?? null;
}

/**
 * 判断是否为可点击的卫星点（地面站会挡住区域，需跳过并落到区域）。
 *
 * @param feature - queryRenderedFeatures 结果
 */
function isSatellitePointFeature(feature: MapGeoJSONFeature): boolean {
  const properties = feature.properties ?? {};
  const id = properties.id;
  const kind = properties.kind;
  return (
    kind === "satellite" &&
    typeof id === "string" &&
    id.length > 0
  );
}

/**
 * 判断要素是否来自监视区域图层。
 *
 * @param layerId - MapLibre layer id
 */
function isBusinessRegionLayerId(layerId: string | undefined): boolean {
  return (
    layerId === BUSINESS_REGION_FILL_LAYER_ID ||
    layerId === BUSINESS_REGION_LINE_LAYER_ID ||
    layerId === BUSINESS_REGION_LABEL_LAYER_ID
  );
}

/**
 * 统一地图点击：卫星点优先；非卫星点（如地面站）不吞区域；同点叠层时落到下层区域。
 *
 * @param event - 地图 click
 */
function onMapBusinessPointerClick(event: MapMouseEvent): void {
  const map = mapInstance.value;
  if (!map) return;

  const layerIds = MAP_POINTER_QUERY_LAYERS.filter((id) => Boolean(map.getLayer(id)));
  if (layerIds.length === 0) return;

  const hitPadding = 14;
  const features = map.queryRenderedFeatures(
    [
      [event.point.x - hitPadding, event.point.y - hitPadding],
      [event.point.x + hitPadding, event.point.y + hitPadding],
    ],
    { layers: [...layerIds] },
  );
  if (features.length === 0) {
    if (props.enableBusinessFeatureClick) {
      clearClickPopup();
    }
    return;
  }

  if (props.enableBusinessFeatureClick) {
    for (const feature of features) {
      const id = feature.properties?.id;
      if (typeof id === "string" && id.length > 0) {
        placeClickPopup(event, id);
        emit("feature-click", { id, kind: "business" });
        return;
      }
    }
    clearClickPopup();
  }

  for (const feature of features) {
    if (isSatellitePointFeature(feature)) {
      const id = feature.properties!.id as string;
      emit("feature-click", { id, kind: "satellite" });
      return;
    }
  }

  if (!props.showRegions) return;

  for (const feature of features) {
    const layerId = feature.layer?.id;
    if (!isBusinessRegionLayerId(layerId)) continue;
    const regionId = resolveRegionIdFromFeature(feature);
    if (!regionId) continue;

    const properties = feature.properties ?? {};
    const regionName =
      typeof properties.name === "string" ? properties.name : regionId;
    const areaType =
      typeof properties.areaType === "string" ? properties.areaType : "";
    const record: Record<string, unknown> = {};
    for (const key of Object.keys(properties)) {
      record[key] = properties[key];
    }

    syncBusinessRegionSelection(map, regionId);
    emit("region-click", {
      regionId,
      regionName,
      areaType,
      properties: record,
    });
    return;
  }
}

/** 悬停业务点时使用指针，离开后恢复，避免影响拖拽光标 */
function onBusinessPointMouseEnter(): void {
  const map = mapInstance.value;
  if (map) map.getCanvas().style.cursor = "pointer";
}

/** 离开业务点后恢复默认光标 */
function onBusinessPointMouseLeave(): void {
  const map = mapInstance.value;
  if (map) map.getCanvas().style.cursor = "";
}

/**
 * 幂等注册业务点点击。先 off 再 on，Style 重建后也不会重复触发。
 *
 * @param map - MapLibre 实例
 */
function bindBusinessPointPointer(map: Map): void {
  for (const layerId of [BUSINESS_POINT_LAYER_ID, BUSINESS_POINT_LABEL_LAYER_ID]) {
    map.off("mouseenter", layerId, onBusinessPointMouseEnter);
    map.off("mouseleave", layerId, onBusinessPointMouseLeave);
    map.on("mouseenter", layerId, onBusinessPointMouseEnter);
    map.on("mouseleave", layerId, onBusinessPointMouseLeave);
  }
}

/**
 * 注册地图级点击路由（避免点图层叠在区域上时吞掉 region-click）。
 *
 * @param map - MapLibre
 */
function bindMapBusinessPointerClick(map: Map): void {
  map.off("click", onMapBusinessPointerClick);
  map.on("click", onMapBusinessPointerClick);
  map.off("movestart", clearClickPopup);
  map.on("movestart", clearClickPopup);
}

/**
 * 卸载地图级点击路由。
 *
 * @param map - MapLibre
 */
function unbindMapBusinessPointerClick(map: Map): void {
  map.off("click", onMapBusinessPointerClick);
  map.off("movestart", clearClickPopup);
}

/**
 * 卸载时移除业务点交互监听。
 *
 * @param map - MapLibre 实例
 */
/**
 * 区域点击：仅 Polygon / MultiPolygon。
 *
 * @param event - MapLibre 图层事件
 */
/**
 * 从 MapLibre 命中要素解析区域 id（properties / feature.id）。
 *
 * @param feature - 点击命中的 GeoJSON 要素
 */
function resolveRegionIdFromFeature(feature: MapGeoJSONFeature): string {
  const properties = feature.properties ?? {};
  const fromProps = properties.id;
  if (typeof fromProps === "string" && fromProps.length > 0) return fromProps;
  if (typeof fromProps === "number" && Number.isFinite(fromProps)) {
    return String(fromProps);
  }
  if (typeof feature.id === "string" && feature.id.length > 0) return feature.id;
  if (typeof feature.id === "number" && Number.isFinite(feature.id)) {
    return String(feature.id);
  }
  return "";
}

function onBusinessRegionMouseEnter(): void {
  const map = mapInstance.value;
  if (map) map.getCanvas().style.cursor = "pointer";
}

function onBusinessRegionMouseLeave(): void {
  const map = mapInstance.value;
  if (map) map.getCanvas().style.cursor = "";
}

function bindBusinessRegionPointer(map: Map): void {
  for (const layerId of [
    BUSINESS_REGION_FILL_LAYER_ID,
    BUSINESS_REGION_LINE_LAYER_ID,
    BUSINESS_REGION_LABEL_LAYER_ID,
  ]) {
    map.off("mouseenter", layerId, onBusinessRegionMouseEnter);
    map.off("mouseleave", layerId, onBusinessRegionMouseLeave);
    map.on("mouseenter", layerId, onBusinessRegionMouseEnter);
    map.on("mouseleave", layerId, onBusinessRegionMouseLeave);
  }
  bindMapBusinessPointerClick(map);
}

function unbindBusinessRegionPointer(map: Map): void {
  for (const layerId of [
    BUSINESS_REGION_FILL_LAYER_ID,
    BUSINESS_REGION_LINE_LAYER_ID,
    BUSINESS_REGION_LABEL_LAYER_ID,
  ]) {
    map.off("mouseenter", layerId, onBusinessRegionMouseEnter);
    map.off("mouseleave", layerId, onBusinessRegionMouseLeave);
  }
  unbindMapBusinessPointerClick(map);
}

function unbindBusinessPointPointer(map: Map): void {
  for (const layerId of [BUSINESS_POINT_LAYER_ID, BUSINESS_POINT_LABEL_LAYER_ID]) {
    map.off("mouseenter", layerId, onBusinessPointMouseEnter);
    map.off("mouseleave", layerId, onBusinessPointMouseLeave);
  }
  map.getCanvas().style.cursor = "";
}

/**
 * 挂载国界后叠加业务点。
 */
async function mountMapOverlays(map: Map): Promise<void> {
  await mountWorldAdminLayers(map);
  queueBusinessRegionCommit(map);
  queueBusinessTrackCommit(map);
  queueBusinessPointCommit(map);
  bindBusinessRegionPointer(map);
  const n = businessPointPayload.value.collection.features.length;
  const t = businessTrackPayload.value.collection.features.length;
  const r = businessRegionPayload.value.collection.features.length;
  if (n > 0 || t > 0 || r > 0) {
    mapStatus.value = `${mapStatus.value} · 点 ${n} · 轨迹 ${t} · 区域 ${r}`;
  }
}

/**
 * 构建仅含本地离线 raster 的 MapLibre Style。
 *
 * @param scheme - 瓦片 Y 轴方案
 */
function buildOfflineRasterStyle(scheme: Map2DTileScheme): StyleSpecification {
  return {
    version: 8,
    sources: {
      "offline-raster": {
        type: "raster",
        tiles: ["/offline_tiles/{z}/{x}/{y}.jpg"],
        tileSize: 256,
        minzoom: 4,
        maxzoom: 8,
        scheme,
      },
    },
    layers: [
      {
        id: "offline-raster-layer",
        type: "raster",
        source: "offline-raster",
      },
    ],
  };
}

/**
 * 在地图 load 后挂载世界 Admin 图层（数据来自缓存服务，仅首次网络加载）。
 *
 * @param map - MapLibre 实例
 */
async function mountWorldAdminLayers(map: Map): Promise<void> {
  const style = worldLayerStyle.value;
  if (!style.showWorldBoundary && !style.showWorldFill) {
    mapStatus.value = `就绪（仅离线底图 · ${props.tileScheme}）`;
    return;
  }

  mapStatus.value = "加载世界国界 GeoJSON…";
  try {
    await ensureWorldAdminLayers(map, style);
    const metrics = getLastWorldGeoJsonMetrics();
    const extra = metrics
      ? ` · ${metrics.featureCount} 国 · 加载 ${metrics.loadMs.toFixed(0)}ms`
      : "";
    mapStatus.value = `就绪（${props.tileScheme}${extra}）`;
  } catch (e) {
    const msg = e instanceof Error ? e.message : "世界国界加载失败";
    mapStatus.value = msg;
    console.error("[Map2D]", msg, e);
  }
}

/**
 * 绑定地图错误监听与世界图层挂载时机。
 *
 * @param map - MapLibre 地图实例
 */
function attachMapDiagnostics(map: Map): void {
  map.on("error", (event) => {
    const message =
      event.error instanceof Error
        ? event.error.message
        : "地图运行时错误";
    mapStatus.value = message;
    console.error("[Map2D]", message, event);
  });

  map.on("load", () => {
    void mountMapOverlays(map);
  });
}

/**
 * 创建地图实例（仅首次挂载调用）。
 */
function createMap(): void {
  const el = mapRoot.value;
  if (!el) return;

  const map = new Map({
    container: el,
    style: buildOfflineRasterStyle(props.tileScheme),
    center: [...props.center],
    zoom: props.zoom,
    minZoom: props.minZoom,
    maxZoom: props.maxZoom,
    attributionControl: false,
  });

  map.addControl(new NavigationControl({ showCompass: true }), "top-right");
  attachMapDiagnostics(map);
  mapInstance.value = map;
}

/**
 * 按 props 更新视角与缩放限制，不重复创建实例。
 */
function syncCameraFromProps(): void {
  const map = mapInstance.value;
  if (!map) return;
  map.setMinZoom(props.minZoom);
  map.setMaxZoom(props.maxZoom);
  map.jumpTo({
    center: [...props.center],
    zoom: props.zoom,
  });
}

/**
 * scheme 变化时替换 Style（对比 XYZ/TMS）；世界图层在 load 回调中恢复。
 */
function syncSchemeFromProps(): void {
  const map = mapInstance.value;
  if (!map) return;
  mapStatus.value = `切换 scheme: ${props.tileScheme}…`;
  prepareBusinessRegionsForStyleChange(map);
  prepareBusinessTracksForStyleChange(map);
  prepareBusinessPointsForStyleChange(map);
  clearWorldAdminLayerState(map);
  map.setStyle(buildOfflineRasterStyle(props.tileScheme));
  map.once("load", () => {
    syncCameraFromProps();
    void mountMapOverlays(map);
  });
}

onMounted(async () => {
  createMap();
  await nextTick();
  mapInstance.value?.resize();
  resizeObserver = new ResizeObserver(() => {
    mapInstance.value?.resize();
  });
  const el = mapRoot.value;
  if (el) resizeObserver.observe(el);
});

onUnmounted(() => {
  resizeObserver?.disconnect();
  resizeObserver = null;
  const map = mapInstance.value;
  if (map) {
    unbindBusinessRegionPointer(map);
    unbindBusinessPointPointer(map);
    clearBusinessRegionLayerState(map);
    clearBusinessTrackLayerState(map);
    clearBusinessPointLayerState(map);
    clearWorldAdminLayerState(map);
    map.remove();
  }
  mapInstance.value = null;
});

watch(
  () => [props.center[0], props.center[1], props.zoom] as const,
  (next, previous) => {
    const map = mapInstance.value;
    if (!map) {
      return;
    }
    if (!previous) {
      syncCameraFromProps();
      return;
    }
    const centerChanged = next[0] !== previous[0] || next[1] !== previous[1];
    const zoomChanged = next[2] !== previous[2];
    if (!centerChanged && !zoomChanged) {
      return;
    }
    map.jumpTo({
      center: [next[0], next[1]],
      zoom: zoomChanged ? next[2] : map.getZoom(),
    });
  },
);

watch(
  () => [props.minZoom, props.maxZoom] as const,
  () => syncCameraFromProps(),
);

watch(
  () => props.tileScheme,
  (next, prev) => {
    if (next === prev) return;
    syncSchemeFromProps();
  },
);

watch(
  () => props.height,
  async () => {
    await nextTick();
    mapInstance.value?.resize();
  },
);

watch(canvasHeightPx, async () => {
  await nextTick();
  mapInstance.value?.resize();
});

watch(
  worldLayerStyle,
  (style) => {
    const map = mapInstance.value;
    if (!map || !map.isStyleLoaded()) return;

    if (!style.showWorldBoundary && !style.showWorldFill) {
      syncWorldAdminLayerStyle(map, style);
      return;
    }

    void ensureWorldAdminLayers(map, style).then(() => {
      syncWorldAdminLayerStyle(map, style);
      queueBusinessRegionCommit(map);
      queueBusinessTrackCommit(map);
      queueBusinessPointCommit(map);
      bindBusinessRegionPointer(map);
    });
  },
  { deep: true },
);

watch(
  businessRegionPayload,
  () => {
    const map = mapInstance.value;
    if (!map) return;
    queueBusinessRegionCommit(map);
  },
  { deep: true, flush: "post" },
);

watch(businessRegionStyle, (style) => {
  const map = mapInstance.value;
  if (!map) return;
  syncBusinessRegionVisibility(map, style);
});

watch(
  businessPointPayload,
  () => {
    const map = mapInstance.value;
    if (!map) return;
    traceMapMockPipeline(6, "Map2D businessPointPayload 变更");
    queueBusinessPointCommit(map);
  },
  { deep: true, flush: "post" },
);

watch(
  businessTrackPayload,
  () => {
    const map = mapInstance.value;
    if (!map) return;
    queueBusinessTrackCommit(map);
  },
  { deep: true, flush: "post" },
);

watch(businessTrackStyle, (style) => {
  const map = mapInstance.value;
  if (!map) return;
  syncBusinessTrackVisibility(map, style);
});

watch(businessPointStyle, (style) => {
  const map = mapInstance.value;
  if (!map) return;
  syncBusinessPointVisibility(map, style);
});

watch(
  () => [props.selectedFeatureId, props.selectedFeatureIds?.join("|")] as const,
  () => {
    const map = mapInstance.value;
    if (!map) return;
    const selected = currentFeatureSelection();
    syncBusinessPointSelection(map, selected);
    syncBusinessTrackSelection(map, selected);
  },
);

watch(
  () => props.selectedRegionId,
  (selectedRegionId) => {
    const map = mapInstance.value;
    if (!map) return;
    syncBusinessRegionSelection(map, selectedRegionId ?? null);
  },
);
</script>

<template>
  <article
    ref="panelRoot"
    class="map-2d"
    :class="{ 'map-2d--fullscreen': isFullscreen, 'map-2d--fill': fill && !isFullscreen }"
  >
    <header class="map-2d__header">
      <h3 class="map-2d__title">{{ title }}</h3>
      <p v-if="headerStatusText" class="map-2d__status" role="status">
        {{ headerStatusText }}
      </p>
      <div class="map-2d__actions">
        <slot v-if="!isFullscreen" name="header-actions" />
        <button
          type="button"
          class="map-2d__fullscreen-btn"
          :aria-pressed="isFullscreen"
          @click="toggleFullscreen"
        >
          {{ isFullscreen ? "退出全屏" : "全屏" }}
        </button>
      </div>
    </header>
    <div
      ref="mapRoot"
      class="map-2d__canvas"
      :style="fill && !isFullscreen ? undefined : { height: `${canvasHeightPx}px` }"
      role="application"
      :aria-label="`${title} 离线栅格地图`"
    />
    <div v-if="clickPopup" class="map-2d__popup" :style="popupStyle">
      <button type="button" class="map-2d__popup-close" @click="clearClickPopup">关闭</button>
      <slot name="popup" :id="clickPopup.id" />
    </div>
  </article>
</template>

<style scoped>
.map-2d {
  position: relative;
  width: 100%;
  min-width: 0;
  background: var(--color-surface);
  border-radius: var(--radius-lg);
  padding: var(--space-3) var(--space-3) var(--space-2);
  box-shadow: var(--shadow-sm);
  box-sizing: border-box;
  border: 1px solid var(--color-border-subtle);
  color: var(--color-text-primary);
}

.map-2d--fullscreen {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 16px;
  box-sizing: border-box;
}

.map-2d--fullscreen .map-2d__canvas {
  flex: 1;
  min-height: 0;
}

.map-2d--fill {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  box-sizing: border-box;
}

.map-2d--fill .map-2d__canvas {
  flex: 1 1 auto;
  min-height: 0;
  height: auto;
}

.map-2d__popup {
  position: absolute;
  z-index: 3;
  width: min(280px, 70%);
  padding: 10px;
  border: 1px solid var(--color-border-strong);
  border-radius: 8px;
  background: var(--color-surface);
  box-shadow: var(--shadow-sm);
  color: var(--color-text-primary);
  pointer-events: auto;
}

.map-2d__popup-close {
  float: right;
  border: 0;
  background: transparent;
  color: var(--color-text-secondary);
  cursor: pointer;
}

.map-2d__header {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px 16px;
  margin-bottom: 8px;
}

.map-2d__actions {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}

.map-2d__fullscreen-btn {
  font-size: 12px;
  line-height: 20px;
  height: 24px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface);
  color: var(--color-text-primary);
  cursor: pointer;
}

.map-2d__fullscreen-btn:hover {
  border-color: var(--color-primary);
  color: var(--color-primary);
}

.map-2d__title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--color-text-primary);
}

.map-2d__status {
  margin: 0;
  font-size: 12px;
  color: var(--color-text-muted);
}

.map-2d__canvas {
  width: 100%;
  min-height: 200px;
  border-radius: var(--radius-md);
  overflow: hidden;
  background: var(--map-canvas-bg);
}
</style>
