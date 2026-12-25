import type { DataRefreshMeta, SatelliteRegistrySnapshot } from "../../shared/data/satelliteProviderTypes.ts";
import { MockDataProvider } from "./mockDataProvider.ts";
import { resolveDataProviderKind } from "./providerConfig.ts";

export interface RegistryLoadResult {
  snapshot: SatelliteRegistrySnapshot;
  meta: DataRefreshMeta;
}

export async function loadRegistryWithProvider(): Promise<RegistryLoadResult> {
  const provider = resolveDataProviderKind();
  const snapshot = await new MockDataProvider().loadRegistrySnapshot();
  return { snapshot, meta: { provider, effectiveProvider: provider, refreshedAt: new Date().toISOString() } };
}
