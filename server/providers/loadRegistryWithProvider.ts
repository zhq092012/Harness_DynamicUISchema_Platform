import type {
  DataProviderKind,
  DataRefreshMeta,
  SatelliteRegistrySnapshot,
} from "../../shared/data/satelliteProviderTypes.ts";
import { MockDataProvider } from "./mockDataProvider.ts";
import { createDataProvider } from "./createDataProvider.ts";
import { loadProviderRuntimeConfig } from "./providerConfig.ts";

/**
 * 带元信息的 Registry 加载结果。
 */
export interface RegistryLoadResult {
  snapshot: SatelliteRegistrySnapshot;
  meta: DataRefreshMeta;
}

/**
 * 从当前 Provider 加载 Registry；MCP 失败时不静默降级（除非 MCP_FALLBACK_TO_MOCK=1）。
 */
export async function loadRegistryWithProvider(): Promise<RegistryLoadResult> {
  const config = loadProviderRuntimeConfig();// 加载 Provider 配置
  const refreshedAt = new Date().toISOString();// 最近一次刷新时间
  const provider = createDataProvider(config);// 创建 Provider

  try {
    const snapshot = await provider.loadRegistrySnapshot();// 加载业务数据快照
    return {
      snapshot,// 业务数据快照
      meta: {
        provider: config.dataProvider,// 当前生效的 Provider
        effectiveProvider: provider.kind,
        refreshedAt,
      },
    };
  } catch (error) {
    if (config.dataProvider === "mcp" && config.mcpFallbackToMock) {
      const mock = new MockDataProvider();
      const snapshot = await mock.loadRegistrySnapshot();
      const message = error instanceof Error ? error.message : String(error);
      return {
        snapshot,
        meta: {
          provider: "mcp" as DataProviderKind,
          effectiveProvider: "mock",
          degraded: true,
          refreshedAt,
          message: `MCP 失败已显式降级 Mock: ${message}`,
        },
      };
    }
    throw error;
  }
}