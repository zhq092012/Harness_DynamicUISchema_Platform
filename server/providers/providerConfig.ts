import type { DataProviderKind } from "../../shared/data/satelliteProviderTypes.ts";

/**
 * MCP Transport 类型。
 */
export type McpTransportKind = "stdio" | "streamable-http";

/**
 * 可配置的 MCP Tool 名称映射。
 */
export interface McpToolMapping {
  /** Agent 生成 Schema 前读取 bindings 契约（替代 get_ui_data_sources） */
  dataSourceCatalog: string;
  satelliteList: string;
  satelliteDetail: string;
  satelliteMetrics: string;
  /** 可选：一次返回完整 Registry 快照 */
  registrySnapshot?: string;
  /** 可选：舰队 overview + typeStats + trend */
  fleetSummary?: string;
  /** 可选：地图 GeoJSON 三块 */
  mapBundle?: string;
  /** 可选：拓扑 nodes/edges */
  topologyGraph?: string;
  /** 可选：仿真默认时间窗 */
  simulationDefaults?: string;
}

/**
 * 服务端 Data Provider 运行时配置（自环境变量读取，不含密钥明文日志）。
 */
export interface ProviderRuntimeConfig {
  dataProvider: DataProviderKind;
  /** 仅当 MCP 失败且 MCP_FALLBACK_TO_MOCK=1 时允许降级 */
  mcpFallbackToMock: boolean;
  mcp: {
    transport: McpTransportKind;
    timeoutMs: number;
    /** loadRegistrySnapshot / 未传 id 的 metrics 调用时使用的默认卫星 id */
    defaultMetricsSatelliteId?: string;
    tools: McpToolMapping;
    stdio: {
      command: string;
      args: string[];
      cwd?: string;
      env?: Record<string, string>;
    };
    http: {
      url: string;
      headers?: Record<string, string>;
    };
  };
}

/**
 * 解析逗号分隔的 MCP_SERVER_ARGS。
 *
 * @param raw - 环境变量原值
 */
function parseArgs(raw: string | undefined): string[] {
  if (!raw?.trim()) {
    return [];
  }
  return raw
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * 读取 DATA_PROVIDER，默认 mcp。
 */
export function resolveDataProviderKind(): DataProviderKind {
  const raw = process.env.DATA_PROVIDER?.trim().toLowerCase();
  if (raw === "mock") {
    return "mock";
  }
  if (raw === "mcp" || !raw) {
    return "mcp";
  }
  throw new Error(`未知的 DATA_PROVIDER: ${raw}（支持 mock | mcp）`);
}

/** 开发/演示：进程内覆盖环境变量 DATA_PROVIDER，重启后失效 */
let runtimeDataProviderOverride: DataProviderKind | null = null;

/**
 * @returns 当前进程内 Provider 覆盖值；未覆盖时为 null
 */
export function getDataProviderRuntimeOverride(): DataProviderKind | null {
  return runtimeDataProviderOverride;
}

/**
 * 设置或清除运行时 Provider 覆盖。
 *
 * @param kind - mock | mcp；null 表示恢复仅跟随环境变量
 */
export function setDataProviderRuntimeOverride(kind: DataProviderKind | null): void {
  if (kind !== null && kind !== "mock" && kind !== "mcp") {
    throw new Error(`无效的 provider 覆盖: ${String(kind)}`);
  }
  runtimeDataProviderOverride = kind;
}

/**
 * 当前生效的配置 Provider：进程内覆盖优先于 DATA_PROVIDER 环境变量。
 */
export function resolveActiveDataProviderKind(): DataProviderKind {
  return runtimeDataProviderOverride ?? resolveDataProviderKind();
}

/**
 * 加载 Provider 配置；无效组合在启动或首次连接时抛出明确错误。
 */
export function loadProviderRuntimeConfig(): ProviderRuntimeConfig {
  const dataProvider = resolveActiveDataProviderKind();
  const transportRaw = (process.env.MCP_TRANSPORT?.trim() || "stdio").toLowerCase();
  const transport: McpTransportKind =
    transportRaw === "streamable-http" || transportRaw === "http"
      ? "streamable-http"
      : transportRaw === "stdio"
        ? "stdio"
        : (() => {
            throw new Error(`未知的 MCP_TRANSPORT: ${transportRaw}`);
          })();

  const timeoutMs = Number(process.env.MCP_TIMEOUT_MS ?? 15000);
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error("MCP_TIMEOUT_MS 必须为正整数");
  }

  const headersJson = process.env.MCP_HTTP_HEADERS_JSON?.trim();
  let httpHeaders: Record<string, string> | undefined;
  if (headersJson) {
    try {
      const parsed = JSON.parse(headersJson) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        httpHeaders = Object.fromEntries(
          Object.entries(parsed as Record<string, unknown>).map(([k, v]) => [k, String(v)]),
        );
      }
    } catch {
      throw new Error("MCP_HTTP_HEADERS_JSON 不是合法 JSON 对象");
    }
  }

  const extraEnvJson = process.env.MCP_SERVER_ENV_JSON?.trim();
  let stdioEnv: Record<string, string> | undefined;
  if (extraEnvJson) {
    try {
      const parsed = JSON.parse(extraEnvJson) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        stdioEnv = Object.fromEntries(
          Object.entries(parsed as Record<string, unknown>).map(([k, v]) => [k, String(v)]),
        );
      }
    } catch {
      throw new Error("MCP_SERVER_ENV_JSON 不是合法 JSON 对象");
    }
  }

  return {
    dataProvider,
    mcpFallbackToMock: process.env.MCP_FALLBACK_TO_MOCK === "1",
    mcp: {
      transport,
      timeoutMs,
      defaultMetricsSatelliteId: process.env.MCP_METRICS_SATELLITE_ID?.trim() || undefined,
      tools: {
        dataSourceCatalog:
          process.env.MCP_TOOL_DATA_SOURCE_CATALOG?.trim() || "get_data_source_catalog",
        satelliteList: process.env.MCP_TOOL_SATELLITE_LIST?.trim() || "get_satellite_list",
        satelliteDetail: process.env.MCP_TOOL_SATELLITE_DETAIL?.trim() || "get_satellite_detail",
        satelliteMetrics: process.env.MCP_TOOL_SATELLITE_METRICS?.trim() || "get_satellite_metrics",
        registrySnapshot: process.env.MCP_TOOL_REGISTRY_SNAPSHOT?.trim() || "get_registry_snapshot",
        fleetSummary: process.env.MCP_TOOL_FLEET_SUMMARY?.trim() || "get_satellite_fleet_summary",
        mapBundle: process.env.MCP_TOOL_MAP_BUNDLE?.trim() || "get_satellite_map_bundle",
        topologyGraph: process.env.MCP_TOOL_TOPOLOGY_GRAPH?.trim() || "get_satellite_topology_graph",
        simulationDefaults:
          process.env.MCP_TOOL_SIMULATION_DEFAULTS?.trim() || "get_simulation_scenario_defaults",
      },
      stdio: {
        command: process.env.MCP_SERVER_COMMAND?.trim() || "node",
        args: parseArgs(process.env.MCP_SERVER_ARGS),
        cwd: process.env.MCP_SERVER_CWD?.trim() || undefined,
        env: stdioEnv,
      },
      http: {
        url: process.env.MCP_SERVER_URL?.trim() || "",
        headers: httpHeaders,
      },
    },
  };
}