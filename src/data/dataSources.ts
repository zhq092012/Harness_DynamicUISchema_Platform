import {
  satelliteInventory,
  satelliteOverview,
  satelliteTrend,
  satelliteTypeStats,
  satelliteView,
  uiState,
} from "@/data/mockData";

/**
 * 已注册的 DataSource 标识与对象映射（可扩展）。
 */
export const dataSourceRegistry: Record<string, object> = {
  satelliteOverview,
  satelliteTypeStats,
  satelliteTrend,
  satelliteInventory,
  uiState,
  satelliteView,
};

/**
 * 按 source 标识获取数据源根对象。
 *
 * @param sourceId - Schema bindings 中的 source 字段
 * @returns 数据源对象；不存在时 undefined
 */
export function getDataSource(sourceId: string): object | undefined {
  return dataSourceRegistry[sourceId];
}

/**
 * 当前已注册的全部 DataSource 标识（调试 / 状态栏用）。
 */
export function listDataSourceIds(): string[] {
  return Object.keys(dataSourceRegistry);
}