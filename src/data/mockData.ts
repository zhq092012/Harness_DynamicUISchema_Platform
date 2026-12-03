import { computed, reactive } from "vue";

/**
 * 卫星态势 Mock 业务数据结构。
 */
export interface SatelliteOverview {
  /** 卫星总数 */
  total: number;
  /** 正常卫星数量 */
  normal: number;
  /** 异常卫星数量 */
  abnormal: number;
  /** 覆盖率（百分比数值，如 96.5 表示 96.5%） */
  coverage: number;
}

/**
 * Mock 业务数据源：与 UI Schema 分离，供 BindingEngine 按 path 读取。
 */
export const satelliteOverview = reactive<SatelliteOverview>({
  total: 120,
  normal: 108,
  abnormal: 12,
  coverage: 96.5,
});

/**
 * 柱状图 Mock：各类型卫星数量（与 UI Schema bindings 分离）。
 */
export const satelliteTypeStats = reactive({
  rows: [
    { category: "通信", count: 42 },
    { category: "侦察", count: 35 },
    { category: "导航", count: 28 },
    { category: "科学", count: 15 },
  ] as Array<Record<string, unknown>>,
});

/**
 * 折线图 Mock：卫星数量随时间变化（多系列 normal / abnormal）。
 */
export const satelliteTrend = reactive({
  rows: [
    { time: "08:00", normal: 120, abnormal: 8 },
    { time: "09:00", normal: 125, abnormal: 10 },
    { time: "10:00", normal: 128, abnormal: 9 },
    { time: "11:00", normal: 132, abnormal: 12 },
  ] as Array<Record<string, unknown>>,
});

/**
 * 卫星列表 Mock：供 DataTable 绑定。
 */
export const satelliteInventory = reactive({
  rows: [
    { id: "SAT-001", name: "曙光一号", type: "通信", status: "正常" },
    { id: "SAT-002", name: "慧眼二号", type: "侦察", status: "正常" },
    { id: "SAT-003", name: "北斗替补", type: "导航", status: "异常" },
    { id: "SAT-004", name: "探索者", type: "科学", status: "正常" },
  ] as Array<Record<string, unknown>>,
});

/**
 * UI 交互状态：由 ActionRegistry 修改，供 BindingEngine 绑定到组件 Props。
 */
export const uiState = reactive({
  selectedType: null as string | null,
  selectedSatelliteId: null as string | null,
  /** 当前选中监视区域 id（与卫星选中独立） */
  selectedRegionId: null as string | null,
  /** 当前选中图谱节点 id */
  selectedGraphNodeId: null as string | null,
});

/**
 * Map2D 世界国界图层 UI 状态（供 BindingEngine 绑定 map-2d 图层 Props）。
 */
export const mapLayerState = reactive({
  showWorldBoundary: true,
  showWorldFill: true,
  worldBoundaryColor: "#64748b",
  worldBoundaryWidth: 0.8,
  worldFillColor: "#4F83CC",
  worldFillOpacity: 0.08,
});

/**
 * Map2D 业务空间点 Mock（演示用坐标，非真实轨道/实时位置）。
 * 卫星与地面站共用一个 FeatureCollection。
 */
