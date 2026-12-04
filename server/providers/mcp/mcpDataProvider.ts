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
  normalizeSatelliteDetailPayload,
  normalizeSatelliteListPayload,
  normalizeSatelliteMetricsPayload,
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
   * tools/list 并校验映射的必需工具存在。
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
    const required = Object.values(this.config.mcp.tools);
    const missing = required.filter((name) => !this.discoveredToolNames.includes(name));
    if (missing.length > 0) {
      throw new Error(
        `MCP Server 缺少必需 Tool: ${missing.join(", ")}（已发现: ${this.discoveredToolNames.join(", ") || "无"}）`,
      );
    }
    this.toolsVerified = true;
    return this.discoveredToolNames;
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
    const payload = await this.invokeTool(this.config.mcp.tools.satelliteDetail, {
      id: satelliteId,
    });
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
    const id = this.resolveMetricsSatelliteId(params?.id);
    const payload = await this.invokeTool(this.config.mcp.tools.satelliteMetrics, {
      id,
      ...(params?.range ? { range: params.range } : {}),
      ...(params?.metricKeys?.length ? { metricKeys: params.metricKeys } : {}),
    });
    return normalizeSatelliteMetricsPayload(payload);
  }

  async loadRegistrySnapshot(): Promise<SatelliteRegistrySnapshot> {
    const list = await this.getSatelliteList({ limit: 100 });
    const metrics = buildSatelliteMetricsFromList(list);
    const metricsId =
      this.config.mcp.defaultMetricsSatelliteId?.trim() || list.items[0]?.id?.trim();
    if (metricsId) {
      try {
        const telemetryPayload = await this.invokeTool(this.config.mcp.tools.satelliteMetrics, {
          id: metricsId,
        });
        const telemetry = normalizeSatelliteMetricsPayload(telemetryPayload);
        const batteryCoverage = telemetry.overview.coverage;
        if (Number.isFinite(batteryCoverage)) {
          metrics.overview.coverage = batteryCoverage;
        }
      } catch {
        // 列表聚合已是可用快照；单星遥测失败不阻断 Registry
      }
    }
    return {
      satelliteOverview: { ...metrics.overview },
      satelliteTypeStats: { rows: [...metrics.typeStats.rows] },
      satelliteTrend: { rows: [...metrics.trend.rows] },
      satelliteInventory: { rows: [...list.items] },
    };
  }

  async close(): Promise<void> {
    await this.session.close();
  }
}