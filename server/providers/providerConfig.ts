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
 * 解析 MCP_TRANSPORT 环境变量。
 *
 * @param raw - process.env.MCP_TRANSPORT；空白时默认 stdio
 */
export function parseMcpTransportKind(raw: string | undefined): McpTransportKind {
  const transportRaw = (raw?.trim() || "stdio").toLowerCase();
  if (transportRaw === "streamable-http" || transportRaw === "http") {
    return "streamable-http";
  }
  if (transportRaw === "stdio") {
    return "stdio";
  }
  throw new Error(`未知的 MCP_TRANSPORT: ${raw}（支持 stdio | streamable-http | http）`);
}

/**
 * 合并 HTTP Bearer：优先 MCP_HTTP_HEADERS_JSON，其次 MCP_HTTP_BEARER_TOKEN。
 *
 * @param headersJson - MCP_HTTP_HEADERS_JSON 原值
 * @param bearerToken - MCP_HTTP_BEARER_TOKEN 原值
 */
function resolveMcpHttpHeaders(
  headersJson: string | undefined,
  bearerToken: string | undefined,
): Record<string, string> | undefined {
  const token = bearerToken?.trim();
  if (headersJson?.trim()) {
    try {
      const parsed = JSON.parse(headersJson) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const headers = Object.fromEntries(
          Object.entries(parsed as Record<string, unknown>).map(([k, v]) => [k, String(v)]),
        );
        if (token && !headers.Authorization?.trim()) {
          headers.Authorization = `Bearer ${token}`;
        }
        return headers;
      }
    } catch {
      throw new Error("MCP_HTTP_HEADERS_JSON 不是合法 JSON 对象");
    }
  }
  if (token) {
    return { Authorization: `Bearer ${token}` };
  }
  return undefined;
}

/**
 * 由 MCP_SERVER_URL 或 MCP_HTTP_* 片段拼出 Streamable HTTP 端点。
 * 与服务端 harness-mcp-server 的 MCP_HTTP_HOST/PORT/PATH 命名对齐。
 * 注意：服务端监听 0.0.0.0 时，客户端应连 127.0.0.1 或局域网 IP（可用 MCP_HTTP_CONNECT_HOST 覆盖）。
 *
 * @param options.serverUrl - 完整 URL，优先
 * @param options.connectHost - MCP_HTTP_CONNECT_HOST，覆盖 host
 * @param options.host - MCP_HTTP_HOST
 * @param options.port - MCP_HTTP_PORT
 * @param options.path - MCP_HTTP_PATH
 */
export function resolveMcpHttpServerUrl(options: {
  serverUrl?: string;
  connectHost?: string;
  host?: string;
  port?: string;
  path?: string;
}): string {
  const explicit = options.serverUrl?.trim();
  if (explicit) {
    return explicit;
  }

  const connectHost = options.connectHost?.trim();
  let host = (connectHost || options.host?.trim() || "127.0.0.1").trim();
  if (host === "0.0.0.0") {
    host = "127.0.0.1";
  }

  const portRaw = options.port?.trim() || "5182";
  const port = Number(portRaw);
  if (!Number.isFinite(port) || port <= 0 || port > 65535) {
    throw new Error(`MCP_HTTP_PORT 无效: ${portRaw}`);
  }

  let path = options.path?.trim() || "/mcp";
  if (!path.startsWith("/")) {
    path = `/${path}`;
  }

  return `http://${host}:${port}${path}`;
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
  // 获取当前生效的 Provider
  const dataProvider = resolveActiveDataProviderKind();
  const transport = parseMcpTransportKind(process.env.MCP_TRANSPORT);

  // 获取 MCP 超时时间 （默认 15 秒）
  const timeoutMs = Number(process.env.MCP_TIMEOUT_MS ?? 15000);
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error("MCP_TIMEOUT_MS 必须为正整数");
  }

  const httpHeaders = resolveMcpHttpHeaders(
    process.env.MCP_HTTP_HEADERS_JSON,
    process.env.MCP_HTTP_BEARER_TOKEN,
  );
  const httpUrl =
    transport === "streamable-http"
      ? resolveMcpHttpServerUrl({
          serverUrl: process.env.MCP_SERVER_URL,
          connectHost: process.env.MCP_HTTP_CONNECT_HOST,
          host: process.env.MCP_HTTP_HOST,
          port: process.env.MCP_HTTP_PORT,
          path: process.env.MCP_HTTP_PATH,
        })
      : "";
  if (transport === "streamable-http" && !httpUrl) {
    throw new Error(
      "MCP_TRANSPORT=streamable-http 时需要 MCP_SERVER_URL 或 MCP_HTTP_HOST/PORT/PATH",
    );
  }

  // 获取 MCP Server 环境变量 JSON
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
    dataProvider,// 当前生效的 Provider
    mcpFallbackToMock: process.env.MCP_FALLBACK_TO_MOCK === "1",// 是否允许 MCP 降级到 Mock
    mcp: {
      transport,// MCP Transport 类型
      timeoutMs,// MCP 超时时间
      defaultMetricsSatelliteId: process.env.MCP_METRICS_SATELLITE_ID?.trim() || undefined,// 默认 Metrics Satellite ID
      tools: {// MCP 工具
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
      stdio: {// MCP StdIO 配置
        command: process.env.MCP_SERVER_COMMAND?.trim() || "node",// MCP Server 命令
        args: parseArgs(process.env.MCP_SERVER_ARGS),// MCP Server 参数
        cwd: process.env.MCP_SERVER_CWD?.trim() || undefined,// MCP Server 工作目录
        env: stdioEnv,// MCP Server 环境变量
      },
      http: {
        url: httpUrl,
        headers: httpHeaders,
      },
    },
  };
}