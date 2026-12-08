/**
 * MCP 业务数据 Provider。
 */
import type { ProviderRuntimeConfig } from "../providerConfig.ts";
import type {
  DataProvider,
  MetricsQuery,
  SatelliteDetail,
  SatelliteListResult,
  SatelliteMetrics,
  SatelliteQuery,
  SatelliteRegistrySnapshot,
} from "../../../shared/data/satelliteProviderTypes.ts";
import {
  getDefaultMcpSession,
  withTimeout,
  type McpSession,
} from "./mcpClientSession.ts";
import {
  extractJsonPayloadFromMcpResult,
  normalizeFleetSummaryToMetrics,
  normalizeRegistrySnapshotPayload,
  normalizeSatelliteDetailPayload,
  normalizeSatelliteListPayload,
  normalizeSatelliteMapBundlePayload,
  normalizeSatelliteMetricsPayload,
  normalizeSimulationDefaultsPayload,
  normalizeTopologyGraphPayload,
  buildSatelliteMetricsFromList,
} from "./parseMcpToolResult.ts";

/**
 * MCP 业务数据 Provider。
 */
export class McpDataProvider implements DataProvider {
  /** Provider 标识 */
  readonly kind = "mcp" as const;
  /** 运行时配置 */
  private readonly config: ProviderRuntimeConfig;
  /** MCP 会话 */
  private readonly session: McpSession;
  /** 工具是否已验证 */
  private toolsVerified = false;
  /** 已发现工具名称 */
  private discoveredToolNames: string[] = [];

  /**
   * @param config - 运行时配置
   * @param session - 可选会话（测试注入）
   */
  constructor(config: ProviderRuntimeConfig, session?: McpSession) {
    this.config = config;
    this.session = session ?? getDefaultMcpSession(config);
  }

  /**
   * tools/list；页面刷新至少需要 registry 快照或卫星列表之一（其余 Tool 按发现结果选用）。
   */
  async ensureRequiredTools(): Promise<string[]> {
    // 判断是否已验证工具
    if (this.toolsVerified) {
      // 返回已发现工具名称
      return this.discoveredToolNames;
    }
    // 获取 MCP 工具
    const tools = await withTimeout(
      this.session.listTools(),
      this.config.mcp.timeoutMs,
      "MCP tools/list",
    );
    // 获取 MCP 工具名称
    this.discoveredToolNames = tools.map((t) => t.name);
    // 获取 Registry Snapshot Tool 和 Satellite List Tool
    const registryTool = this.config.mcp.tools.registrySnapshot;
    // 获取 Satellite List Tool
    const listTool = this.config.mcp.tools.satelliteList;
    // 判断是否已发现 Registry Snapshot Tool 和 Satellite List Tool
    const hasRegistry = Boolean(registryTool && this.discoveredToolNames.includes(registryTool));
    // 判断是否已发现 Satellite List Tool
    const hasList = this.discoveredToolNames.includes(listTool);
    // 判断是否已发现 Registry Snapshot Tool 和 Satellite List Tool
    if (!hasRegistry && !hasList) {
      // 抛出错误
      throw new Error(
        `MCP Server 缺少 Registry 刷新所需 Tool: ${registryTool ?? "get_registry_snapshot"} 或 ${listTool}（已发现: ${this.discoveredToolNames.join(", ") || "无"}）`,
      );
    }
    // 设置已验证工具
    this.toolsVerified = true;
    // 返回已发现工具名称
    return this.discoveredToolNames;
  }

  /**
   * @param toolName - MCP 工具名
   */
  private hasDiscoveredTool(toolName: string | undefined): toolName is string {
    return Boolean(toolName && this.discoveredToolNames.includes(toolName));
  }

