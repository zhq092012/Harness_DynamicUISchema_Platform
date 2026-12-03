import type { DataSourceManifestEntry } from "@/manifests/types";
import { getDataSource } from "@/data/dataSources";

/**
 * 与 src/data/dataSources.ts 注册表一致的数据源 Manifest。
 * 禁止使用 satelliteTypeDistribution、satelliteList 等未注册别名。
 */
export const dataSourceCatalog: DataSourceManifestEntry[] = [
  {
    id: "satelliteOverview",
    name: "卫星态势概览",
    description: "MetricCard 数值来源",
    fields: [
      { path: "total", type: "number", bindable: true, description: "卫星总数" },
      { path: "normal", type: "number", bindable: true, description: "正常数量" },
      { path: "abnormal", type: "number", bindable: true, description: "异常数量" },
      { path: "coverage", type: "number", bindable: true, description: "覆盖率" },
    ],
  },
  {
    id: "satelliteTypeStats",
    name: "卫星类型统计",
    description: "BarChart.data 来源",
    fields: [
      {
        path: "rows",
        type: "array",
        bindable: true,
        description: "分类统计行，含 category、count 字段",
      },
    ],
  },
  {
    id: "satelliteTrend",
    name: "卫星趋势",
    description: "LineChart.data 来源，多系列时间序列",
    fields: [
      {
        path: "rows",
        type: "array",
        bindable: true,
        description: "时间序列行，含 time、normal、abnormal 等字段",
      },
    ],
  },
  {
    id: "satelliteInventory",
    name: "卫星台账",
    description: "原始卫星列表（未筛选）",
    fields: [
      {
        path: "rows",
        type: "array",
        bindable: true,
        description: "卫星行，含 id、name、type、status",
      },
    ],
  },
  {
    id: "satelliteView",
    name: "卫星视图",
    description: "派生视图数据",
    fields: [
      {
        path: "filteredSatellites",
        type: "array",
        bindable: true,
        description: "按 uiState.selectedType 筛选后的列表，供 DataTable.data",
      },
    ],
  },
  {
    id: "uiState",
    name: "UI 交互状态",
    description: "ActionEngine 写入，BindingEngine 读取",
    fields: [
      {
        path: "selectedType",
        type: "string|null",
        bindable: true,
        description: "当前筛选的卫星类型，对应 BarChart.selectedCategory",
      },
      {
        path: "selectedSatelliteId",
        type: "string|null",
        bindable: true,
        description: "当前选中卫星 id，对应 DataTable.selectedRowId",
      },
      {
        path: "selectedRegionId",
        type: "string|null",
        bindable: true,
        description: "当前选中监视区域 id，对应 Map2D.selectedRegionId",
      },
      {
        path: "selectedGraphNodeId",
        type: "string|null",
        bindable: true,
        description: "当前选中图谱节点 id，对应 GraphView.selectedNodeId",
      },
    ],
  },
  {
    id: "satelliteTopologyGraph",
    name: "卫星拓扑图谱",
    description: "GraphView.data 默认来源：nodes / edges",
    fields: [
      {
        path: "graph",
        type: "object",
        bindable: true,
        description: "完整图谱 { nodes, edges }，推荐绑定 GraphView.data",
      },
      {
        path: "nodes",
        type: "array",
        bindable: true,
        description: "图谱节点数组",
      },
      {
        path: "edges",
        type: "array",
        bindable: true,
        description: "图谱边数组",
      },
    ],
  },
  {
    id: "satelliteMapData",
    name: "卫星与地面站地图",
    description:
      "Map2D 业务 GeoJSON：featureCollection 点位、trackCollection 卫星轨迹",
    fields: [
      {
        path: "featureCollection",
        type: "object",
        bindable: true,
        description: "GeoJSON FeatureCollection，含 satellite / ground-station Point",
      },
      {
        path: "trackCollection",
        type: "object",
        bindable: true,
        description:
          "GeoJSON FeatureCollection，LineString；properties.id 对应卫星业务 id，kind=satellite-track",
      },
      {
        path: "regionCollection",
        type: "object",
        bindable: true,
        description:
          "GeoJSON FeatureCollection，Polygon/MultiPolygon；properties.id 唯一，可含 color/fillOpacity/lineColor",
      },
    ],
  },
  {
    id: "mapLayerState",
    name: "地图图层状态",
    description: "Map2D 世界国界 fill/line Props 绑定来源",
    fields: [
      {
        path: "showWorldBoundary",
        type: "boolean",
        bindable: true,
        description: "Map2D.showWorldBoundary",
      },
      {
        path: "showWorldFill",
        type: "boolean",
        bindable: true,
        description: "Map2D.showWorldFill",
      },
      {
        path: "worldBoundaryColor",
        type: "string",
        bindable: true,
        description: "Map2D.worldBoundaryColor",
      },
      {
        path: "worldBoundaryWidth",
        type: "number",
        bindable: true,
        description: "Map2D.worldBoundaryWidth",
      },
      {
        path: "worldFillColor",
        type: "string",
        bindable: true,
        description: "Map2D.worldFillColor",
      },
      {
        path: "worldFillOpacity",
        type: "number",
        bindable: true,
        description: "Map2D.worldFillOpacity",
      },
    ],
  },
  {
    id: "simulationState",
    name: "仿真时间状态",
    description: "时间轴与动态地图共享；ActionRegistry 写入",
    fields: [
      { path: "startTime", type: "number", bindable: true, description: "起点毫秒" },
      { path: "endTime", type: "number", bindable: true, description: "终点毫秒" },
      { path: "currentTime", type: "number", bindable: true, description: "当前毫秒" },
      { path: "isPlaying", type: "boolean", bindable: true, description: "是否播放中" },
      { path: "playbackSpeed", type: "number", bindable: true, description: "倍速" },
    ],
  },
  {
    id: "simulationMapView",
    name: "仿真地图视图",
    description: "按 currentTime 派生的 GeoJSON；动态 Map2D 绑定此源",
    fields: [
      {
        path: "featureCollection",
        type: "object",
        bindable: true,
        description: "含移动卫星点与静态地面站",
      },
      {
        path: "trackCollection",
        type: "object",
        bindable: true,
        description: "截断后的轨迹 LineString",
      },
    ],
  },
];

const fieldIndex = new Map<string, Set<string>>();
for (const ds of dataSourceCatalog) {
  fieldIndex.set(
    ds.id,
    new Set(ds.fields.map((f) => f.path)),
  );
}

/**
 * 校验数据源与 path 是否在 Manifest 中声明。
 */
export function isDeclaredDataSourcePath(sourceId: string, path: string): boolean {
  const paths = fieldIndex.get(sourceId);
  if (!paths) return false;
  return paths.has(path);
}

/**
 * 返回可绑定的 path 列表。
 */
export function getBindablePathsForSource(sourceId: string): string[] {
  const entry = dataSourceCatalog.find((d) => d.id === sourceId);
  if (!entry) return [];
  return entry.fields.filter((f) => f.bindable).map((f) => f.path);
}

/**
 * 数据源是否在 Manifest 中声明，且已在运行时 dataSourceRegistry 挂载。
 */
export function isRegisteredDataSource(sourceId: string): boolean {
  if (!fieldIndex.has(sourceId)) return false;
  const root = getDataSource(sourceId);
  return root !== undefined && typeof root === "object";
}