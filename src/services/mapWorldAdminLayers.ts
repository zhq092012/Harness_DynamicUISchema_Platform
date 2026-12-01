import type { Map } from "maplibre-gl";
import { loadWorldAdminGeoJson } from "@/services/geoJsonService";

/** 世界国界 GeoJSON Source id */
export const WORLD_ADMIN_SOURCE_ID = "world-admin";

/** 国家区域填充图层 id */
export const WORLD_FILL_LAYER_ID = "world-fill";

/** 国家边界线图层 id */
export const WORLD_BOUNDARY_LAYER_ID = "world-boundary";

/**
 * 与世界图层相关的 Map2D Props 子集。
 */
export interface WorldLayerStyleProps {
  showWorldBoundary: boolean;
  showWorldFill: boolean;
  worldBoundaryColor: string;
  worldBoundaryWidth: number;
  worldFillColor: string;
  worldFillOpacity: number;
}

/** 每个 Map 实例是否已完成 Source/Layer 挂载 */
const layersInstalledByMap = new WeakMap<Map, boolean>();

/** 进行中的安装任务，防止 style 切换时并发重复 addLayer */
const installInFlightByMap = new WeakMap<Map, Promise<void>>();

/**
 * 判断世界国界 Source 是否已存在。
 *
 * @param map - MapLibre 地图
 */
function hasWorldSource(map: Map): boolean {
  return Boolean(map.getSource(WORLD_ADMIN_SOURCE_ID));
}

/**
 * 将显隐与绘制样式同步到已存在的图层。
 *
 * @param map - MapLibre 地图
 * @param styleProps - 世界图层 Props
 */
export function syncWorldAdminLayerStyle(
  map: Map,
  styleProps: WorldLayerStyleProps,
): void {
  if (!layersInstalledByMap.get(map)) return;

  const boundaryVis = styleProps.showWorldBoundary ? "visible" : "none";
  const fillVis = styleProps.showWorldFill ? "visible" : "none";

  if (map.getLayer(WORLD_BOUNDARY_LAYER_ID)) {
    map.setLayoutProperty(WORLD_BOUNDARY_LAYER_ID, "visibility", boundaryVis);
    map.setPaintProperty(
      WORLD_BOUNDARY_LAYER_ID,
      "line-color",
      styleProps.worldBoundaryColor,
    );
    map.setPaintProperty(
      WORLD_BOUNDARY_LAYER_ID,
      "line-width",
      styleProps.worldBoundaryWidth,
    );
    map.setPaintProperty(WORLD_BOUNDARY_LAYER_ID, "line-opacity", 0.7);
  }

  if (map.getLayer(WORLD_FILL_LAYER_ID)) {
    map.setLayoutProperty(WORLD_FILL_LAYER_ID, "visibility", fillVis);
    map.setPaintProperty(
      WORLD_FILL_LAYER_ID,
      "fill-color",
      styleProps.worldFillColor,
    );
    map.setPaintProperty(
      WORLD_FILL_LAYER_ID,
      "fill-opacity",
      styleProps.worldFillOpacity,
    );
  }
}

/**
 * 在地图 style 加载完成后挂载世界 Admin 图层（幂等；GeoJSON 走全局缓存）。
 *
 * @param map - MapLibre 地图
 * @param styleProps - 初始样式
 */
export function ensureWorldAdminLayers(
  map: Map,
  styleProps: WorldLayerStyleProps,
): Promise<void> {
  if (!map.isStyleLoaded()) {
    return Promise.reject(new Error("地图 style 尚未就绪，无法 addSource"));
  }

  if (hasWorldSource(map) && layersInstalledByMap.get(map)) {
    syncWorldAdminLayerStyle(map, styleProps);
    return Promise.resolve();
  }

  const inFlight = installInFlightByMap.get(map);
  if (inFlight) {
    return inFlight.then(() => syncWorldAdminLayerStyle(map, styleProps));
  }

  const task = (async (): Promise<void> => {
    const { collection } = await loadWorldAdminGeoJson();

    if (!map.isStyleLoaded()) return;

    if (!hasWorldSource(map)) {
      map.addSource(WORLD_ADMIN_SOURCE_ID, {
        type: "geojson",
        data: collection,
      });
    } else {
      const src = map.getSource(WORLD_ADMIN_SOURCE_ID);
      if (src && "setData" in src && typeof src.setData === "function") {
        src.setData(collection);
      }
    }

    if (!map.getLayer(WORLD_FILL_LAYER_ID)) {
      map.addLayer({
        id: WORLD_FILL_LAYER_ID,
        type: "fill",
        source: WORLD_ADMIN_SOURCE_ID,
        paint: {
          "fill-color": styleProps.worldFillColor,
          "fill-opacity": styleProps.worldFillOpacity,
        },
        layout: {
          visibility: styleProps.showWorldFill ? "visible" : "none",
        },
      });
    }

    if (!map.getLayer(WORLD_BOUNDARY_LAYER_ID)) {
      map.addLayer({
        id: WORLD_BOUNDARY_LAYER_ID,
        type: "line",
        source: WORLD_ADMIN_SOURCE_ID,
        paint: {
          "line-color": styleProps.worldBoundaryColor,
          "line-width": styleProps.worldBoundaryWidth,
          "line-opacity": 0.7,
        },
        layout: {
          visibility: styleProps.showWorldBoundary ? "visible" : "none",
        },
      });
    }

    layersInstalledByMap.set(map, true);
    syncWorldAdminLayerStyle(map, styleProps);
  })();

  installInFlightByMap.set(map, task);

  return task.finally(() => {
    installInFlightByMap.delete(map);
  });
}

/**
 * 地图销毁时清除 WeakMap 标记（map.remove 后实例不可再用）。
 *
 * @param map - 即将销毁的地图
 */
export function clearWorldAdminLayerState(map: Map): void {
  layersInstalledByMap.delete(map);
  installInFlightByMap.delete(map);
}