  /**
   * 调用指定 MCP Tool 并解析 JSON。
   *
   * @param toolName - 工具名
   * @param args - 参数
   */
  private async invokeTool(toolName: string, args: Record<string, unknown>): Promise<unknown> {
    await this.ensureRequiredTools();
    const raw = await withTimeout(
      this.session.callTool(toolName, args),
      this.config.mcp.timeoutMs,
      `MCP tools/call ${toolName}`,
    );
    return extractJsonPayloadFromMcpResult(raw);
  }

  /**
   * 若 Server 暴露该 Tool 则调用，否则返回 undefined。
   *
   * @param toolName - 可选工具名
   * @param args - 参数
   */
  private async tryInvokeTool(
    toolName: string | undefined,
    args: Record<string, unknown>,
  ): Promise<unknown | undefined> {
    await this.ensureRequiredTools();
    if (!this.hasDiscoveredTool(toolName)) {
      return undefined;
    }
    return this.invokeTool(toolName, args);
  }

  /** 获取卫星列表 */
  async getSatelliteList(params?: SatelliteQuery): Promise<SatelliteListResult> {
    // 调用卫星列表工具
    const payload = await this.invokeTool(this.config.mcp.tools.satelliteList, {
      ...(params?.limit !== undefined ? { limit: params.limit } : {}),
      ...(params?.type ? { type: params.type } : {}),
      ...(params?.status ? { status: params.status } : {}),
    });
    return normalizeSatelliteListPayload(payload);
  }

  /** 获取卫星详情 */
  async getSatelliteDetail(id: string): Promise<SatelliteDetail> {
    // 获取卫星 ID
    const satelliteId = id?.trim();
    // 如果卫星 ID 为空，则抛出错误
    if (!satelliteId) {
      throw new Error("get_satellite_detail 需要必填参数 id");
    }
    await this.ensureRequiredTools();
    const detailTool = this.config.mcp.tools.satelliteDetail;
    if (!this.hasDiscoveredTool(detailTool)) {
      throw new Error(`MCP Server 未提供 Tool: ${detailTool}`);
    }
    const payload = await this.invokeTool(detailTool, { id: satelliteId });
    return normalizeSatelliteDetailPayload(payload, satelliteId);
  }

  /**
   * 解析 MCP `get_satellite_metrics` 必填的卫星 id。
   *
   * @param explicitId - 调用方传入的 id
   * @throws 未提供且未配置 MCP_METRICS_SATELLITE_ID 时
   */
  private resolveMetricsSatelliteId(explicitId?: string): string {
    const id = explicitId?.trim() || this.config.mcp.defaultMetricsSatelliteId?.trim();
    if (!id) {
      throw new Error(
        "get_satellite_metrics 需要必填参数 id（请在参数中传入或设置环境变量 MCP_METRICS_SATELLITE_ID）",
      );
    }
    return id;
  }

  /** 获取卫星聚合指标 */
  async getSatelliteMetrics(params?: MetricsQuery): Promise<SatelliteMetrics> {
    // 获取卫星聚合指标工具
    const metricsTool = this.config.mcp.tools.satelliteMetrics;
    // 确保需要工具
    await this.ensureRequiredTools();
    if (!this.hasDiscoveredTool(metricsTool)) {
      const fleetTool = this.config.mcp.tools.fleetSummary;
      const fleetPayload = await this.tryInvokeTool(fleetTool, {});
      if (fleetPayload) {
        return normalizeFleetSummaryToMetrics(fleetPayload);
      }
      const list = await this.getSatelliteList({ limit: 100 });
      return buildSatelliteMetricsFromList(list);
    }
    const id = this.resolveMetricsSatelliteId(params?.id);
    const payload = await this.invokeTool(metricsTool, {
      satelliteId: id,
      id,
      ...(params?.range ? { range: params.range } : {}),
      ...(params?.metricKeys?.length ? { metricKeys: params.metricKeys } : {}),
    });
    return normalizeSatelliteMetricsPayload(payload);
  }