export const satelliteMapData = reactive({
  featureCollection: {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        id: "SAT-001",
        geometry: { type: "Point", coordinates: [116.4, 39.9] },
        properties: {
          id: "SAT-001",
          name: "曙光一号",
          kind: "satellite",
          satelliteType: "通信卫星",
          status: "normal",
        },
      },
      {
        type: "Feature",
        id: "SAT-002",
        geometry: { type: "Point", coordinates: [117.2, 39.1] },
        properties: {
          id: "SAT-002",
          name: "慧眼二号",
          kind: "satellite",
          satelliteType: "侦察卫星",
          status: "abnormal",
        },
      },
      {
        type: "Feature",
        id: "SAT-003",
        geometry: { type: "Point", coordinates: [115.9, 40.2] },
        properties: {
          id: "SAT-003",
          name: "北斗替补",
          kind: "satellite",
          satelliteType: "导航卫星",
          status: "normal",
        },
      },
      {
        type: "Feature",
        id: "SAT-004",
        geometry: { type: "Point", coordinates: [116.8, 38.6] },
        properties: {
          id: "SAT-004",
          name: "探索者",
          kind: "satellite",
          satelliteType: "科学卫星",
          status: "normal",
        },
      },
      {
        type: "Feature",
        id: "SAT-005",
        geometry: { type: "Point", coordinates: [117.5, 40.0] },
        properties: {
          id: "SAT-005",
          name: "通信备份",
          kind: "satellite",
          satelliteType: "通信卫星",
          status: "normal",
        },
      },
      {
        type: "Feature",
        id: "SAT-006",
        geometry: { type: "Point", coordinates: [115.5, 39.2] },
        properties: {
          id: "SAT-006",
          name: "遥感先锋",
          kind: "satellite",
          satelliteType: "侦察卫星",
          status: "normal",
        },
      },
      {
        type: "Feature",
        id: "SAT-007",
        geometry: { type: "Point", coordinates: [116.1, 38.2] },
        properties: {
          id: "SAT-007",
          name: "导航试验",
          kind: "satellite",
          satelliteType: "导航卫星",
          status: "abnormal",
        },
      },
      {
        type: "Feature",
        id: "SAT-008",
        geometry: { type: "Point", coordinates: [118.0, 39.6] },
        properties: {
          id: "SAT-008",
          name: "科学探路",
          kind: "satellite",
          satelliteType: "科学卫星",
          status: "normal",
        },
      },
      {
        type: "Feature",
        id: "GS-001",
        geometry: { type: "Point", coordinates: [116.7, 39.5] },
        properties: {
          id: "GS-001",
          name: "北京地面站",
          kind: "ground-station",
          status: "normal",
        },
      },
      {
        type: "Feature",
        id: "GS-002",
        geometry: { type: "Point", coordinates: [117.0, 39.0] },
        properties: {
          id: "GS-002",
          name: "天津测控站",
          kind: "ground-station",
          status: "normal",
        },
      },
      {
        type: "Feature",
        id: "GS-003",
        geometry: { type: "Point", coordinates: [115.8, 39.6] },
        properties: {
          id: "GS-003",
          name: "张家口中继站",
          kind: "ground-station",
          status: "abnormal",
        },
      },
      {
        type: "Feature",
        id: "GS-004",
        geometry: { type: "Point", coordinates: [116.3, 38.8] },
        properties: {
          id: "GS-004",
          name: "雄安地面站",
          kind: "ground-station",
          status: "normal",
        },
      },
    ],
  },
  /**
   * 卫星轨迹 LineString（演示用折线，非真实轨道）。
   * properties.id 与卫星 Point 的 properties.id 一致。
   */
  trackCollection: {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        id: "TRACK-SAT-001",
        geometry: {
          type: "LineString",
          coordinates: [
            [115.6, 39.5],
            [115.85, 39.65],
            [116.1, 39.82],
            [116.4, 39.9],
            [116.65, 39.78],
            [116.9, 39.55],
            [117.1, 39.35],
          ],
        },
        properties: {
          id: "SAT-001",
          kind: "satellite-track",
          name: "曙光一号轨迹",
        },
      },
      {
        type: "Feature",
        id: "TRACK-SAT-002",
        geometry: {
          type: "LineString",
          coordinates: [
            [116.8, 38.9],
            [117.0, 39.05],
            [117.15, 39.18],
            [117.2, 39.1],
            [117.35, 39.0],
            [117.5, 38.85],
            [117.65, 38.7],
          ],
        },
        properties: {
          id: "SAT-002",
          kind: "satellite-track",
          name: "慧眼二号轨迹",
        },
      },
      {
        type: "Feature",
        id: "TRACK-SAT-003",
        geometry: {
          type: "LineString",
          coordinates: [
            [115.2, 40.5],
            [115.45, 40.38],
            [115.7, 40.22],
            [115.9, 40.2],
            [116.05, 40.05],
            [116.2, 39.88],
            [116.35, 39.7],
          ],
        },
        properties: {
          id: "SAT-003",
          kind: "satellite-track",
          name: "北斗替补轨迹",
        },
      },
    ],
  },
  /**
   * 监视/管控区域（Polygon / MultiPolygon），与卫星点位分集合存储。
   */
  regionCollection: {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        id: "AREA-001",
        properties: {
          id: "AREA-001",
          name: "重点监视区域",
          areaType: "monitoring",
          color: "#3388ff",
          fillOpacity: 0.25,
          lineColor: "#2563eb",
          lineWidth: 2,
          showLabel: true,
        },
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [114.8, 39.2],
              [116.2, 39.2],
              [116.2, 40.2],
              [114.8, 40.2],
              [114.8, 39.2],
            ],
          ],
        },
      },
      {
        type: "Feature",
        id: "AREA-002",
        properties: {
          id: "AREA-002",
          name: "禁飞警戒区",
          areaType: "restricted",
          color: "#ef4444",
          fillOpacity: 0.2,
          lineColor: "#dc2626",
          lineWidth: 2,
          showLabel: true,
        },
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [116.5, 38.6],
              [117.4, 38.6],
              [117.4, 39.35],
              [116.5, 39.35],
              [116.5, 38.6],
            ],
          ],
        },
      },
      {
        type: "Feature",
        id: "AREA-003",
        properties: {
          id: "AREA-003",
          name: "联合监视扇区",
          areaType: "monitoring",
          color: "#22c55e",
          fillOpacity: 0.22,
          lineColor: "#16a34a",
          lineWidth: 2,
          showLabel: true,
        },
        geometry: {
          type: "MultiPolygon",
          coordinates: [
            [
              [
                [115.0, 40.0],
                [115.55, 40.0],
                [115.55, 40.45],
                [115.0, 40.45],
                [115.0, 40.0],
              ],
            ],
            [
              [
                [116.8, 40.1],
                [117.2, 40.1],
                [117.2, 40.4],
                [116.8, 40.4],
                [116.8, 40.1],
              ],
            ],
          ],
        },
      },
    ],
  },
});

