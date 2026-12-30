/**
 * 示例 id 与内置 JSON 映射
 */
import { COMMUNICATION_GRAPH_DEMO_SCHEMA } from "@/examples/communicationGraphDemo";
import {
  DEFAULT_UI_SCHEMA_JSON,
  DEFAULT_WITH_PIE_UI_SCHEMA_JSON,
  LINE_CHART_DUAL_UI_SCHEMA_JSON,
  LINE_CHART_SINGLE_UI_SCHEMA_JSON,
  MAP_2D_CHINA_UI_SCHEMA_JSON,
  MAP_2D_DEFAULT_UI_SCHEMA_JSON,
  MAP_2D_DYNAMIC_SIMULATION_UI_SCHEMA_JSON,
  MAP_2D_LINKAGE_UI_SCHEMA_JSON,
  MAP_2D_SATELLITE_UI_SCHEMA_JSON,
  MAP_2D_TMS_UI_SCHEMA_JSON,
  MAP_2D_WORLD_BOUNDARY_UI_SCHEMA_JSON,
  MAP_2D_WORLD_FULL_UI_SCHEMA_JSON,
  MAP_2D_WORLD_RASTER_ONLY_UI_SCHEMA_JSON,
  PIE_CHART_DONUT_UI_SCHEMA_JSON,
  PIE_CHART_TEST_UI_SCHEMA_JSON,
} from "@/schema/uiSchema";
import { SATELLITE_OPERATIONS_REPORT_JSON } from "@/examples/reports/satelliteOperationsReport";

/** 内置本地示例 Schema 的标识，与右侧「示例」面板按钮一一对应 */
export type LocalExamplePresetId =
  /** 本地默认态势页 */
  | "default"
  /** 饼图专项测试 */
  | "pie-test"
  /** 环形图测试 */
  | "pie-donut"
  /** 默认页附加饼图 */
  | "default-with-pie"
  /** 双系列折线图 */
  | "line-dual"
  /** 单系列折线图 */
  | "line-single"
  /** 离线 XYZ 底图 */
  | "map-default"
  /** 中国视角地图 */
  | "map-china"
  /** TMS 底图对比 */
  | "map-tms"
  /** 国界场景 A（全图层） */
  | "map-world-full"
  /** 国界场景 B（仅界线） */
  | "map-world-boundary"
  /** 国界场景 C（纯底图） */
  | "map-world-raster"
  /** 卫星态势地图 */
  | "map-satellite"
  /** 通信关系图谱 */
  | "graph-view"
  /** 地图与表格联动 */
  | "map-linkage"
  /** 动态卫星地图与仿真时间轴 */
  | "map-simulation"
  /** 业务报告 ReportDocument（卫星运行情况） */
  | "report-satellite-ops";

/** 产物为 business-report 的本地示例 id */
export const LOCAL_REPORT_EXAMPLE_PRESET_IDS = ["report-satellite-ops"] as const satisfies readonly LocalExamplePresetId[];

/** 本地示例 id 与内置 JSON 映射（用于示例按钮高亮判定） */
export const LOCAL_EXAMPLE_JSON_BY_ID: Record<LocalExamplePresetId, string> = {
  default: DEFAULT_UI_SCHEMA_JSON,
  "pie-test": PIE_CHART_TEST_UI_SCHEMA_JSON,
  "pie-donut": PIE_CHART_DONUT_UI_SCHEMA_JSON,
  "default-with-pie": DEFAULT_WITH_PIE_UI_SCHEMA_JSON,
  "line-dual": LINE_CHART_DUAL_UI_SCHEMA_JSON,
  "line-single": LINE_CHART_SINGLE_UI_SCHEMA_JSON,
  "map-default": MAP_2D_DEFAULT_UI_SCHEMA_JSON,
  "map-china": MAP_2D_CHINA_UI_SCHEMA_JSON,
  "map-tms": MAP_2D_TMS_UI_SCHEMA_JSON,
  "map-world-full": MAP_2D_WORLD_FULL_UI_SCHEMA_JSON,
  "map-world-boundary": MAP_2D_WORLD_BOUNDARY_UI_SCHEMA_JSON,
  "map-world-raster": MAP_2D_WORLD_RASTER_ONLY_UI_SCHEMA_JSON,
  "map-satellite": MAP_2D_SATELLITE_UI_SCHEMA_JSON,
  "graph-view": JSON.stringify(COMMUNICATION_GRAPH_DEMO_SCHEMA, null, 2),
  "map-linkage": MAP_2D_LINKAGE_UI_SCHEMA_JSON,
  "map-simulation": MAP_2D_DYNAMIC_SIMULATION_UI_SCHEMA_JSON,
  "report-satellite-ops": SATELLITE_OPERATIONS_REPORT_JSON,
};

/**
 * 判断示例 id 是否为 ReportDocument（非 UISchema）。
 *
 * @param id - 本地示例标识
 */
export function isLocalReportExamplePresetId(id: LocalExamplePresetId): boolean {
  return (LOCAL_REPORT_EXAMPLE_PRESET_IDS as readonly string[]).includes(id);
}
