import type {
  DataProviderKind,
  DataRefreshMeta,
  SatelliteRegistrySnapshot,
} from "../../shared/data/satelliteProviderTypes.ts";
import { hydrateRegistryFromSnapshot } from "@/data/hydrateRegistry";
import { notifyDataSourcesChanged } from "@/data/dataSources";

/**
 * GET /api/data/status 响应形状。
 */
export interface DataServiceStatus {
  /** 当前服务端配置的 Provider（含进程内覆盖） */
  provider: string;
  /** 环境变量 DATA_PROVIDER（未覆盖时的默认值） */
  envProvider?: string;
  /** 进程内覆盖 mock | mcp；null 表示跟随环境变量 */
  providerOverride?: DataProviderKind | null;
  /** 服务端能力（旧进程可能缺失） */
  capabilities?: {
    /** 是否支持 POST /api/data/provider */
    runtimeProviderSwitch?: boolean;
  };
  mcpTransport?: string;
  mcpFallbackToMock?: boolean;
  toolMapping?: Record<string, string>;
  lastRefreshAt?: string | null;
  lastEffectiveProvider?: string | null;
  lastError?: string | null;
}

/**
 * 刷新 API 成功响应。
 */
export interface DataRegistryResponse {
  snapshot: SatelliteRegistrySnapshot;
  meta: DataRefreshMeta;
}

/**
 * 拉取 Provider 状态（不触发 MCP）。
 */
export async function fetchDataServiceStatus(): Promise<DataServiceStatus> {
  const response = await fetch("/api/data/status");
  const body = (await response.json()) as DataServiceStatus & { error?: string };
  if (!response.ok) {
    throw new Error(body.error ?? `数据服务状态失败: HTTP ${response.status}`);
  }
  return body;
}

/** POST /api/data/provider 成功响应 */
export interface DataProviderSelectionResponse {
  provider: DataProviderKind;
  envProvider: DataProviderKind;
  providerOverride: DataProviderKind | null;
  error?: string;
}

/**
 * 切换或恢复服务端业务 Provider（mock / mcp）。
 * 仅影响当前 Node 进程；重启后覆盖失效。
 *
 * @param provider - mock | mcp；null 恢复环境变量默认
 */
export async function setDataProviderSelection(
  provider: DataProviderKind | null,
): Promise<DataProviderSelectionResponse> {
  const response = await fetch("/api/data/provider", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ provider }),
  });
  const body = (await response.json()) as DataProviderSelectionResponse & {
    hint?: string;
  };
  if (!response.ok) {
    const hint = body.hint ? ` ${body.hint}` : "";
    throw new Error(
      body.error ? `${body.error}${hint}` : `切换数据源失败: HTTP ${response.status}${hint}`,
    );
  }
  return body;
}

/**
 * 将 GET /api/data/status 与 POST /api/data/provider 的字段合并进已有状态。
 *
 * @param previous - 当前缓存的状态
 * @param patch - 服务端返回的增量字段
 */
export function mergeDataServiceStatus(
  previous: DataServiceStatus | null,
  patch: Partial<DataServiceStatus> & DataProviderSelectionResponse,
): DataServiceStatus {
  return {
    provider: patch.provider,
    envProvider: patch.envProvider,
    providerOverride: patch.providerOverride,
    mcpTransport: previous?.mcpTransport,
    mcpFallbackToMock: previous?.mcpFallbackToMock,
    toolMapping: previous?.toolMapping,
    lastRefreshAt: previous?.lastRefreshAt,
    lastEffectiveProvider: previous?.lastEffectiveProvider,
    lastError: previous?.lastError,
    capabilities: previous?.capabilities,
  };
}

/**
 * 从服务端 Provider 刷新 Registry 快照。
 */
export async function fetchRegistrySnapshot(): Promise<DataRegistryResponse> {
  const response = await fetch("/api/data/refresh", { method: "POST" });
  const body = (await response.json()) as DataRegistryResponse & { error?: string; hint?: string };
  if (!response.ok) {
    const hint = body.hint ? ` ${body.hint}` : "";
    throw new Error(body.error ? `${body.error}${hint}` : `刷新失败: HTTP ${response.status}`);
  }
  return body;
}

/**
 * 刷新并 hydrate 到现有 Store，触发 BindingEngine 重算。
 */
export async function refreshBusinessDataFromServer(): Promise<DataRegistryResponse> {
  const result = await fetchRegistrySnapshot();
  hydrateRegistryFromSnapshot(result.snapshot);
  notifyDataSourcesChanged();
  return result;
}

/**
 * MCP tools/list 摘要（仅 DATA_PROVIDER=mcp）。
 */
export interface McpToolsListResponse {
  tools: string[];
  count: number;
  mapping?: Record<string, string>;
  error?: string;
}

/**
 * 拉取 MCP Server 已注册工具名（Dev 联调 / 自测 checklist）。
 */
export async function fetchMcpToolNames(): Promise<McpToolsListResponse> {
  const response = await fetch("/api/data/tools");
  const body = (await response.json()) as McpToolsListResponse;
  if (!response.ok) {
    throw new Error(body.error ?? `tools/list 失败: HTTP ${response.status}`);
  }
  return body;
}

/**
 * DataSource 契约（MCP 或 demo 静态回退）。
 */
export interface DataCatalogResponse {
  catalog: unknown;
  catalogOrigin?: "mcp" | "demo-static";
  provider?: string;
  error?: string;
}

/**
 * 拉取 get_data_source_catalog 等价 JSON（`GET /api/data/catalog`）。
 */
export async function fetchDataSourceCatalog(): Promise<DataCatalogResponse> {
  const response = await fetch("/api/data/catalog");
  const body = (await response.json()) as DataCatalogResponse;
  if (!response.ok) {
    throw new Error(body.error ?? `data catalog 失败: HTTP ${response.status}`);
  }
  return body;
}