/**
 * HTTP 层组件 Manifest 导出（与 src/manifests/componentCatalog.ts 契约一致）。
 * 服务端不引用 @ 别名，此处手写与 catalog 同步的 JSON 结构。
 */

export interface ComponentPropSchema {
  type: string;
  required: boolean;
  bindable: boolean;
  description?: string;
  enum?: string[];
  items?: Record<string, unknown>;
}

export interface ComponentEventSchema {
  description?: string;
  payload: Record<string, string>;
}

export interface ComponentManifest {
  type: string;
  name: string;
  description: string;
  props: Record<string, ComponentPropSchema>;
  events: Record<string, ComponentEventSchema>;
  examples: Record<string, unknown>[];
}

export const metricCardManifest: ComponentManifest = {
  type: "metric-card",
  name: "指标卡片",
  description: "用于展示单个统计指标",
  props: {
    title: { type: "string", required: true, bindable: false, description: "指标标题" },
    value: { type: "number|string", required: true, bindable: true, description: "指标数值" },
    unit: { type: "string", required: false, bindable: false, description: "单位" },
    status: {
      type: "string",
      required: false,
      bindable: true,
      enum: ["normal", "success", "warning", "danger"],
    },
  },
  events: {},
  examples: [
    {
      props: { title: "卫星总数", unit: "颗", status: "normal" },
      bindings: { value: { source: "satelliteOverview", path: "total" } },
    },
  ],
};

export const barChartManifest: ComponentManifest = {
  type: "bar-chart",
  name: "柱状图",
  description: "按分类展示数值型指标",
  props: {
    title: { type: "string", required: true, bindable: false, description: "图表标题" },
    data: { type: "array", required: true, bindable: true, description: "数据行" },
    categoryField: { type: "string", required: true, bindable: false, description: "分类字段名" },
    valueField: { type: "string", required: true, bindable: false, description: "数值字段名" },
    selectedCategory: {
      type: "string",
      required: false,
      bindable: true,
      description: "高亮分类",
    },
    orientation: {
      type: "string",
      required: false,
      bindable: false,
      description: "柱状图方向，默认 vertical",
      enum: ["vertical", "horizontal"],
    },
  },
  events: {
    "category-click": {
      description: "点击柱子",
      payload: { category: "string", value: "number" },
    },
  },
  examples: [
    {
      props: { title: "卫星类型分布", categoryField: "category", valueField: "count" },
      bindings: {
        data: { source: "satelliteTypeStats", path: "rows" },
        selectedCategory: { source: "uiState", path: "selectedType" },
      },
      events: {
        "category-click": {
          action: "setSatelliteTypeFilter",
          args: { type: "$event.category" },
        },
      },
    },
  ],
};

export const pieChartManifest: ComponentManifest = {
  type: "pie-chart",
  name: "饼图",
  description:
    "饼图/环形图；绑定 satelliteTypeStats.rows 等数组数据源；EventEngine 仅支持 args 使用 $event.category",
  props: {
    title: { type: "string", required: true, bindable: false, description: "图表标题" },
    data: {
      type: "array",
      required: true,
      bindable: true,
      description: "数据行数组",
      items: { type: "object" },
    },
    categoryField: {
      type: "string",
      required: false,
      bindable: false,
      description: "分类字段，默认 category",
    },
    valueField: {
      type: "string",
      required: false,
      bindable: false,
      description: "数值字段，默认 count",
    },
    showLegend: {
      type: "boolean",
      required: false,
      bindable: false,
      description: "显示图例，默认 true",
    },
    showLabel: {
      type: "boolean",
      required: false,
      bindable: false,
      description: "显示扇区标签，默认 false",
    },
    showPercentage: {
      type: "boolean",
      required: false,
      bindable: false,
      description: "标签含百分比，默认 true",
    },
    innerRadius: {
      type: "string|number",
      required: false,
      bindable: false,
      description: "内半径，0 为饼图，40 等为环形图",
    },
    height: {
      type: "number",
      required: false,
      bindable: false,
      description: "高度 px，默认 280",
    },
  },
  events: {
    "segment-click": {
      description: "点击扇区",
      payload: { category: "string", value: "number" },
    },
  },
  examples: [
    {
      props: {
        title: "卫星类型分布（饼图）",
        categoryField: "category",
        valueField: "count",
        showLegend: true,
        showLabel: true,
        showPercentage: true,
        innerRadius: 0,
      },
      bindings: {
        data: { source: "satelliteTypeStats", path: "rows" },
      },
      events: {
        "segment-click": {
          action: "setSatelliteTypeFilter",
          args: { type: "$event.category" },
        },
      },
    },
  ],
};

