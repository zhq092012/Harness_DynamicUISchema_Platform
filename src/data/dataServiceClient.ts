import type {
  DataRefreshMeta,
  SatelliteRegistrySnapshot,
} from "../../shared/data/satelliteProviderTypes.ts";
import { hydrateRegistryFromSnapshot } from "@/data/hydrateRegistry";
import { notifyDataSourcesChanged } from "@/data/dataSources";

/**
 * GET /api/data/status 响应形状。
 */
export interface DataServiceStatus {
  provider: string;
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