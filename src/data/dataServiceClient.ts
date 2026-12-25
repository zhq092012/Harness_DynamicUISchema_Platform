import type { DataRefreshMeta, SatelliteRegistrySnapshot } from "../../shared/data/satelliteProviderTypes.ts";
import { hydrateRegistryFromSnapshot } from "@/data/hydrateRegistry";
import { notifyDataSourcesChanged } from "@/data/dataSources";

export interface DataServiceStatus {
  provider: string;
  envProvider: string;
  lastRefreshAt?: string | null;
  lastError?: string | null;
}

export interface DataRegistryResponse {
  snapshot: SatelliteRegistrySnapshot;
  meta: DataRefreshMeta;
}

export async function fetchDataServiceStatus(): Promise<DataServiceStatus> {
  const response = await fetch("/api/data/status");
  const body = (await response.json()) as DataServiceStatus & { error?: string };
  if (!response.ok) {
    throw new Error(body.error ?? `数据服务状态失败: HTTP ${response.status}`);
  }
  return body;
}

export async function fetchRegistrySnapshot(): Promise<DataRegistryResponse> {
  const response = await fetch("/api/data/refresh", { method: "POST" });
  const body = (await response.json()) as DataRegistryResponse & { error?: string };
  if (!response.ok || !body.snapshot) {
    throw new Error(body.error ?? `Mock 数据刷新失败: HTTP ${response.status}`);
  }
  return body;
}

export async function refreshBusinessDataFromServer(): Promise<DataRegistryResponse> {
  const result = await fetchRegistrySnapshot();
  hydrateRegistryFromSnapshot(result.snapshot);
  notifyDataSourcesChanged();
  return result;
}

export async function fetchDataSourceCatalog(): Promise<{ catalog: unknown; catalogOrigin?: string }> {
  const response = await fetch("/api/data/catalog");
  const body = (await response.json()) as { catalog: unknown; catalogOrigin?: string; error?: string };
  if (!response.ok) {
    throw new Error(body.error ?? `数据源目录读取失败: HTTP ${response.status}`);
  }
  return body;
}