/** 图谱节点 Mock（satelliteTopologyGraph.nodes） */
const SATELLITE_TOPOLOGY_GRAPH_NODES = [
  {
    id: "sat-001",
    label: "侦察卫星",
    type: "satellite",
    style: { fill: "#1677ff" },
    data: { status: "active", role: "recon" },
  },
  {
    id: "sat-002",
    label: "通信卫星",
    type: "satellite",
    style: { fill: "#1677ff" },
    data: { status: "active", role: "relay" },
  },
  {
    id: "station-001",
    label: "北京地面站",
    type: "ground-station",
    style: { fill: "#52c41a" },
    data: { status: "online" },
  },
  {
    id: "station-002",
    label: "天津测控站",
    type: "ground-station",
    style: { fill: "#52c41a" },
    data: { status: "online" },
  },
  {
    id: "dc-001",
    label: "态势数据中心",
    type: "data-center",
    style: { fill: "#722ed1" },
    data: { status: "healthy", tier: "primary" },
  },
];

/** 图谱边 Mock（satelliteTopologyGraph.edges） */
const SATELLITE_TOPOLOGY_GRAPH_EDGES = [
  {
    id: "link-001",
    source: "sat-001",
    target: "station-001",
    label: "测控链路",
    type: "telemetry",
    directed: true,
  },
  {
    id: "link-002",
    source: "sat-002",
    target: "station-002",
    label: "通信链路",
    type: "communication",
    directed: true,
  },
  {
    id: "link-003",
    source: "station-001",
    target: "dc-001",
    label: "数据回传",
    type: "data-pipe",
    directed: true,
  },
  {
    id: "link-004",
    source: "station-002",
    target: "dc-001",
    label: "数据回传",
    type: "data-pipe",
    directed: true,
  },
  {
    id: "link-005",
    source: "sat-001",
    target: "sat-002",
    label: "星间链路",
    type: "inter-satellite",
    directed: false,
  },
];

/**
 * 卫星—地面站—数据中心关系图谱 Mock（graph-view 默认数据源）。
 */
export const satelliteTopologyGraph = reactive({
  nodes: [...SATELLITE_TOPOLOGY_GRAPH_NODES],
  edges: [...SATELLITE_TOPOLOGY_GRAPH_EDGES],
  get graph(): { nodes: typeof SATELLITE_TOPOLOGY_GRAPH_NODES; edges: typeof SATELLITE_TOPOLOGY_GRAPH_EDGES } {
    return { nodes: satelliteTopologyGraph.nodes, edges: satelliteTopologyGraph.edges };
  },
});

/**
 * 派生视图数据：按 selectedType 筛选卫星列表；无筛选时返回全部。
 */
export const satelliteView = reactive({
  filteredSatellites: computed(() => {
    const filterType = uiState.selectedType;
    const rows = satelliteInventory.rows;
    if (filterType === null || filterType === "") {
      return rows;
    }
    return rows.filter((row) => row.type === filterType);
  }),
});