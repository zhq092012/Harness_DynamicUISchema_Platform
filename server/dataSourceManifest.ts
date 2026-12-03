/**
 * DataSource Manifest：与 src/data/dataSources.ts 注册表一致。
 */
export const dataSourceManifest = {
  version: "1.0",
  sources: [
    {
      id: "satelliteOverview",
      name: "卫星态势概览",
      description: "MetricCard 数值",
      fields: [
        { path: "total", type: "number", bindable: true },
        { path: "normal", type: "number", bindable: true },
        { path: "abnormal", type: "number", bindable: true },
        { path: "coverage", type: "number", bindable: true },
      ],
    },
    {
      id: "satelliteTypeStats",
      name: "卫星类型统计",
      description: "BarChart.data，勿用 satelliteTypeDistribution",
      fields: [{ path: "rows", type: "array", bindable: true }],
    },
    {
      id: "satelliteTrend",
      name: "卫星趋势",
      description: "LineChart.data，多系列时间序列",
      fields: [{ path: "rows", type: "array", bindable: true }],
    },
    {
      id: "satelliteInventory",
      name: "卫星台账",
      description: "全量列表，勿用 satelliteList",
      fields: [{ path: "rows", type: "array", bindable: true }],
    },
    {
      id: "satelliteView",
      name: "卫星筛选视图",
      description: "DataTable.data 推荐来源",
      fields: [{ path: "filteredSatellites", type: "array", bindable: true }],
    },
    {
      id: "uiState",
      name: "UI 状态",
      description: "筛选与高亮",
      fields: [
        { path: "selectedType", type: "string|null", bindable: true },
        { path: "selectedSatelliteId", type: "string|null", bindable: true },
        { path: "selectedRegionId", type: "string|null", bindable: true },
        { path: "selectedGraphNodeId", type: "string|null", bindable: true },
      ],
    },
    {
      id: "satelliteTopologyGraph",
      name: "卫星拓扑图谱",
      description: "GraphView.data（nodes + edges）",
      fields: [
        { path: "graph", type: "object", bindable: true },
        { path: "nodes", type: "array", bindable: true },
        { path: "edges", type: "array", bindable: true },
      ],
    },
    {
      id: "satelliteMapData",
      name: "卫星与地面站地图",
      description: "Map2D geojson / tracks / regionCollection",
      fields: [
        { path: "featureCollection", type: "object", bindable: true },
        { path: "trackCollection", type: "object", bindable: true },
        { path: "regionCollection", type: "object", bindable: true },
      ],
    },
    {
      id: "mapLayerState",
      name: "地图图层状态",
      description: "Map2D 世界国界图层 Props",
      fields: [
        { path: "showWorldBoundary", type: "boolean", bindable: true },
        { path: "showWorldFill", type: "boolean", bindable: true },
        { path: "worldBoundaryColor", type: "string", bindable: true },
        { path: "worldBoundaryWidth", type: "number", bindable: true },
        { path: "worldFillColor", type: "string", bindable: true },
        { path: "worldFillOpacity", type: "number", bindable: true },
      ],
    },
    {
      id: "simulationState",
      name: "仿真时间状态",
      description: "时间轴 bindings + 播放 Action",
      fields: [
        { path: "startTime", type: "number", bindable: true },
        { path: "endTime", type: "number", bindable: true },
        { path: "currentTime", type: "number", bindable: true },
        { path: "isPlaying", type: "boolean", bindable: true },
        { path: "playbackSpeed", type: "number", bindable: true },
      ],
    },
    {
      id: "simulationMapView",
      name: "仿真地图视图",
      description: "动态 Map2D geojson/tracks",
      fields: [
        { path: "featureCollection", type: "object", bindable: true },
        { path: "trackCollection", type: "object", bindable: true },
      ],
    },
  ],
};