export const lineChartManifest: ComponentManifest = {
  type: "line-chart",
  name: "折线图",
  description:
    "时间趋势与多系列对比；绑定 satelliteTrend.rows；series 为 props 内 { field, name }[]；第一版无 events",
  props: {
    title: { type: "string", required: true, bindable: false, description: "图表标题" },
    data: {
      type: "array",
      required: true,
      bindable: true,
      description: "数据行",
      items: { type: "object" },
    },
    xField: { type: "string", required: false, bindable: false, description: "默认 time" },
    series: {
      type: "array",
      required: true,
      bindable: false,
      description: "{ field, name }[]",
      items: {
        type: "object",
        properties: { field: { type: "string" }, name: { type: "string" } },
        required: ["field", "name"],
      },
    },
    showLegend: { type: "boolean", required: false, bindable: false, description: "默认 true" },
    showTooltip: { type: "boolean", required: false, bindable: false, description: "默认 true" },
    smooth: { type: "boolean", required: false, bindable: false, description: "默认 false" },
    showSymbol: { type: "boolean", required: false, bindable: false, description: "默认 true" },
    height: { type: "number", required: false, bindable: false, description: "默认 280" },
    xAxisName: { type: "string", required: false, bindable: false, description: "X 轴名" },
    yAxisName: { type: "string", required: false, bindable: false, description: "Y 轴名" },
  },
  events: {},
  examples: [
    {
      props: {
        title: "卫星数量趋势",
        xField: "time",
        series: [
          { field: "normal", name: "正常卫星" },
          { field: "abnormal", name: "异常卫星" },
        ],
        smooth: true,
        xAxisName: "时间",
        yAxisName: "数量",
      },
      bindings: { data: { source: "satelliteTrend", path: "rows" } },
    },
  ],
};

export const dataTableManifest: ComponentManifest = {
  type: "data-table",
  name: "数据表格",
  description: "动态列表格",
  props: {
    title: { type: "string", required: true, bindable: false, description: "表格标题" },
    data: { type: "array", required: true, bindable: true, description: "行数据" },
    columns: {
      type: "array",
      required: true,
      bindable: false,
      description: "列定义 { field, label }[]",
    },
    selectedRowId: {
      type: "string",
      required: false,
      bindable: true,
      description: "高亮行 id（勿用 selectedRow）",
    },
    rowKey: { type: "string", required: false, bindable: false, description: "默认 id" },
  },
  events: {
    "row-click": {
      description: "点击行",
      payload: { id: "string", name: "string", type: "string", status: "string" },
    },
    "clear-filter": { description: "清除筛选", payload: {} },
  },
  examples: [
    {
      props: {
        title: "卫星列表",
        rowKey: "id",
        columns: [
          { field: "id", label: "编号" },
          { field: "name", label: "名称" },
          { field: "type", label: "类型" },
          { field: "status", label: "状态" },
        ],
      },
      bindings: {
        data: { source: "satelliteView", path: "filteredSatellites" },
        selectedRowId: { source: "uiState", path: "selectedSatelliteId" },
      },
      events: {
        "row-click": { action: "selectSatellite", args: { id: "$event.id" } },
        "clear-filter": { action: "clearSatelliteFilter" },
      },
    },
  ],
};

