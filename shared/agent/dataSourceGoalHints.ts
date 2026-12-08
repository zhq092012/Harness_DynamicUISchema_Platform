/**
 * 编入 Harness goal 的 DataSource 契约摘要（替代 Agent 调用 get_ui_data_sources）。
 * 业务数值由运行时 /api/data/registry + MCP 注入，Agent 只输出 bindings。
 */

/** 禁止作为 bindings.source 的别名 */
export const FORBIDDEN_DATA_SOURCE_ALIASES = [
  "satelliteList",
  "satelliteTypeDistribution",
  "satelliteFuelData",
  "satelliteAlarmData",
] as const;

/** 由前端派生、勿让 Agent 当作 MCP 拉取源 */
export const CLIENT_DERIVED_DATA_SOURCES = [
  "satelliteView.filteredSatellites（依赖 uiState.selectedType）",
  "simulationMapView（依赖 simulationState + 轨迹插值）",
  "uiState / mapLayerState（交互与图层 UI）",
] as const;

/** 与服务端 AGENT_MCP_MODE 语义一致，供 goal 文案区分（不含凭据） */
export type DataSourceGoalAgentMcpMode = "code" | "harness";

/**
 * 生成 goal 追加段落：已注册 DataSource 与绑定约束。
 *
 * @param registeredIds - 来自 dataSourceManifest 的 id 列表
 * @param agentMcpMode - Agent MCP 执行模式，影响 catalog 获取方式说明
 */
export function formatDataSourceGoalSection(
  registeredIds: string[],
  agentMcpMode: DataSourceGoalAgentMcpMode = "code",
): string {
  const catalogHint =
    agentMcpMode === "harness"
      ? "DataSource catalog 与 MCP 业务工具由 Harness 平台已授权的 MCP Connector 提供；生成 Schema 时勿调用 get_ui_data_sources。"
      : "生成 Schema 时勿调用 get_ui_data_sources；code 模式下服务端可能在 goal 末尾预置 get_data_source_catalog 结果；否则须自行调用 MCP get_data_source_catalog 核对 bindings（以 forbiddenSourceAliases / recommendedBindings 为准）。";

  return [
    "DataSource 契约（业务数据由页面 /api/data/registry 经 Runtime Provider 加载，不要在 Schema 内联大段 JSON）：",
    `已注册 bindings.source：${registeredIds.join(", ")}。`,
    `禁止别名：${FORBIDDEN_DATA_SOURCE_ALIASES.join(", ")}。`,
    `客户端派生（勿自造 source 替代）：${CLIENT_DERIVED_DATA_SOURCES.join("；")}。`,
    "地图用 satelliteMapData.featureCollection / trackCollection / regionCollection；图谱用 satelliteTopologyGraph.graph；动态地图用 simulationMapView + simulationState。",
    catalogHint,
    "组件/报告定义可调用 get_*_definition 与 business-report Skill。",
  ].join("\n");
}