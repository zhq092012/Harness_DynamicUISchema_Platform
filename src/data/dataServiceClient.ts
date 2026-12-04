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