export const map2dManifest: ComponentManifest = {
  type: "map-2d",
  name: "二维地图",
  description:
    "离线 JPEG（z4–z8）+ world.geojson Admin-0；国界数据 HTTP 加载，不写 Schema；showWorld* 等可 bindings",
  props: {
    title: {
      type: "string",
      required: false,
      bindable: false,
      description: "标题，默认「二维地图」",
    },
    height: {
      type: "number",
      required: false,
      bindable: false,
      description: "高度 px，默认 420",
    },
    center: {
      type: "array",
      required: false,
      bindable: false,
      description: "[经度, 纬度] WGS84，默认 [116.4, 39.9]",
    },
    zoom: {
      type: "number",
      required: false,
      bindable: false,
      description: "初始缩放，默认 5",
    },
    minZoom: {
      type: "number",
      required: false,
      bindable: false,
      description: "最小缩放，默认 4",
    },
    maxZoom: {
      type: "number",
      required: false,
      bindable: false,
      description: "最大缩放，默认 8",
    },
    tileScheme: {
      type: "string",
      required: false,
      bindable: false,
      description: "xyz 或 tms，默认 xyz",
      enum: ["xyz", "tms"],
    },
    showWorldBoundary: {
      type: "boolean",
      required: false,
      bindable: true,
      description: "国家边界线",
    },
    showWorldFill: {
      type: "boolean",
      required: false,
      bindable: true,
      description: "国家填充",
    },
    worldBoundaryColor: {
      type: "string",
      required: false,
      bindable: true,
      description: "边界颜色",
    },
    worldBoundaryWidth: {
      type: "number",
      required: false,
      bindable: true,
      description: "边界线宽",
    },
    worldFillColor: {
      type: "string",
      required: false,
      bindable: true,
      description: "填充色",
    },
    worldFillOpacity: {
      type: "number",
      required: false,
      bindable: true,
      description: "填充透明度",
    },
    geojson: {
      type: "object",
      required: false,
      bindable: true,
      description: "业务 GeoJSON FeatureCollection（Point）",
    },
    tracks: {
      type: "object",
      required: false,
      bindable: true,
      description:
        "卫星轨迹 FeatureCollection（LineString）；绑定 satelliteMapData.trackCollection",
    },
    showSatelliteTracks: {
      type: "boolean",
      required: false,
      bindable: false,
      description:
        "轨迹显隐。无轨迹需求时为 false 且不要 bindings.tracks；静态/动态轨迹为 true",
    },
    showBusinessPoints: {
      type: "boolean",
      required: false,
      bindable: false,
      description: "业务点显隐",
    },
    showPointLabels: {
      type: "boolean",
      required: false,
      bindable: false,
      description: "点位标签",
    },
    selectedFeatureId: {
      type: "string|null",
      required: false,
      bindable: true,
      description: "选中卫星 id，绑定 uiState.selectedSatelliteId",
    },
    regions: {
      type: "object",
      required: false,
      bindable: true,
      description: "Polygon/MultiPolygon FeatureCollection → satelliteMapData.regionCollection",
    },
    showRegions: {
      type: "boolean",
      required: false,
      bindable: false,
      description: "区域显隐，无区域需求为 false",
    },
    showRegionLabels: {
      type: "boolean",
      required: false,
      bindable: false,
      description: "区域名称",
    },
    selectedRegionId: {
      type: "string|null",
      required: false,
      bindable: true,
      description: "选中区域 → uiState.selectedRegionId",
    },
  },
  events: {
    "feature-click": {
      description: "点击卫星点；地面站不触发",
      payload: { id: "string", kind: "satellite" },
    },
    "region-click": {
      description: "点击监视区域",
      payload: {
        regionId: "string",
        regionName: "string",
        areaType: "string",
        properties: "object",
      },
    },
  },
  examples: [
    {
      props: {
        title: "场景A 卫星态势（无轨迹）",
        center: [116.4, 39.9],
        zoom: 5,
        height: 520,
        showBusinessPoints: true,
        showPointLabels: true,
        showSatelliteTracks: false,
      },
      bindings: {
        geojson: { source: "satelliteMapData", path: "featureCollection" },
        selectedFeatureId: { source: "uiState", path: "selectedSatelliteId" },
      },
      events: {
        "feature-click": {
          action: "selectSatellite",
          args: { id: "$event.id" },
        },
      },
    },
    {
      props: {
        title: "场景B 静态轨迹",
        center: [116.4, 39.9],
        zoom: 5,
        height: 520,
        showBusinessPoints: true,
        showPointLabels: true,
        showSatelliteTracks: true,
      },
      bindings: {
        geojson: { source: "satelliteMapData", path: "featureCollection" },
        tracks: { source: "satelliteMapData", path: "trackCollection" },
        selectedFeatureId: { source: "uiState", path: "selectedSatelliteId" },
      },
      events: {
        "feature-click": {
          action: "selectSatellite",
          args: { id: "$event.id" },
        },
      },
    },
    {
      props: {
        title: "场景C 动态轨迹",
        center: [116.4, 39.9],
        zoom: 5,
        height: 520,
        showBusinessPoints: true,
        showPointLabels: true,
        showSatelliteTracks: true,
      },
      bindings: {
        geojson: { source: "simulationMapView", path: "featureCollection" },
        tracks: { source: "simulationMapView", path: "trackCollection" },
        selectedFeatureId: { source: "uiState", path: "selectedSatelliteId" },
      },
      events: {
        "feature-click": {
          action: "selectSatellite",
          args: { id: "$event.id" },
        },
      },
    },
    {
      props: {
        title: "场景D 监视区域",
        center: [116.4, 39.9],
        zoom: 5,
        height: 520,
        showBusinessPoints: true,
        showRegions: true,
        showRegionLabels: true,
      },
      bindings: {
        geojson: { source: "satelliteMapData", path: "featureCollection" },
        regions: { source: "satelliteMapData", path: "regionCollection" },
        selectedRegionId: { source: "uiState", path: "selectedRegionId" },
      },
      events: {
        "region-click": {
          action: "selectRegion",
          args: { id: "$event.regionId" },
        },
      },
    },
    {
      props: {
        title: "默认世界地图",
        center: [116.4, 39.9],
        zoom: 6,
        tileScheme: "xyz",
        showWorldBoundary: true,
        showWorldFill: true,
      },
    },
    {
      props: {
        title: "仅边界",
        center: [116.4, 39.9],
        zoom: 6,
        showWorldBoundary: true,
        showWorldFill: false,
      },
    },
    {
      props: {
        title: "纯底图",
        center: [116.4, 39.9],
        zoom: 5,
        showWorldBoundary: false,
        showWorldFill: false,
      },
    },
  ],
};

