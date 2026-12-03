/**
 * Action Manifest：与 src/runtime/ActionRegistry.ts 一致。
 */
export const actionManifest = {
  version: "1.0",
  actions: [
    {
      name: "setSatelliteTypeFilter",
      description: "设置 uiState.selectedType 筛选表格",
      params: { type: { type: "string", required: true } },
    },
    {
      name: "selectSatellite",
      description: "设置 uiState.selectedSatelliteId",
      params: { id: { type: "string", required: true } },
    },
    {
      name: "clearSatelliteFilter",
      description: "清除 selectedType 与 selectedSatelliteId",
      params: {},
    },
    {
      name: "clearSatelliteSelection",
      description: "仅清除 selectedSatelliteId，不影响 selectedType",
      params: {},
    },
    {
      name: "selectRegion",
      description: "设置 uiState.selectedRegionId",
      params: { id: { type: "string", required: true } },
    },
    {
      name: "clearRegionSelection",
      description: "清除 selectedRegionId",
      params: {},
    },
    {
      name: "selectGraphNode",
      description: "设置 uiState.selectedGraphNodeId",
      params: { id: { type: "string", required: true } },
    },
    {
      name: "clearGraphNodeSelection",
      description: "清除 selectedGraphNodeId",
      params: {},
    },
    {
      name: "playSimulation",
      description: "开始仿真播放",
      params: {},
    },
    {
      name: "pauseSimulation",
      description: "暂停仿真播放",
      params: {},
    },
    {
      name: "setSimulationTime",
      description: "跳转仿真时刻",
      params: { time: { type: "number", required: true } },
    },
    {
      name: "setPlaybackSpeed",
      description: "设置播放倍速",
      params: { speed: { type: "number", required: true } },
    },
    {
      name: "resetSimulation",
      description: "重置仿真到起点",
      params: {},
    },
  ],
};