<script setup lang="ts">
import {
  Map,
  NavigationControl,
  setWorkerUrl,
  type MapLayerMouseEvent,
  type StyleSpecification,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import type { FeatureCollection } from "geojson";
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
  clearWorldAdminLayerState,
  ensureWorldAdminLayers,
  syncWorldAdminLayerStyle,
  type WorldLayerStyleProps,
} from "@/services/mapWorldAdminLayers";

setWorkerUrl(maplibreWorkerUrl);

/** 栅格瓦片 Y 轴编号方案 */
export type Map2DTileScheme = "xyz" | "tms";

/**
 * Map2D 组件 Props（不直接读取 Mock DataSource；bindings 由 SchemaRenderer 注入）。
 */
export interface Map2DProps {
  /** 地图区块标题 */
  title?: string;
  /** 地图容器高度（像素） */
  height?: number;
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
  /** 卫星轨迹 LineString FeatureCollection（BindingEngine 注入） */
  tracks?: FeatureCollection;
  /** 是否显示卫星轨迹线 */
  showSatelliteTracks?: boolean;
  /** 是否显示业务点圆点 */
  showBusinessPoints?: boolean;
  /** 是否显示点位名称标签 */
  showPointLabels?: boolean;
  /** 当前选中卫星 id，由 uiState.selectedSatelliteId 绑定注入 */
  selectedFeatureId?: string | null;
}

const props = withDefaults(defineProps<Map2DProps>(), {
  title: "二维地图",
  height: 420,
  center: () => [116.4, 39.9],
  zoom: 5,
  minZoom: 4,
  maxZoom: 8,
  tileScheme: "xyz",
  showWorldBoundary: true,
  showWorldFill: true,
  worldBoundaryColor: "#64748b",
  worldBoundaryWidth: 0.8,
  worldFillColor: "#4F83CC",
  worldFillOpacity: 0.08,
  geojson: () => EMPTY_FEATURE_COLLECTION,
  tracks: () => EMPTY_TRACK_COLLECTION,
  showSatelliteTracks: true,
  showBusinessPoints: true,
  showPointLabels: true,
  selectedFeatureId: null,
});

const emit = defineEmits<{
  /**
   * 点击卫星业务点。地面站与空白区域不触发。
   * 组件不修改 uiState，由 Schema events 交给 EventEngine。
   */
  "feature-click": [payload: { id: string; kind: "satellite" }];
}>();

/** 地图 DOM 容器 */
const mapRoot = ref<HTMLDivElement | null>(null);

/** MapLibre 实例（避免深层响应式） */
const mapInstance = shallowRef<Map | null>(null);

/** 用户可见状态/错误信息 */
const mapStatus = ref<string>("");

let resizeObserver: ResizeObserver | null = null;

/** 世界图层样式 Props（集中供 layer 同步使用） */
const worldLayerStyle = computed<WorldLayerStyleProps>(() => ({
  showWorldBoundary: props.showWorldBoundary,
  showWorldFill: props.showWorldFill,
  worldBoundaryColor: props.worldBoundaryColor,
  worldBoundaryWidth: props.worldBoundaryWidth,
  worldFillColor: props.worldFillColor,
  worldFillOpacity: props.worldFillOpacity,
}));

const businessPointStyle = computed<BusinessPointStyleProps>(() => ({
  showBusinessPoints: props.showBusinessPoints,
  showPointLabels: props.showPointLabels,
}));

const businessTrackStyle = computed<BusinessTrackStyleProps>(() => ({
  showSatelliteTracks: props.showSatelliteTracks,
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
function queueBusinessTrackCommit(map: Map): void {
  const payload = businessTrackPayload.value;
  syncBusinessTrackSelection(map, props.selectedFeatureId ?? null);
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
  syncBusinessPointSelection(map, props.selectedFeatureId ?? null);
  requestBusinessPointSync(map, payload.collection, payload.style);
  bindBusinessPointPointer(map);
}

/**
 * 业务点点击：只把卫星 id 抛给 Schema，不写选中状态。
 *
 * @param event - MapLibre 图层点击事件
 */
function onBusinessPointClick(event: MapLayerMouseEvent): void {
  const feature = event.features?.[0];
  const properties = feature?.properties;
  const id = properties?.id;
  const kind = properties?.kind;
  if (typeof id !== "string" || id.length === 0) return;
  if (kind !== "satellite") return;
  emit("feature-click", { id, kind: "satellite" });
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
    map.off("click", layerId, onBusinessPointClick);
    map.off("mouseenter", layerId, onBusinessPointMouseEnter);
    map.off("mouseleave", layerId, onBusinessPointMouseLeave);
    map.on("click", layerId, onBusinessPointClick);
    map.on("mouseenter", layerId, onBusinessPointMouseEnter);
    map.on("mouseleave", layerId, onBusinessPointMouseLeave);
  }
}

/**
 * 卸载时移除业务点交互监听。
 *
 * @param map - MapLibre 实例
 */
function unbindBusinessPointPointer(map: Map): void {
  for (const layerId of [BUSINESS_POINT_LAYER_ID, BUSINESS_POINT_LABEL_LAYER_ID]) {
    map.off("click", layerId, onBusinessPointClick);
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
  queueBusinessTrackCommit(map);
  queueBusinessPointCommit(map);
  const n = businessPointPayload.value.collection.features.length;
  const t = businessTrackPayload.value.collection.features.length;
  if (n > 0 || t > 0) {
    mapStatus.value = `${mapStatus.value} · 业务点 ${n} · 轨迹 ${t}`;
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
    unbindBusinessPointPointer(map);
    clearBusinessTrackLayerState(map);
    clearBusinessPointLayerState(map);
    clearWorldAdminLayerState(map);
    map.remove();
  }
  mapInstance.value = null;
});

watch(
  () => [props.center[0], props.center[1], props.zoom] as const,
  () => syncCameraFromProps(),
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
      queueBusinessTrackCommit(map);
      queueBusinessPointCommit(map);
    });
  },
  { deep: true },
);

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
  () => props.selectedFeatureId,
  (selectedFeatureId) => {
    const map = mapInstance.value;
    if (!map) return;
    syncBusinessPointSelection(map, selectedFeatureId ?? null);
    syncBusinessTrackSelection(map, selectedFeatureId ?? null);
  },
);
</script>

<template>
  <article class="map-2d">
    <header class="map-2d__header">
      <h3 class="map-2d__title">{{ title }}</h3>
      <p v-if="mapStatus" class="map-2d__status" role="status">{{ mapStatus }}</p>
    </header>
    <div
      ref="mapRoot"
      class="map-2d__canvas"
      :style="{ height: `${height}px` }"
      role="application"
      :aria-label="`${title} 离线栅格地图`"
    />
  </article>
</template>

<style scoped>
.map-2d {
  width: 100%;
  min-width: 0;
  background: #fff;
  border-radius: 8px;
  padding: 12px 12px 8px;
  box-shadow:
    0 1px 2px rgba(15, 23, 42, 0.06),
    0 4px 12px rgba(15, 23, 42, 0.04);
  box-sizing: border-box;
}

.map-2d__header {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px 16px;
  margin-bottom: 8px;
}

.map-2d__title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: #0f172a;
}

.map-2d__status {
  margin: 0;
  font-size: 12px;
  color: #64748b;
}

.map-2d__canvas {
  width: 100%;
  min-height: 200px;
  border-radius: 6px;
  overflow: hidden;
}
</style>