export const timeSliderManifest: ComponentManifest = {
  type: "time-slider",
  name: "时间轴",
  description:
    "动态卫星轨迹专用（与 simulation-timeline 等价）；min/max/value/isPlaying/playbackSpeed 仅允许 bindings",
  props: {
    title: { type: "string", required: false, bindable: false },
    min: { type: "number", required: true, bindable: true },
    max: { type: "number", required: true, bindable: true },
    value: { type: "number", required: true, bindable: true },
    isPlaying: { type: "boolean", required: true, bindable: true },
    playbackSpeed: { type: "number", required: true, bindable: true },
  },
  events: {
    seek: { description: "拖动", payload: { time: "number" } },
    play: { description: "播放", payload: {} },
    pause: { description: "暂停", payload: {} },
    "speed-change": { description: "倍速", payload: { speed: "number" } },
    reset: { description: "重置", payload: {} },
  },
  examples: [
    {
      props: { title: "卫星运行时间轴" },
      bindings: {
        min: { source: "simulationState", path: "startTime" },
        max: { source: "simulationState", path: "endTime" },
        value: { source: "simulationState", path: "currentTime" },
        isPlaying: { source: "simulationState", path: "isPlaying" },
        playbackSpeed: { source: "simulationState", path: "playbackSpeed" },
      },
      events: {
        seek: { action: "setSimulationTime", args: { time: "$event.time" } },
        play: { action: "playSimulation" },
        pause: { action: "pauseSimulation" },
        "speed-change": { action: "setPlaybackSpeed", args: { speed: "$event.speed" } },
        reset: { action: "resetSimulation" },
      },
    },
  ],
};