  /** 加载卫星业务快照 */
  async loadRegistrySnapshot(): Promise<SatelliteRegistrySnapshot> {
    // 获取 Registry Snapshot Tool
    const registryTool = this.config.mcp.tools.registrySnapshot;
    // 调用 Registry Snapshot Tool
    const registryPayload = await this.tryInvokeTool(registryTool, {});
    // 如果 Registry Snapshot Tool 返回结果，则返回结果
    if (registryPayload) {
      // 返回 Registry Snapshot Payload
      return normalizeRegistrySnapshotPayload(registryPayload);
    }

    // 获取卫星列表
    const list = await this.getSatelliteList({ limit: 100 });
    let metrics: SatelliteMetrics;
    // 获取 Fleet Summary Tool
    const fleetPayload = await this.tryInvokeTool(this.config.mcp.tools.fleetSummary, {});
    // 如果 Fleet Summary Tool 返回结果，则返回结果
    if (fleetPayload) {
      metrics = normalizeFleetSummaryToMetrics(fleetPayload);
    } else {
      metrics = buildSatelliteMetricsFromList(list);
      const metricsId =
        this.config.mcp.defaultMetricsSatelliteId?.trim() || list.items[0]?.id?.trim();
      if (metricsId && this.hasDiscoveredTool(this.config.mcp.tools.satelliteMetrics)) {
        try {
          const telemetryPayload = await this.invokeTool(this.config.mcp.tools.satelliteMetrics, {
            satelliteId: metricsId,
            id: metricsId,
          });
          const telemetry = normalizeSatelliteMetricsPayload(telemetryPayload);
          if (Number.isFinite(telemetry.overview.coverage)) {
            metrics.overview.coverage = telemetry.overview.coverage;
          }
        } catch {
          // 列表/舰队聚合已可用
        }
      }
    }

    // 组装卫星业务快照
    const snapshot: SatelliteRegistrySnapshot = {
      satelliteOverview: { ...metrics.overview },
      satelliteTypeStats: { rows: [...metrics.typeStats.rows] },// 卫星类型统计
      satelliteTrend: { rows: [...metrics.trend.rows] },// 卫星趋势
      satelliteInventory: { rows: [...list.items] },// 卫星列表
    };

    // 获取 Map Bundle Tool
    const mapPayload = await this.tryInvokeTool(this.config.mcp.tools.mapBundle, {});
    // 如果 Map Bundle Tool 返回结果，则返回结果
    if (mapPayload) {
      // 返回 Map Bundle Payload
      snapshot.satelliteMapData = normalizeSatelliteMapBundlePayload(mapPayload);
    }

    // 获取 Topology Graph Tool
    const graphPayload = await this.tryInvokeTool(this.config.mcp.tools.topologyGraph, {});
    // 如果 Topology Graph Tool 返回结果，则返回结果
    if (graphPayload) {
      snapshot.satelliteTopologyGraph = normalizeTopologyGraphPayload(graphPayload);
    }

    // 获取 Simulation Defaults Tool
    const simPayload = await this.tryInvokeTool(this.config.mcp.tools.simulationDefaults, {});
    // 如果 Simulation Defaults Tool 返回结果，则返回结果
    if (simPayload) {
      snapshot.simulationScenarioDefaults = normalizeSimulationDefaultsPayload(simPayload);
    }

    // 返回卫星业务快照
    return snapshot;
  }

  /**
   * 读取 MCP `get_data_source_catalog`（bindings 权威契约，供 Agent / Dev 核对）。
   */
  async loadDataSourceCatalog(): Promise<unknown> {
    // 获取 Data Source Catalog Tool
    const catalogTool = this.config.mcp.tools.dataSourceCatalog;
    // 调用 Data Source Catalog Tool
    const payload = await this.tryInvokeTool(catalogTool, {});
    // 如果 Data Source Catalog Tool 返回结果，则返回结果
    if (payload === undefined) {
      throw new Error(`MCP Server 未提供 Tool: ${catalogTool}`);
    }
    return payload;
  }

  /** 释放连接 */
  async close(): Promise<void> {
    // 关闭 MCP 会话
    await this.session.close();
  }
}