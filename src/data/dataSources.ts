import { ref } from "vue";
import { traceMapMockPipeline } from "@/dev/mapMockDataTrace";
import {
  satelliteInventory,
  satelliteOverview,
  satelliteTrend,
  satelliteTypeStats,
  satelliteView,
  mapLayerState,
  satelliteMapData,
  satelliteTopologyGraph,
  uiState,
} from "@/data/mockData";
import { simulationMapView, simulationState } from "@/data/simulationState";

/**
 * Mock DataSource 就地变更时递增，驱动 SchemaRenderer 重新执行 BindingEngine。
 */
export const dataSourceBindRevision = ref(0);

/**
 * 在修改 dataSourceRegistry 内对象后调用，触发绑定了 DataSource 的组件刷新。
 */
export function notifyDataSourcesChanged(): void {
  dataSourceBindRevision.value += 1;
  traceMapMockPipeline(2, "notifyDataSourcesChanged", {
    revision: dataSourceBindRevision.value,
  });
}

/**
 * 已注册的 DataSource 标识与对象映射（可扩展）。
 */
export const dataSourceRegistry: Record<string, object> = {
  satelliteOverview,
  satelliteTypeStats,
  satelliteTrend,
  satelliteInventory,
  uiState,
  mapLayerState,
  satelliteMapData,
  satelliteView,
  simulationState,
  simulationMapView,
  satelliteTopologyGraph,
};

/**
 * 按 source 标识获取数据源根对象（不做副作用）。
 *
 * @param sourceId - Schema bindings 中的 source 字段
 * @returns 数据源对象；不存在时 undefined
 */
export function getDataSourceRoot(sourceId: string): object | undefined {
  const root = dataSourceRegistry[sourceId];
  if (root !== undefined && typeof root === "object") {
    return root;
  }
  return undefined;
}

/**
 * 按 source 标识获取数据源根对象；若 registry 缺项则尝试从 mock 导出补挂（防 HMR/加载顺序）。
 *
 * @param sourceId - Schema bindings 中的 source 字段
 * @returns 数据源对象；不存在时 undefined
 */
export function getDataSource(sourceId: string): object | undefined {
  const existing = getDataSourceRoot(sourceId);
  if (existing) return existing;

  const fallback = FALLBACK_SOURCE_EXPORTS[sourceId];
  if (fallback !== undefined && typeof fallback === "object") {
    dataSourceRegistry[sourceId] = fallback;
    return fallback;
  }

  return undefined;
}

/** 与 registry 同批 mock 导出，用于运行时补挂 */
const FALLBACK_SOURCE_EXPORTS: Record<string, object> = {
  satelliteOverview,
  satelliteTypeStats,
  satelliteTrend,
  satelliteInventory,
  uiState,
  mapLayerState,
  satelliteMapData,
  satelliteView,
  simulationState,
  simulationMapView,
  satelliteTopologyGraph,
};

/**
 * 当前已注册的全部 DataSource 标识（调试 / 状态栏用）。
 */
export function listDataSourceIds(): string[] {
  return Object.keys(dataSourceRegistry);
}