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