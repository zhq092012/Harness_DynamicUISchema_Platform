import type {
  SatelliteMapDataSnapshot,
  SatelliteRegistrySnapshot,
  SatelliteTopologyGraphSnapshot,
  SimulationScenarioDefaults,
} from "./satelliteProviderTypes.ts";
import { INITIAL_SATELLITE_REGISTRY_SNAPSHOT } from "./initialSatelliteRegistrySnapshot.ts";

/**
 * 演示用地图 GeoJSON（与 src/data/mockData.ts 结构对齐，供 Mock/MCP 快照无 Vue 依赖）。
 */
export const REGISTRY_MAP_FIXTURE: SatelliteMapDataSnapshot = {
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
        id: "GS-001",
        geometry: { type: "Point", coordinates: [116.7, 39.5] },
        properties: {
          id: "GS-001",
          name: "北京地面站",
          kind: "ground-station",
          status: "normal",
        },
      },
    ],
  },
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
            [116.4, 39.9],
            [117.1, 39.35],
          ],
        },
        properties: { id: "SAT-001", kind: "satellite-track", name: "曙光一号轨迹" },
      },
    ],
  },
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
    ],
  },
};

/**
 * 演示用关系图谱快照。
 */
export const REGISTRY_TOPOLOGY_FIXTURE: SatelliteTopologyGraphSnapshot = {
  nodes: [
    {
      id: "sat-001",
      label: "侦察卫星",
      type: "satellite",
      style: { fill: "#1677ff" },
      data: { status: "active", role: "recon" },
    },
    {
      id: "station-001",
      label: "北京地面站",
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
  ],
  edges: [
    {
      id: "link-001",
      source: "sat-001",
      target: "station-001",
      label: "测控链路",
      type: "telemetry",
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
  ],
};

/**
 * 仿真时间轴默认场景（毫秒）。
 */
export const REGISTRY_SIMULATION_DEFAULTS: SimulationScenarioDefaults = {
  startTime: 0,
  endTime: 60_000,
  defaultPlaybackSpeed: 1,
};

/**
 * 组装完整 Mock Registry（含空间与图谱数据）。
 */
export function buildFullMockRegistrySnapshot(): SatelliteRegistrySnapshot {
  return {
    ...JSON.parse(JSON.stringify(INITIAL_SATELLITE_REGISTRY_SNAPSHOT)) as SatelliteRegistrySnapshot,
    satelliteMapData: JSON.parse(JSON.stringify(REGISTRY_MAP_FIXTURE)),
    satelliteTopologyGraph: JSON.parse(JSON.stringify(REGISTRY_TOPOLOGY_FIXTURE)),
    simulationScenarioDefaults: { ...REGISTRY_SIMULATION_DEFAULTS },
  };
}