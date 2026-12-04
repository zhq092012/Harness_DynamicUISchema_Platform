import type { SatelliteRegistrySnapshot } from "./satelliteProviderTypes.ts";

/**
 * 与 src/data/mockData.ts 初始值对齐的静态快照（无 Vue 依赖，供 Mock Provider 与测试使用）。
 */
export const INITIAL_SATELLITE_REGISTRY_SNAPSHOT: SatelliteRegistrySnapshot = {
  satelliteOverview: {
    total: 120,
    normal: 108,
    abnormal: 12,
    coverage: 96.5,
  },
  satelliteTypeStats: {
    rows: [
      { category: "通信", count: 42 },
      { category: "侦察", count: 35 },
      { category: "导航", count: 28 },
      { category: "科学", count: 15 },
    ],
  },
  satelliteTrend: {
    rows: [
      { time: "08:00", normal: 120, abnormal: 8 },
      { time: "09:00", normal: 125, abnormal: 10 },
      { time: "10:00", normal: 128, abnormal: 9 },
      { time: "11:00", normal: 132, abnormal: 12 },
    ],
  },
  satelliteInventory: {
    rows: [
      { id: "SAT-001", name: "曙光一号", type: "通信", status: "正常" },
      { id: "SAT-002", name: "慧眼二号", type: "侦察", status: "正常" },
      { id: "SAT-003", name: "北斗替补", type: "导航", status: "异常" },
      { id: "SAT-004", name: "探索者", type: "科学", status: "正常" },
    ],
  },
};