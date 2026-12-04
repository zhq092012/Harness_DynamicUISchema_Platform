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
  readonly kind = "mcp" as const;
  private readonly config: ProviderRuntimeConfig;
  private readonly session: McpSession;
  private toolsVerified = false;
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
    if (this.toolsVerified) {
      return this.discoveredToolNames;
    }

    const tools = await withTimeout(
      this.session.listTools(),
      this.config.mcp.timeoutMs,
      "MCP tools/list",
    );
    this.discoveredToolNames = tools.map((t) => t.name);
    const registryTool = this.config.mcp.tools.registrySnapshot;
    const listTool = this.config.mcp.tools.satelliteList;
    const hasRegistry = Boolean(registryTool && this.discoveredToolNames.includes(registryTool));
    const hasList = this.discoveredToolNames.includes(listTool);
    if (!hasRegistry && !hasList) {
      throw new Error(
        `MCP Server 缺少 Registry 刷新所需 Tool: ${registryTool ?? "get_registry_snapshot"} 或 ${listTool}（已发现: ${this.discoveredToolNames.join(", ") || "无"}）`,
      );
    }
    this.toolsVerified = true;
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

  async getSatelliteList(params?: SatelliteQuery): Promise<SatelliteListResult> {
    const payload = await this.invokeTool(this.config.mcp.tools.satelliteList, {
      ...(params?.limit !== undefined ? { limit: params.limit } : {}),
      ...(params?.type ? { type: params.type } : {}),
      ...(params?.status ? { status: params.status } : {}),
    });
    return normalizeSatelliteListPayload(payload);
  }

  async getSatelliteDetail(id: string): Promise<SatelliteDetail> {
    const satelliteId = id?.trim();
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

  async getSatelliteMetrics(params?: MetricsQuery): Promise<SatelliteMetrics> {
    const metricsTool = this.config.mcp.tools.satelliteMetrics;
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

  async loadRegistrySnapshot(): Promise<SatelliteRegistrySnapshot> {
    const registryTool = this.config.mcp.tools.registrySnapshot;
    const registryPayload = await this.tryInvokeTool(registryTool, {});
    if (registryPayload) {
      return normalizeRegistrySnapshotPayload(registryPayload);
    }

    const list = await this.getSatelliteList({ limit: 100 });
    let metrics: SatelliteMetrics;
    const fleetPayload = await this.tryInvokeTool(this.config.mcp.tools.fleetSummary, {});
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

    const snapshot: SatelliteRegistrySnapshot = {
      satelliteOverview: { ...metrics.overview },
      satelliteTypeStats: { rows: [...metrics.typeStats.rows] },
      satelliteTrend: { rows: [...metrics.trend.rows] },
      satelliteInventory: { rows: [...list.items] },
    };

    const mapPayload = await this.tryInvokeTool(this.config.mcp.tools.mapBundle, {});
    if (mapPayload) {
      snapshot.satelliteMapData = normalizeSatelliteMapBundlePayload(mapPayload);
    }

    const graphPayload = await this.tryInvokeTool(this.config.mcp.tools.topologyGraph, {});
    if (graphPayload) {
      snapshot.satelliteTopologyGraph = normalizeTopologyGraphPayload(graphPayload);
    }

    const simPayload = await this.tryInvokeTool(this.config.mcp.tools.simulationDefaults, {});
    if (simPayload) {
      snapshot.simulationScenarioDefaults = normalizeSimulationDefaultsPayload(simPayload);
    }

    return snapshot;
  }

  /**
   * 读取 MCP `get_data_source_catalog`（bindings 权威契约，供 Agent / Dev 核对）。
   */
  async loadDataSourceCatalog(): Promise<unknown> {
    const catalogTool = this.config.mcp.tools.dataSourceCatalog;
    const payload = await this.tryInvokeTool(catalogTool, {});
    if (payload === undefined) {
      throw new Error(`MCP Server 未提供 Tool: ${catalogTool}`);
    }
    return payload;
  }

  async close(): Promise<void> {
    await this.session.close();
  }
}