import type { ActionManifestEntry } from "@/manifests/types";

/**
 * 与 ActionRegistry 一致的 Action Manifest。
 */
export const actionCatalog: ActionManifestEntry[] = [
  {
    name: "setSatelliteTypeFilter",
    description: "按卫星类型筛选表格",
    params: {
      type: { type: "string", required: true, description: "卫星类型，与行 type 字段一致" },
    },
  },
  {
    name: "selectSatellite",
    description: "选中卫星并高亮表格行",
    params: {
      id: { type: "string", required: true, description: "卫星 id" },
    },
  },
  {
    name: "clearSatelliteFilter",
    description: "清除类型筛选，并同时清空行选中",
    params: {},
  },
  {
    name: "clearSatelliteSelection",
    description: "仅清除 uiState.selectedSatelliteId，不影响类型筛选",
    params: {},
  },
  {
    name: "selectRegion",
    description: "选中监视区域并高亮边界（uiState.selectedRegionId）",
    params: {
      id: { type: "string", required: true, description: "区域 properties.id" },
    },
  },
  {
    name: "clearRegionSelection",
    description: "清除 uiState.selectedRegionId",
    params: {},
  },
  {
    name: "selectGraphNode",
    description: "选中 graph-view 节点（uiState.selectedGraphNodeId）",
    params: {
      id: { type: "string", required: true, description: "node-click 载荷 nodeId" },
    },
  },
  {
    name: "clearGraphNodeSelection",
    description: "清除 uiState.selectedGraphNodeId",
    params: {},
  },
  {
    name: "playSimulation",
    description: "开始仿真时间自动推进（simulationState.isPlaying=true）",
    params: {},
  },
  {
    name: "pauseSimulation",
    description: "暂停仿真时间推进",
    params: {},
  },
  {
    name: "setSimulationTime",
    description: "设置 simulationState.currentTime 并刷新 simulationMapView",
    params: {
      time: { type: "number", required: true, description: "目标时刻（毫秒）" },
    },
  },
  {
    name: "setPlaybackSpeed",
    description: "设置 simulationState.playbackSpeed",
    params: {
      speed: { type: "number", required: true, description: "倍速，建议 0.5~4" },
    },
  },
  {
    name: "resetSimulation",
    description: "暂停并将 currentTime 重置为 startTime",
    params: {},
  },
];

export const registeredActionNames = new Set(actionCatalog.map((a) => a.name));

export function getActionManifest(name: string): ActionManifestEntry | undefined {
  return actionCatalog.find((a) => a.name === name);
}