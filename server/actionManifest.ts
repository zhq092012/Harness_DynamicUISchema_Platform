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
  ],
};