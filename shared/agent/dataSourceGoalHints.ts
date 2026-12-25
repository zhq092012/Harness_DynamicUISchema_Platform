/**
 * 编入 Harness goal 的 DataSource 契约摘要（替代 Agent 调用 get_ui_data_sources）。
 * 已注册的数据源由本地 Mock Registry 提供。
 */

/** 禁止作为 bindings.source 的别名 */
export const FORBIDDEN_DATA_SOURCE_ALIASES = [
  "satelliteList",
  "satelliteTypeDistribution",
  "satelliteFuelData",
  "satelliteAlarmData",
] as const;

/** 由前端派生的本地状态与视图 */
export const CLIENT_DERIVED_DATA_SOURCES = [
  "satelliteView.filteredSatellites（依赖 uiState.selectedType）",
  "simulationMapView（依赖 simulationState + 轨迹插值）",
  "uiState / mapLayerState（交互与图层 UI）",
] as const;

/**
 * 生成 goal 追加段落：已注册 DataSource 与绑定约束。
 *
 * @param registeredIds - 来自 dataSourceManifest 的 id 列表
 */
export function formatDataSourceGoalSection(
  registeredIds: string[],
): string {
  return [
    "DataSource 契约（页面可使用 /api/data/registry 提供的本地 Mock 数据，也可把本轮已有数据写在组件 props）：",
    `已注册 bindings.source：${registeredIds.join(", ")}。`,
    `禁止别名：${FORBIDDEN_DATA_SOURCE_ALIASES.join(", ")}。`,
    `客户端派生（勿自造 source 替代）：${CLIENT_DERIVED_DATA_SOURCES.join("；")}。`,
    "地图用 satelliteMapData.featureCollection / trackCollection / regionCollection；图谱用 satelliteTopologyGraph.graph；动态地图用 simulationMapView + simulationState。",
    "需要核对字段时使用平台静态目录 GET /api/data/catalog。业务数据使用用户已提供的值或注明为本地 Mock。",
    "组件/报告定义可调用 get_*_definition 与 business-report Skill。",
  ].join("\n");
}