export const simulationTimelineManifest: ComponentManifest = {
  type: "simulation-timeline",
  name: "仿真时间轴",
  description: "动态卫星轨迹场景专用；绑定 simulationState，事件驱动仿真 Action",
  props: {
    title: {
      type: "string",
      required: false,
      bindable: false,
      description: "标题",
    },
    startTime: { type: "number", required: true, bindable: true },
    endTime: { type: "number", required: true, bindable: true },
    currentTime: { type: "number", required: true, bindable: true },
    isPlaying: { type: "boolean", required: true, bindable: true },
    playbackSpeed: { type: "number", required: true, bindable: true },
  },
  events: {
    seek: { description: "拖动时间", payload: { time: "number" } },
    play: { description: "播放", payload: {} },
    pause: { description: "暂停", payload: {} },
    "speed-change": { description: "倍速", payload: { speed: "number" } },
    reset: { description: "重置", payload: {} },
  },
  examples: [
    {
      props: { title: "卫星运行仿真" },
      bindings: {
        startTime: { source: "simulationState", path: "startTime" },
        endTime: { source: "simulationState", path: "endTime" },
        currentTime: { source: "simulationState", path: "currentTime" },
        isPlaying: { source: "simulationState", path: "isPlaying" },
        playbackSpeed: { source: "simulationState", path: "playbackSpeed" },
      },
      events: {
        seek: { action: "setSimulationTime", args: { time: "$event.time" } },
        play: { action: "playSimulation" },
        pause: { action: "pauseSimulation" },
        "speed-change": { action: "setPlaybackSpeed", args: { speed: "$event.speed" } },
        reset: { action: "resetSimulation" },
      },
    },
  ],
};

export const graphViewManifest: ComponentManifest = {
  type: "graph-view",
  name: "关系图谱",
  description:
    "基于 AntV G6 的节点/边关系图；data 为 { nodes, edges }；不暴露 G6 底层 API",
  props: {
    title: { type: "string", required: false, bindable: false, description: "标题" },
    height: {
      type: "number",
      required: false,
      bindable: false,
      description: "画布高度（px），默认 480",
    },
    data: {
      type: "object",
      required: true,
      bindable: true,
      description: "nodes + edges 图谱数据",
    },
    layout: {
      type: "string",
      required: false,
      bindable: false,
      description: "布局",
      enum: ["force", "hierarchy", "grid", "circular"],
    },
    fitView: {
      type: "boolean",
      required: false,
      bindable: false,
      description: "是否适应画布",
    },
    showNodeLabels: { type: "boolean", required: false, bindable: false },
    showEdgeLabels: { type: "boolean", required: false, bindable: false },
    showToolbar: { type: "boolean", required: false, bindable: false },
    showLegend: { type: "boolean", required: false, bindable: false },
    selectable: { type: "boolean", required: false, bindable: false },
    draggable: { type: "boolean", required: false, bindable: false },
    zoomable: { type: "boolean", required: false, bindable: false },
    selectedNodeId: {
      type: "string|null",
      required: false,
      bindable: true,
      description: "选中节点 id → uiState.selectedGraphNodeId",
    },
  },
  events: {
    "node-click": {
      description: "点击节点",
      payload: {
        nodeId: "string",
        label: "string",
        type: "string",
        data: "object",
      },
    },
    "edge-click": {
      description: "点击边",
      payload: {
        edgeId: "string",
        source: "string",
        target: "string",
        type: "string",
        data: "object",
      },
    },
  },
  examples: [
    {
      props: {
        title: "卫星通信关系图",
        height: 520,
        layout: "force",
        fitView: true,
        showNodeLabels: true,
        showEdgeLabels: true,
        showToolbar: true,
        showLegend: true,
        selectable: true,
        draggable: true,
        zoomable: true,
      },
      bindings: {
        data: { source: "satelliteTopologyGraph", path: "graph" },
        selectedNodeId: { source: "uiState", path: "selectedGraphNodeId" },
      },
      events: {
        "node-click": {
          action: "selectGraphNode",
          args: { id: "$event.nodeId" },
        },
      },
    },
  ],
};

export const componentManifestByType: Record<string, ComponentManifest> = {
  "metric-card": metricCardManifest,
  "bar-chart": barChartManifest,
  "pie-chart": pieChartManifest,
  "line-chart": lineChartManifest,
  "data-table": dataTableManifest,
  "map-2d": map2dManifest,
  "graph-view": graphViewManifest,
  "simulation-timeline": simulationTimelineManifest,
  "time-slider": timeSliderManifest,
};