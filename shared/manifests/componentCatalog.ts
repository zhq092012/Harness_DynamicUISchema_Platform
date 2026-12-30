import type { ComponentTypeManifest } from "./types";

/**
 * 与 Vue 组件 defineProps / defineEmits 一致的组件 Manifest 目录。
 * 供 HTTP API、SchemaValidator、Qwen3 工具对齐契约。
 */
export const componentCatalog: Record<string, ComponentTypeManifest> = {
  "metric-card": {
    type: "metric-card",
    name: "指标卡片",
    description: "用于展示单个统计指标",
    props: {
      title: {
        type: "string",
        required: true,
        bindable: false,
        description: "指标标题",
      },
      value: {
        type: "number|string",
        required: true,
        bindable: true,
        description: "指标数值",
      },
      unit: {
        type: "string",
        required: false,
        bindable: false,
        description: "指标单位",
      },
      status: {
        type: "string",
        required: false,
        bindable: true,
        enum: ["normal", "success", "warning", "danger"],
        description: "状态样式",
      },
    },
    events: {},
    examples: [
      {
        props: { title: "卫星总数", unit: "颗", status: "normal" },
        bindings: {
          value: { source: "satelliteOverview", path: "total" },
        },
      },
    ],
  },
  "bar-chart": {
    type: "bar-chart",
    name: "柱状图",
    description: "按分类展示数值型指标的柱状图",
    props: {
      title: {
        type: "string",
        required: true,
        bindable: false,
        description: "图表标题",
      },
      data: {
        type: "array",
        required: true,
        bindable: true,
        description: "柱状图数据行",
        items: { type: "object" },
      },
      categoryField: {
        type: "string",
        required: true,
        bindable: false,
        description: "数据中分类字段名",
      },
      valueField: {
        type: "string",
        required: true,
        bindable: false,
        description: "数据中数值字段名",
      },
      selectedCategory: {
        type: "string",
        required: false,
        bindable: true,
        description: "当前高亮的分类",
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
        payload: {
          category: "string",
          value: "number",
        },
      },
    },
    examples: [
      {
        props: {
          title: "卫星类型分布",
          categoryField: "category",
          valueField: "count",
        },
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
  },
  "pie-chart": {
    type: "pie-chart",
    name: "饼图",
    description:
      "按分类展示占比的饼图/环形图；数据行字段由 categoryField、valueField 指定；仅 data 支持 bindings",
    props: {
      title: {
        type: "string",
        required: true,
        bindable: false,
        description: "图表标题",
      },
      data: {
        type: "array",
        required: true,
        bindable: true,
        description: "饼图数据行（对象数组）",
        items: { type: "object" },
      },
      categoryField: {
        type: "string",
        required: false,
        bindable: false,
        description: "分类字段名，默认 category",
      },
      valueField: {
        type: "string",
        required: false,
        bindable: false,
        description: "数值字段名，默认 count",
      },
      showLegend: {
        type: "boolean",
        required: false,
        bindable: false,
        description: "是否显示图例，默认 true",
      },
      showLabel: {
        type: "boolean",
        required: false,
        bindable: false,
        description: "是否在扇区显示标签，默认 false",
      },
      showPercentage: {
        type: "boolean",
        required: false,
        bindable: false,
        description: "标签是否显示百分比（需 showLabel 为 true），默认 true",
      },
      innerRadius: {
        type: "string|number",
        required: false,
        bindable: false,
        description: "环形图内半径（如 40 或 \"40%\"）；0 为普通饼图，默认 0",
      },
      height: {
        type: "number",
        required: false,
        bindable: false,
        description: "图表高度（像素），默认 280",
      },
    },
    events: {
      "segment-click": {
        description: "点击扇区；Action 参数仅可使用 $event.category（不可用 $event.value）",
        payload: {
          category: "string",
          value: "number",
        },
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
          height: 280,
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
  },
  "line-chart": {
    type: "line-chart",
    name: "折线图",
    description:
      "时间趋势或多系列对比折线图；数据来自 bindings.data（如 satelliteTrend.rows）；series 在 props 中配置字段与名称",
    props: {
      title: {
        type: "string",
        required: true,
        bindable: false,
        description: "图表标题",
      },
      data: {
        type: "array",
        required: true,
        bindable: true,
        description: "折线图数据行",
        items: { type: "object" },
      },
      xField: {
        type: "string",
        required: false,
        bindable: false,
        description: "X 轴字段名，默认 time",
      },
      series: {
        type: "array",
        required: true,
        bindable: false,
        description: "系列配置 { field, name }[]",
        items: {
          type: "object",
          properties: {
            field: { type: "string" },
            name: { type: "string" },
          },
          required: ["field", "name"],
        },
      },
      showLegend: {
        type: "boolean",
        required: false,
        bindable: false,
        description: "显示图例，默认 true",
      },
      showTooltip: {
        type: "boolean",
        required: false,
        bindable: false,
        description: "显示 Tooltip，默认 true",
      },
      smooth: {
        type: "boolean",
        required: false,
        bindable: false,
        description: "平滑曲线，默认 false",
      },
      showSymbol: {
        type: "boolean",
        required: false,
        bindable: false,
        description: "显示拐点，默认 true",
      },
      height: {
        type: "number",
        required: false,
        bindable: false,
        description: "高度像素，默认 280",
      },
      xAxisName: {
        type: "string",
        required: false,
        bindable: false,
        description: "X 轴名称",
      },
      yAxisName: {
        type: "string",
        required: false,
        bindable: false,
        description: "Y 轴名称",
      },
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
          showLegend: true,
          showTooltip: true,
          smooth: true,
          showSymbol: true,
          xAxisName: "时间",
          yAxisName: "数量",
          height: 280,
        },
        bindings: {
          data: { source: "satelliteTrend", path: "rows" },
        },
      },
      {
        props: {
          title: "异常卫星趋势（单系列）",
          xField: "time",
          series: [{ field: "abnormal", name: "异常卫星" }],
          smooth: false,
          showLegend: false,
        },
        bindings: {
          data: { source: "satelliteTrend", path: "rows" },
        },
      },
    ],
  },
  "data-table": {
    type: "data-table",
    name: "数据表格",
    description: "动态列表格，支持行点击与高亮",
    props: {
      title: {
        type: "string",
        required: true,
        bindable: false,
        description: "表格标题",
      },
      data: {
        type: "array",
        required: true,
        bindable: true,
        description: "表格行数据",
      },
      columns: {
        type: "array",
        required: true,
        bindable: false,
        description: "列配置",
        items: {
          type: "object",
          properties: {
            field: { type: "string" },
            label: { type: "string" },
          },
          required: ["field", "label"],
        },
      },
      selectedRowId: {
        type: "string",
        required: false,
        bindable: true,
        description: "当前高亮行的 rowKey 值（注意不是 selectedRow）",
      },
      filterField: {
        type: "string", required: false, bindable: false,
        description: "本地筛选使用的行字段，例如 type",
      },
      filterValue: {
        type: "string", required: false, bindable: true,
        description: "本地筛选值，可绑定 uiState.selectedType，空值显示全部",
      },
      rowKey: {
        type: "string",
        required: false,
        bindable: false,
        description: "行唯一键字段名，默认 id",
      },
    },
    events: {
      "row-click": {
        description: "点击行；载荷为完整行对象，Action 参数可使用 $event.id",
        payload: {
          id: "string",
          name: "string",
          type: "string",
          status: "string",
        },
      },
      "clear-filter": {
        description: "点击清除筛选",
        payload: {},
      },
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
          "row-click": {
            action: "selectSatellite",
            args: { id: "$event.id" },
          },
          "clear-filter": { action: "clearSatelliteFilter" },
        },
      },
    ],
  },
  "map-2d": {
    type: "map-2d",
    name: "二维地图",
    description:
      "离线 JPEG 底图 + 世界 Admin-0 国界（/geo/world.geojson）；世界数据不经 Schema/Props 内联；图层显隐见 showWorld*",
    props: {
      title: {
        type: "string",
        required: false,
        bindable: false,
        description: "区块标题",
      },
      height: {
        type: "number",
        required: false,
        bindable: false,
        description: "地图高度像素，默认 420",
      },
      center: {
        type: "array",
        required: false,
        bindable: false,
        description: "中心点 [lng, lat]，默认北京附近",
      },
      zoom: {
        type: "number",
        required: false,
        bindable: false,
        description: "初始 zoom，默认 5",
      },
      minZoom: {
        type: "number",
        required: false,
        bindable: false,
        description: "minZoom，默认 4",
      },
      maxZoom: {
        type: "number",
        required: false,
        bindable: false,
        description: "maxZoom，默认 8",
      },
      tileScheme: {
        type: "string",
        required: false,
        bindable: false,
        description: "离线瓦片 scheme，默认 xyz",
        enum: ["xyz", "tms"],
      },
      showWorldBoundary: {
        type: "boolean",
        required: false,
        bindable: true,
        description: "国家边界线显隐",
      },
      showWorldFill: {
        type: "boolean",
        required: false,
        bindable: true,
        description: "国家区域填充显隐",
      },
      worldBoundaryColor: {
        type: "string",
        required: false,
        bindable: true,
        description: "边界颜色，默认 #64748b",
      },
      worldBoundaryWidth: {
        type: "number",
        required: false,
        bindable: true,
        description: "边界线宽，默认 0.8",
      },
      worldFillColor: {
        type: "string",
        required: false,
        bindable: true,
        description: "填充颜色，默认 #4F83CC",
      },
      worldFillOpacity: {
        type: "number",
        required: false,
        bindable: true,
        description: "填充透明度，默认 0.08",
      },
      geojson: {
        type: "object",
        required: false,
        bindable: true,
        description: "业务 FeatureCollection（Point），绑定 satelliteMapData.featureCollection",
      },
      tracks: {
        type: "object",
        required: false,
        bindable: true,
        description:
          "卫星轨迹 FeatureCollection（LineString），绑定 satelliteMapData.trackCollection；properties.id 与卫星 Point 一致",
      },
      showSatelliteTracks: {
        type: "boolean",
        required: false,
        bindable: false,
        description:
          "卫星轨迹显隐。普通态势地图（无轨迹需求）必须为 false 且不要 bindings.tracks；静态/动态轨迹场景为 true",
      },
      showBusinessPoints: {
        type: "boolean",
        required: false,
        bindable: false,
        description: "业务点显隐，默认 true",
      },
      showPointLabels: {
        type: "boolean",
        required: false,
        bindable: false,
        description: "点位名称标签，默认 true",
      },
      selectedFeatureId: {
        type: "string|null",
        required: false,
        bindable: true,
        description: "当前选中卫星 id，绑定 uiState.selectedSatelliteId",
      },
      enableBusinessFeatureClick: {
        type: "boolean", required: false, bindable: false,
        description: "允许带有业务 ID 的点和轨迹触发 feature-click",
      },
      regions: {
        type: "object",
        required: false,
        bindable: true,
        description:
          "监视区域 FeatureCollection（Polygon/MultiPolygon），绑定 satelliteMapData.regionCollection",
      },
      showRegions: {
        type: "boolean",
        required: false,
        bindable: false,
        description: "区域显隐；无区域需求时必须 false 且不绑定 regions",
      },
      showRegionLabels: {
        type: "boolean",
        required: false,
        bindable: false,
        description: "区域名称标签，默认 true",
      },
      selectedRegionId: {
        type: "string|null",
        required: false,
        bindable: true,
        description: "选中区域 id，绑定 uiState.selectedRegionId（与卫星选中独立）",
      },
    },
    events: {
      "feature-click": {
        description: "点击卫星点；地面站不触发。参数使用 $event.id",
        payload: {
          id: "string",
          kind: "satellite",
        },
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
          height: 520,
          center: [116.4, 39.9],
          zoom: 5,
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
          height: 520,
          center: [116.4, 39.9],
          zoom: 5,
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
          height: 520,
          center: [116.4, 39.9],
          zoom: 5,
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
          height: 520,
          center: [116.4, 39.9],
          zoom: 5,
          showBusinessPoints: true,
          showPointLabels: true,
          showSatelliteTracks: false,
          showRegions: true,
          showRegionLabels: true,
        },
        bindings: {
          geojson: { source: "satelliteMapData", path: "featureCollection" },
          regions: { source: "satelliteMapData", path: "regionCollection" },
          selectedFeatureId: { source: "uiState", path: "selectedSatelliteId" },
          selectedRegionId: { source: "uiState", path: "selectedRegionId" },
        },
        events: {
          "feature-click": {
            action: "selectSatellite",
            args: { id: "$event.id" },
          },
          "region-click": {
            action: "selectRegion",
            args: { id: "$event.regionId" },
          },
        },
      },
      {
        props: {
          title: "世界地图（底图+边界+填充）",
          height: 420,
          center: [116.4, 39.9],
          zoom: 6,
          tileScheme: "xyz",
          showWorldBoundary: true,
          showWorldFill: true,
        },
      },
      {
        props: {
          title: "仅国界",
          center: [116.4, 39.9],
          zoom: 6,
          showWorldBoundary: true,
          showWorldFill: false,
        },
      },
      {
        props: {
          title: "纯离线底图",
          center: [116.4, 39.9],
          zoom: 5,
          showWorldBoundary: false,
          showWorldFill: false,
        },
      },
    ],
  },
  "time-slider": {
    type: "time-slider",
    name: "时间轴",
    description:
      "与 simulation-timeline 同义；动态轨迹场景专用。min/max/value 等动态字段只能放在 bindings，禁止写入 props",
    props: {
      title: {
        type: "string",
        required: false,
        bindable: false,
        description: "标题",
      },
      min: {
        type: "number",
        required: true,
        bindable: true,
        description: "绑定 simulationState.startTime（毫秒）",
      },
      max: {
        type: "number",
        required: true,
        bindable: true,
        description: "绑定 simulationState.endTime",
      },
      value: {
        type: "number",
        required: true,
        bindable: true,
        description: "绑定 simulationState.currentTime",
      },
      isPlaying: {
        type: "boolean",
        required: true,
        bindable: true,
        description: "绑定 simulationState.isPlaying",
      },
      playbackSpeed: {
        type: "number",
        required: true,
        bindable: true,
        description: "绑定 simulationState.playbackSpeed",
      },
    },
    events: {
      seek: { description: "拖动时间轴", payload: { time: "number" } },
      play: { description: "播放", payload: {} },
      pause: { description: "暂停", payload: {} },
      "speed-change": { description: "修改倍速", payload: { speed: "number" } },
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
  },
  "simulation-timeline": {
    type: "simulation-timeline",
    name: "仿真时间轴",
    description:
      "仅当用户明确要求动态展示卫星轨迹时使用；通过 simulationState 与 Map2D(simulationMapView) 联动",
    props: {
      title: {
        type: "string",
        required: false,
        bindable: false,
        description: "标题，默认「仿真时间轴」",
      },
      startTime: {
        type: "number",
        required: true,
        bindable: true,
        description: "绑定 simulationState.startTime（毫秒）",
      },
      endTime: {
        type: "number",
        required: true,
        bindable: true,
        description: "绑定 simulationState.endTime",
      },
      currentTime: {
        type: "number",
        required: true,
        bindable: true,
        description: "绑定 simulationState.currentTime",
      },
      isPlaying: {
        type: "boolean",
        required: true,
        bindable: true,
        description: "绑定 simulationState.isPlaying",
      },
      playbackSpeed: {
        type: "number",
        required: true,
        bindable: true,
        description: "绑定 simulationState.playbackSpeed",
      },
    },
    events: {
      seek: {
        description: "拖动时间轴",
        payload: { time: "number" },
      },
      play: { description: "播放", payload: {} },
      pause: { description: "暂停", payload: {} },
      "speed-change": {
        description: "修改倍速",
        payload: { speed: "number" },
      },
      reset: { description: "重置到起点", payload: {} },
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
  },
  "graph-view": {
    type: "graph-view",
    name: "关系图谱",
    description:
      "基于 AntV G6 的节点/边关系图；data 必须为 { nodes, edges }；仅开放 Manifest 定义的 Props / Events",
    props: {
      title: {
        type: "string",
        required: false,
        bindable: false,
        description: "标题",
      },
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
        description: "图谱数据 { nodes, edges, combos? }；节点可通过 combo 指定组合 id",
      },
      layout: {
        type: "string",
        required: false,
        bindable: false,
        enum: ["force", "hierarchy", "dagre", "compact-box", "dendrogram", "mindmap", "combo-force", "grid", "circular"],
        description: "布局类型，默认 force",
      },
      fitView: {
        type: "boolean",
        required: false,
        bindable: false,
        description: "渲染后适应画布",
      },
      showNodeLabels: {
        type: "boolean",
        required: false,
        bindable: false,
        description: "显示节点名称",
      },
      showEdgeLabels: {
        type: "boolean",
        required: false,
        bindable: false,
        description: "显示边标签",
      },
      showToolbar: {
        type: "boolean",
        required: false,
        bindable: false,
        description: "显示缩放工具条",
      },
      showLegend: {
        type: "boolean",
        required: false,
        bindable: false,
        description: "显示节点类型图例",
      },
      selectable: {
        type: "boolean",
        required: false,
        bindable: false,
        description: "允许节点选择高亮",
      },
      draggable: {
        type: "boolean",
        required: false,
        bindable: false,
        description: "允许拖拽画布/节点",
      },
      zoomable: {
        type: "boolean",
        required: false,
        bindable: false,
        description: "允许缩放画布",
      },
      selectedNodeId: {
        type: "string|null",
        required: false,
        bindable: true,
        description: "选中节点 id，绑定 uiState.selectedGraphNodeId",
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
  },
};

/** 已注册的组件 type 列表 */
export const registeredComponentTypes = Object.keys(componentCatalog);
