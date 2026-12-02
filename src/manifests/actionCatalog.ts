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
];

export const registeredActionNames = new Set(actionCatalog.map((a) => a.name));

export function getActionManifest(name: string): ActionManifestEntry | undefined {
  return actionCatalog.find((a) => a.name === name);
}