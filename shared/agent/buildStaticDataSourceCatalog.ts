import {
  CLIENT_DERIVED_DATA_SOURCES,
  FORBIDDEN_DATA_SOURCE_ALIASES,
} from "./dataSourceGoalHints.ts";

/**
 * DataSource 清单中单条 source 的摘要形状（与 MCP catalog 对齐的子集）。
 */
export interface CatalogSourceEntry {
  /** bindings.source */
  id: string;
  name?: string;
  description?: string;
  fields?: Array<{ path: string; type: string; bindable?: boolean; description?: string }>;
}

/**
 * demo 内置 DataSource 契约（MCP 不可用时的 HTTP 回退）。
 */
export interface StaticDataSourceCatalog {
  version: string;
  catalogKind: "demo-static";
  sources: CatalogSourceEntry[];
  forbiddenSourceAliases: string[];
  clientDerivedSources: string[];
  recommendedBindings: Record<string, string>;
}

/** 常用 bindings 推荐（与 Agent goal / 组件 examples 一致）。 */
const RECOMMENDED_BINDINGS: Record<string, string> = {
  "metric-card.value": "satelliteOverview.total | normal | abnormal | coverage",
  "bar-chart.data": "satelliteTypeStats.rows",
  "pie-chart.data": "satelliteTypeStats.rows",
  "line-chart.data": "satelliteTrend.rows",
  "data-table.data": "satelliteView.filteredSatellites",
  "map-2d.geojson": "satelliteMapData.featureCollection（静态）或 simulationMapView.featureCollection（动态）",
  "map-2d.tracks": "satelliteMapData.trackCollection 或 simulationMapView.trackCollection",
  "map-2d.regions": "satelliteMapData.regionCollection",
  "graph-view.data": "satelliteTopologyGraph.graph",
  "simulation-timeline / time-slider": "simulationState.startTime|endTime|currentTime|isPlaying|playbackSpeed",
};

/**
 * 由服务端 DataSource Manifest 构建静态 catalog JSON。
 *
 * @param sources - `dataSourceManifest.sources` 或等价列表
 */
export function buildStaticDataSourceCatalog(
  sources: CatalogSourceEntry[],
): StaticDataSourceCatalog {
  return {
    version: "1.0",
    catalogKind: "demo-static",
    sources,
    forbiddenSourceAliases: [...FORBIDDEN_DATA_SOURCE_ALIASES],
    clientDerivedSources: [...CLIENT_DERIVED_DATA_SOURCES],
    recommendedBindings: { ...RECOMMENDED_BINDINGS },
  };
}